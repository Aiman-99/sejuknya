-- =============================================================================
-- 0001_schema.sql — Sejuknya core schema
-- Owner: sejuk-architect. See docs/data-model.md for the why behind each table.
--
-- Conventions
--   * Money: numeric(10,2) (RM). The TS layer converts to integer sen.
--   * Time:  timestamptz, stored UTC, displayed in Asia/Kuala_Lumpur (MYT, UTC+8).
--   * Status only changes through public.transition_order() (0002_workflow.sql).
--   * Idempotent where practical (IF NOT EXISTS / duplicate_object guards).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Enums
-- ---------------------------------------------------------------------------
do $$ begin
  create type public.order_status as enum
    ('new', 'assigned', 'in_progress', 'job_done', 'reviewed', 'closed');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.service_type as enum
    ('installation', 'cleaning', 'repair', 'gas_refill', 'inspection', 'dismantle');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.attachment_kind as enum ('photo', 'video', 'pdf', 'receipt');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.payment_method as enum ('cash', 'transfer', 'card', 'ewallet');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.actor_role as enum ('admin', 'technician', 'manager');
exception when duplicate_object then null; end $$;

do $$ begin
  create type public.notification_audience as enum ('technician', 'customer', 'manager');
exception when duplicate_object then null; end $$;

do $$ begin
  -- pending = row generated, deep link not yet opened; sent = user opened/sent it.
  create type public.notification_status as enum ('pending', 'sent', 'failed');
exception when duplicate_object then null; end $$;

-- ---------------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------------
create table if not exists public.branches (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,                 -- short code, e.g. 'SHA'
  name        text not null unique,
  city        text not null,
  created_at  timestamptz not null default now()
);

create table if not exists public.technicians (
  id          uuid primary key default gen_random_uuid(),
  -- Unique because the mock login identifies a technician by name (actor_name).
  name        text not null unique,
  phone       text not null check (phone ~ '^[0-9]{10,13}$'),   -- MSISDN digits, e.g. 60123456001
  branch_id   uuid not null references public.branches(id),
  active      boolean not null default true,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Orders
-- ---------------------------------------------------------------------------
create sequence if not exists public.order_no_seq start 1;

create table if not exists public.orders (
  id                      uuid primary key default gen_random_uuid(),
  order_no                text not null unique,      -- SJK-2026-000123, filled by trigger
  customer_name           text not null check (length(btrim(customer_name)) > 0),
  customer_phone          text not null check (customer_phone ~ '^[0-9]{10,13}$'),
  address                 text not null check (length(btrim(address)) > 0),
  problem_description     text not null default '',
  service_type            public.service_type not null,
  quoted_price            numeric(10,2) not null default 0 check (quoted_price >= 0),
  assigned_technician_id  uuid references public.technicians(id),
  branch_id               uuid not null references public.branches(id),
  admin_notes             text,
  status                  public.order_status not null default 'new',
  scheduled_at            timestamptz,
  -- Lifecycle timestamps, set by transition_order(). Denormalised for cheap KPI queries.
  assigned_at             timestamptz,
  started_at              timestamptz,
  completed_at            timestamptz,
  reviewed_at             timestamptz,
  closed_at               timestamptz,
  review_flagged          boolean not null default false,
  review_note             text,
  created_by              text not null default 'admin',
  created_at              timestamptz not null default now(),
  updated_at              timestamptz not null default now(),
  -- Anything past 'new' must have a technician.
  constraint orders_tech_required check (status = 'new' or assigned_technician_id is not null)
);

-- order_no generator: SJK-<MYT year>-<6-digit global sequence>.
-- The sequence is global (not reset per year) so numbers never collide.
create or replace function public.next_order_no(p_at timestamptz default now())
returns text language sql volatile as $$
  select 'SJK-' || to_char(p_at at time zone 'Asia/Kuala_Lumpur', 'YYYY') || '-'
         || lpad(nextval('public.order_no_seq')::text, 6, '0');
$$;

create or replace function public.tg_orders_set_order_no()
returns trigger language plpgsql as $$
begin
  if new.order_no is null or btrim(new.order_no) = '' then
    new.order_no := public.next_order_no(coalesce(new.created_at, now()));
  end if;
  return new;
end $$;

drop trigger if exists orders_set_order_no on public.orders;
create trigger orders_set_order_no
  before insert on public.orders
  for each row execute function public.tg_orders_set_order_no();

-- updated_at maintenance
create or replace function public.tg_set_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists orders_set_updated_at on public.orders;
create trigger orders_set_updated_at
  before update on public.orders
  for each row execute function public.tg_set_updated_at();

-- ---------------------------------------------------------------------------
-- Service report (1:1 with order). final_amount is a generated column over a
-- quoted_price SNAPSHOT taken at completion, so it can never drift from
-- quoted + extra and the client never computes it.
-- ---------------------------------------------------------------------------
create table if not exists public.service_reports (
  order_id       uuid primary key references public.orders(id) on delete cascade,
  technician_id  uuid not null references public.technicians(id),
  work_done      text not null check (length(btrim(work_done)) > 0),
  quoted_price   numeric(10,2) not null check (quoted_price >= 0),
  extra_charges  numeric(10,2) not null default 0 check (extra_charges >= 0),
  final_amount   numeric(10,2) generated always as (quoted_price + extra_charges) stored,
  remarks        text,
  completed_at   timestamptz not null default now(),
  created_at     timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Attachments (files live in Storage bucket job-attachments; this is metadata).
-- Max 6 non-receipt attachments per order — enforced by trigger in 0002.
-- ---------------------------------------------------------------------------
create table if not exists public.attachments (
  id            uuid primary key default gen_random_uuid(),
  order_id      uuid not null references public.orders(id) on delete cascade,
  kind          public.attachment_kind not null,
  storage_path  text not null unique,         -- e.g. orders/<order_id>/<uuid>.jpg
  mime          text,
  size_bytes    bigint check (size_bytes is null or size_bytes between 0 and 52428800),
  created_by    text,
  created_at    timestamptz not null default now()
);

create table if not exists public.payments (
  id                     uuid primary key default gen_random_uuid(),
  order_id               uuid not null references public.orders(id) on delete cascade,
  amount                 numeric(10,2) not null check (amount > 0),
  method                 public.payment_method not null,
  receipt_attachment_id  uuid references public.attachments(id),
  received_by            text,
  received_at            timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Audit trail. Append-only (update/delete blocked by trigger in 0002).
-- ---------------------------------------------------------------------------
create table if not exists public.order_events (
  id           bigint generated always as identity primary key,
  order_id     uuid not null references public.orders(id),
  actor_role   public.actor_role not null,
  actor_name   text not null,
  action       text not null,          -- create | assign | reassign | start | complete | review | close | reschedule | attach | payment
  from_status  public.order_status,
  to_status    public.order_status,
  payload      jsonb not null default '{}'::jsonb,
  at           timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Notifications log (WhatsApp deep links). Rows are created by DB triggers.
-- ---------------------------------------------------------------------------
create table if not exists public.notifications (
  id               uuid primary key default gen_random_uuid(),
  order_id         uuid not null references public.orders(id) on delete cascade,
  event            text not null,                    -- 'assigned' | 'job_done'
  channel          text not null default 'whatsapp' check (channel = 'whatsapp'),
  audience         public.notification_audience not null,
  recipient_name   text,
  recipient_phone  text,
  message          text not null,
  deep_link        text,
  status           public.notification_status not null default 'pending',
  sent_at          timestamptz,
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Reschedules (feeds the Postpone / Reschedule KPI)
-- ---------------------------------------------------------------------------
create table if not exists public.reschedules (
  id          uuid primary key default gen_random_uuid(),
  order_id    uuid not null references public.orders(id) on delete cascade,
  reason      text not null check (length(btrim(reason)) > 0),
  old_at      timestamptz,
  new_at      timestamptz not null,
  actor_name  text,
  at          timestamptz not null default now()
);

-- ---------------------------------------------------------------------------
-- Indexes for dashboard / AI read paths
-- ---------------------------------------------------------------------------
create index if not exists orders_status_idx            on public.orders (status);
create index if not exists orders_tech_status_idx       on public.orders (assigned_technician_id, status);
create index if not exists orders_completed_at_idx      on public.orders (completed_at) where completed_at is not null;
create index if not exists orders_tech_completed_idx    on public.orders (assigned_technician_id, completed_at) where completed_at is not null;
create index if not exists orders_scheduled_at_idx      on public.orders (scheduled_at);
create index if not exists orders_created_at_idx        on public.orders (created_at);
create index if not exists orders_branch_idx            on public.orders (branch_id);
create index if not exists service_reports_tech_idx     on public.service_reports (technician_id, completed_at);
create index if not exists attachments_order_idx        on public.attachments (order_id);
create index if not exists payments_order_idx           on public.payments (order_id);
create index if not exists order_events_order_idx       on public.order_events (order_id, at);
create index if not exists notifications_order_idx      on public.notifications (order_id);
create index if not exists notifications_status_idx     on public.notifications (audience, status, created_at desc);
create index if not exists reschedules_order_idx        on public.reschedules (order_id);
create index if not exists reschedules_at_idx           on public.reschedules (at);
