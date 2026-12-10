-- =============================================================================
-- 0002_workflow.sql — order state machine, workflow RPCs, guards, notifications
-- Owner: sejuk-architect.
--
-- The ONLY way an order's status (or assignee) changes is transition_order().
-- The wrapper RPCs (create_order, assign_technician, complete_job,
-- reschedule_order, add_attachment, record_payment, mark_notification) are
-- SECURITY DEFINER and are what the app calls; anon cannot write tables directly
-- (see 0003_rls_storage.sql).
--
-- Error codes (SQLSTATE, surfaced by supabase-js as error.code):
--   SJ001 invalid transition / wrong state      SJ002 role not allowed
--   SJ003 not the assigned technician           SJ004 validation failed
--   SJ005 attachment limit exceeded             SJ404 not found
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Transition table (data, not code). Mirrored read-only in src/lib/status.ts.
-- ---------------------------------------------------------------------------
create table if not exists public.status_transitions (
  from_status        public.order_status not null,
  to_status          public.order_status not null,
  allowed_role       public.actor_role   not null,
  requires_assignee  boolean not null default false,
  action             text not null,
  primary key (from_status, to_status)
);

insert into public.status_transitions (from_status, to_status, allowed_role, requires_assignee, action) values
  ('new',         'assigned',    'admin',      false, 'assign'),
  ('assigned',    'assigned',    'admin',      false, 'reassign'),
  ('assigned',    'in_progress', 'technician', true,  'start'),
  ('in_progress', 'job_done',    'technician', true,  'complete'),
  ('job_done',    'reviewed',    'manager',    false, 'review'),
  ('reviewed',    'closed',      'manager',    false, 'close')
on conflict (from_status, to_status) do update
  set allowed_role = excluded.allowed_role,
      requires_assignee = excluded.requires_assignee,
      action = excluded.action;

-- ---------------------------------------------------------------------------
-- Small helpers
-- ---------------------------------------------------------------------------

-- Normalise a Malaysian phone number to MSISDN digits (0123456789 -> 60123456789).
create or replace function public.normalize_my_phone(p text)
returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g');
begin
  if d like '0%' then d := '6' || d;
  elsif d like '1%' then d := '60' || d;
  end if;
  if d !~ '^[0-9]{10,13}$' then
    raise exception 'Invalid phone number: %', p using errcode = 'SJ004';
  end if;
  return d;
end $$;

-- RFC 3986 percent-encoding (UTF-8), for wa.me ?text=
create or replace function public.url_encode(p text)
returns text language plpgsql immutable as $$
declare
  b bytea := convert_to(coalesce(p, ''), 'UTF8');
  r text := '';
  c int;
begin
  for i in 0 .. length(b) - 1 loop
    c := get_byte(b, i);
    if (c between 48 and 57) or (c between 65 and 90) or (c between 97 and 122) or c in (45, 46, 95, 126) then
      r := r || chr(c);
    else
      r := r || '%' || upper(lpad(to_hex(c), 2, '0'));
    end if;
  end loop;
  return r;
end $$;

create or replace function public.wa_link(p_phone text, p_message text)
returns text language sql immutable as $$
  select case when p_phone is null then null
         else 'https://wa.me/' || regexp_replace(p_phone, '[^0-9]', '', 'g') || '?text=' || public.url_encode(p_message) end;
$$;

-- "10 Dec 2026, 3:45 PM" in MYT
create or replace function public.fmt_myt(p_at timestamptz)
returns text language sql stable as $$
  select to_char(p_at at time zone 'Asia/Kuala_Lumpur', 'FMDD Mon YYYY, FMHH12:MI AM');
$$;

-- Demo ops-manager contact. Replace with a managers table / settings when real auth lands.
create or replace function public.ops_manager_contact(out name text, out phone text)
language sql immutable as $$ select 'Operations Manager'::text, '60123456000'::text $$;

-- Mock-login guard. With mock login the client asserts its role. If a real
-- Supabase JWT carries an app_role claim, it must agree with p_actor_role.
create or replace function public.assert_actor(p_actor_role public.actor_role, p_actor_name text)
returns void language plpgsql stable as $$
declare
  v_claims jsonb;
  v_claim_role text;
begin
  if p_actor_role is null then
    raise exception 'actor_role is required' using errcode = 'SJ004';
  end if;
  if p_actor_name is null or btrim(p_actor_name) = '' then
    raise exception 'actor_name is required' using errcode = 'SJ004';
  end if;
  begin
    v_claims := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
  exception when others then
    v_claims := null;
  end;
  v_claim_role := coalesce(v_claims -> 'app_metadata' ->> 'app_role', v_claims ->> 'app_role');
  if v_claim_role is not null and v_claim_role <> p_actor_role::text then
    raise exception 'actor_role % does not match signed-in role %', p_actor_role, v_claim_role
      using errcode = 'SJ002';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- Guards
-- ---------------------------------------------------------------------------

-- Status / assignee may only change inside transition_order().
create or replace function public.tg_orders_guard_status()
returns trigger language plpgsql as $$
begin
  if (new.status is distinct from old.status
      or new.assigned_technician_id is distinct from old.assigned_technician_id)
     and coalesce(nullif(current_setting('sejuk.in_transition', true), ''), 'off') <> 'on' then
    raise exception 'Order status/assignee can only change via transition_order() (order %)', old.order_no
      using errcode = 'SJ001';
  end if;
  return new;
end $$;

drop trigger if exists orders_guard_status on public.orders;
create trigger orders_guard_status
  before update on public.orders
  for each row execute function public.tg_orders_guard_status();

-- New orders always start as 'new' with no assignee unless the seed (superuser,
-- session flag) says otherwise.
create or replace function public.tg_orders_guard_insert()
returns trigger language plpgsql as $$
begin
  if coalesce(nullif(current_setting('sejuk.seeding', true), ''), 'off') <> 'on'
     and (new.status <> 'new' or new.assigned_technician_id is not null) then
    raise exception 'New orders must be inserted with status new; assign via assign_technician()'
      using errcode = 'SJ001';
  end if;
  return new;
end $$;

drop trigger if exists orders_guard_insert on public.orders;
create trigger orders_guard_insert
  before insert on public.orders
  for each row execute function public.tg_orders_guard_insert();

-- order_events is append-only.
create or replace function public.tg_order_events_append_only()
returns trigger language plpgsql as $$
begin
  raise exception 'order_events is append-only' using errcode = 'SJ001';
end $$;

drop trigger if exists order_events_append_only on public.order_events;
create trigger order_events_append_only
  before update or delete on public.order_events
  for each row execute function public.tg_order_events_append_only();

-- Max 6 photo/video/pdf attachments per order (receipts are separate).
create or replace function public.tg_attachments_limit()
returns trigger language plpgsql as $$
declare v_count int;
begin
  if new.kind = 'receipt' then
    return new;
  end if;
  -- Serialise concurrent uploads for the same order.
  perform 1 from public.orders where id = new.order_id for update;
  select count(*) into v_count
    from public.attachments
   where order_id = new.order_id and kind <> 'receipt';
  if v_count >= 6 then
    raise exception 'Maximum 6 attachments per job (order already has %)', v_count
      using errcode = 'SJ005';
  end if;
  return new;
end $$;

drop trigger if exists attachments_limit on public.attachments;
create trigger attachments_limit
  before insert on public.attachments
  for each row execute function public.tg_attachments_limit();

-- ---------------------------------------------------------------------------
-- Notifications (placeholder text; sejuk-notifications refines templates).
-- ---------------------------------------------------------------------------
create or replace function public.enqueue_job_done_notifications(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.technicians;
  sr public.service_reports;
  m record;
  v_msg text;
begin
  select * into o from public.orders where id = p_order_id;
  select * into t from public.technicians where id = o.assigned_technician_id;
  select * into sr from public.service_reports where order_id = p_order_id;
  select * into m from public.ops_manager_contact();

  -- Customer (template from the brief)
  v_msg := 'Hi ' || o.customer_name || E',\nJob ' || o.order_no
        || ' has been completed by Technician ' || coalesce(t.name, '-')
        || ' at ' || public.fmt_myt(coalesce(o.completed_at, now()))
        || E'.\nPlease check and leave feedback.\nThank you!';
  insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
  values (o.id, 'job_done', 'customer', o.customer_name, o.customer_phone, v_msg,
          public.wa_link(o.customer_phone, v_msg));

  -- Manager / accounts
  v_msg := '[Sejuknya] Job ' || o.order_no || ' (' || replace(o.service_type::text, '_', ' ') || ') for '
        || o.customer_name || ' completed by ' || coalesce(t.name, '-')
        || ' at ' || public.fmt_myt(coalesce(o.completed_at, now()))
        || E'.\nQuoted RM ' || to_char(o.quoted_price, 'FM999,990.00')
        || ', final RM ' || to_char(coalesce(sr.final_amount, o.quoted_price), 'FM999,990.00')
        || E'.\nPlease review.';
  insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
  values (o.id, 'job_done', 'manager', m.name, m.phone, v_msg, public.wa_link(m.phone, v_msg));
end $$;

create or replace function public.enqueue_assigned_notification(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.technicians;
  v_msg text;
begin
  select * into o from public.orders where id = p_order_id;
  select * into t from public.technicians where id = o.assigned_technician_id;
  if t.id is null then return; end if;
  v_msg := 'Hi ' || t.name || E', new job assigned:\n' || o.order_no
        || ' – ' || replace(o.service_type::text, '_', ' ')
        || E'\nCustomer: ' || o.customer_name || ' (' || o.customer_phone || ')'
        || E'\nAddress: ' || o.address
        || E'\nWhen: ' || coalesce(public.fmt_myt(o.scheduled_at), 'to be confirmed')
        || coalesce(E'\nNotes: ' || nullif(o.admin_notes, ''), '');
  insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
  values (o.id, 'assigned', 'technician', t.name, t.phone, v_msg, public.wa_link(t.phone, v_msg));
end $$;

create or replace function public.tg_orders_notify()
returns trigger language plpgsql as $$
begin
  if new.status = 'job_done' and old.status is distinct from 'job_done' then
    perform public.enqueue_job_done_notifications(new.id);
  elsif new.status = 'assigned'
        and (old.status is distinct from 'assigned'
             or old.assigned_technician_id is distinct from new.assigned_technician_id) then
    perform public.enqueue_assigned_notification(new.id);
  end if;
  return null;
end $$;

drop trigger if exists orders_notify on public.orders;
create trigger orders_notify
  after update on public.orders
  for each row
  when (new.status is distinct from old.status
        or new.assigned_technician_id is distinct from old.assigned_technician_id)
  execute function public.tg_orders_notify();

-- ---------------------------------------------------------------------------
-- transition_order — the single enforcement point for status changes.
--   payload keys used:
--     assigned : technician_id (uuid, required), scheduled_at (optional)
--     reviewed : flagged (bool), note (text)
--   anything else in payload is stored on the order_events row.
-- ---------------------------------------------------------------------------
create or replace function public.transition_order(
  p_order_id    uuid,
  p_to_status   public.order_status,
  p_actor_role  public.actor_role,
  p_actor_name  text,
  p_payload     jsonb default '{}'::jsonb
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order    public.orders;
  v_rule     public.status_transitions;
  v_tech     public.technicians;
  v_from     public.order_status;
  v_new_tech uuid;
  v_prev_tech uuid;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  p_payload := coalesce(p_payload, '{}'::jsonb);

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'SJ404';
  end if;
  v_from := v_order.status;

  select * into v_rule from public.status_transitions
   where from_status = v_from and to_status = p_to_status;
  if not found then
    raise exception 'Invalid transition for order %: % -> %', v_order.order_no, v_from, p_to_status
      using errcode = 'SJ001';
  end if;

  if v_rule.allowed_role <> p_actor_role then
    raise exception 'Only % can move order % from % to % (actor is %)',
      v_rule.allowed_role, v_order.order_no, v_from, p_to_status, p_actor_role
      using errcode = 'SJ002';
  end if;

  if v_rule.requires_assignee then
    select * into v_tech from public.technicians where id = v_order.assigned_technician_id;
    if v_tech.id is null or lower(btrim(v_tech.name)) <> lower(btrim(p_actor_name)) then
      raise exception 'Only the assigned technician (%) can do this on order %; actor is %',
        coalesce(v_tech.name, 'none'), v_order.order_no, p_actor_name
        using errcode = 'SJ003';
    end if;
  end if;

  perform set_config('sejuk.in_transition', 'on', true);

  if p_to_status = 'assigned' then
    begin
      v_new_tech := nullif(p_payload ->> 'technician_id', '')::uuid;
    exception when invalid_text_representation then
      raise exception 'technician_id is not a valid id' using errcode = 'SJ004';
    end;
    if v_new_tech is null then
      raise exception 'technician_id is required to assign order %', v_order.order_no using errcode = 'SJ004';
    end if;
    if not exists (select 1 from public.technicians where id = v_new_tech and active) then
      raise exception 'Technician % not found or inactive', v_new_tech using errcode = 'SJ404';
    end if;
    if v_from = 'assigned' and v_new_tech = v_order.assigned_technician_id then
      raise exception 'Order % is already assigned to that technician', v_order.order_no using errcode = 'SJ001';
    end if;
    v_prev_tech := v_order.assigned_technician_id;
    update public.orders
       set status = 'assigned',
           assigned_technician_id = v_new_tech,
           assigned_at = now(),
           scheduled_at = coalesce(nullif(p_payload ->> 'scheduled_at', '')::timestamptz, scheduled_at)
     where id = p_order_id
     returning * into v_order;
    p_payload := p_payload || jsonb_build_object('previous_technician_id', v_prev_tech);

  elsif p_to_status = 'in_progress' then
    update public.orders set status = 'in_progress', started_at = now()
     where id = p_order_id returning * into v_order;

  elsif p_to_status = 'job_done' then
    if not exists (select 1 from public.service_reports where order_id = p_order_id) then
      raise exception 'Order % needs a service report before job_done; call complete_job()', v_order.order_no
        using errcode = 'SJ004';
    end if;
    update public.orders
       set status = 'job_done',
           completed_at = (select completed_at from public.service_reports where order_id = p_order_id)
     where id = p_order_id returning * into v_order;

  elsif p_to_status = 'reviewed' then
    update public.orders
       set status = 'reviewed',
           reviewed_at = now(),
           review_flagged = coalesce((p_payload ->> 'flagged')::boolean, false),
           review_note = nullif(p_payload ->> 'note', '')
     where id = p_order_id returning * into v_order;

  elsif p_to_status = 'closed' then
    update public.orders set status = 'closed', closed_at = now()
     where id = p_order_id returning * into v_order;
  end if;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), v_rule.action, v_from, p_to_status, p_payload);

  perform set_config('sejuk.in_transition', 'off', true);
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- create_order (Admin). Optionally assigns in the same call.
-- ---------------------------------------------------------------------------
create or replace function public.create_order(
  p_actor_role           public.actor_role,
  p_actor_name           text,
  p_customer_name        text,
  p_customer_phone       text,
  p_address              text,
  p_service_type         public.service_type,
  p_quoted_price         numeric,
  p_branch_id            uuid default null,
  p_problem_description  text default '',
  p_admin_notes          text default null,
  p_scheduled_at         timestamptz default null,
  p_technician_id        uuid default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order  public.orders;
  v_branch uuid := p_branch_id;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  if p_actor_role <> 'admin' then
    raise exception 'Only admin can create orders (actor is %)', p_actor_role using errcode = 'SJ002';
  end if;
  if p_quoted_price is null or p_quoted_price < 0 then
    raise exception 'quoted_price must be >= 0' using errcode = 'SJ004';
  end if;
  if v_branch is null and p_technician_id is not null then
    select branch_id into v_branch from public.technicians where id = p_technician_id;
  end if;
  if v_branch is null then
    raise exception 'branch_id is required' using errcode = 'SJ004';
  end if;

  insert into public.orders (customer_name, customer_phone, address, problem_description, service_type,
                             quoted_price, branch_id, admin_notes, scheduled_at, created_by)
  values (btrim(p_customer_name), public.normalize_my_phone(p_customer_phone), btrim(p_address),
          coalesce(p_problem_description, ''), p_service_type, round(p_quoted_price, 2), v_branch,
          nullif(btrim(p_admin_notes), ''), p_scheduled_at, btrim(p_actor_name))
  returning * into v_order;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (v_order.id, p_actor_role, btrim(p_actor_name), 'create', null, 'new',
          jsonb_build_object('order_no', v_order.order_no, 'quoted_price', v_order.quoted_price));

  if p_technician_id is not null then
    v_order := public.transition_order(v_order.id, 'assigned', p_actor_role, p_actor_name,
                                       jsonb_build_object('technician_id', p_technician_id));
  end if;
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- assign_technician (Admin only): new -> assigned, or reassign while assigned.
-- ---------------------------------------------------------------------------
create or replace function public.assign_technician(
  p_order_id       uuid,
  p_technician_id  uuid,
  p_actor_role     public.actor_role,
  p_actor_name     text,
  p_scheduled_at   timestamptz default null
) returns public.orders
language sql security definer set search_path = public as $$
  select * from public.transition_order(
    p_order_id, 'assigned', p_actor_role, p_actor_name,
    jsonb_strip_nulls(jsonb_build_object('technician_id', p_technician_id, 'scheduled_at', p_scheduled_at)));
$$;

-- ---------------------------------------------------------------------------
-- complete_job (assigned technician only). Atomically:
--   [assigned -> in_progress if not started] + service_report + attachments
--   + optional payment + in_progress -> job_done (fires notifications).
-- p_attachments: [{ "storage_path": "...", "kind": "photo", "mime": "image/jpeg", "size_bytes": 12345 }]
-- p_payment:     { "amount": 230.00, "method": "cash", "receipt_storage_path": "...", "receipt_mime": "image/jpeg" }
--                amount defaults to final_amount.
-- ---------------------------------------------------------------------------
create or replace function public.complete_job(
  p_order_id       uuid,
  p_actor_name     text,
  p_work_done      text,
  p_extra_charges  numeric default 0,
  p_remarks        text default null,
  p_attachments    jsonb default '[]'::jsonb,
  p_payment        jsonb default null
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order   public.orders;
  v_tech    public.technicians;
  v_report  public.service_reports;
  v_att     jsonb;
  v_receipt uuid;
  v_n_att   int := 0;
begin
  perform public.assert_actor('technician', p_actor_name);

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'SJ404';
  end if;
  if v_order.status not in ('assigned', 'in_progress') then
    raise exception 'Order % is %, it can only be completed from assigned/in_progress',
      v_order.order_no, v_order.status using errcode = 'SJ001';
  end if;
  select * into v_tech from public.technicians where id = v_order.assigned_technician_id;
  if v_tech.id is null or lower(btrim(v_tech.name)) <> lower(btrim(p_actor_name)) then
    raise exception 'Only the assigned technician (%) can complete order %; actor is %',
      coalesce(v_tech.name, 'none'), v_order.order_no, p_actor_name using errcode = 'SJ003';
  end if;
  if p_work_done is null or btrim(p_work_done) = '' then
    raise exception 'work_done is required' using errcode = 'SJ004';
  end if;
  if coalesce(p_extra_charges, 0) < 0 then
    raise exception 'extra_charges must be >= 0' using errcode = 'SJ004';
  end if;
  if jsonb_typeof(coalesce(p_attachments, '[]'::jsonb)) <> 'array' then
    raise exception 'attachments must be a JSON array' using errcode = 'SJ004';
  end if;

  -- One-tap completion: start the job implicitly if the tech never pressed Start.
  if v_order.status = 'assigned' then
    perform public.transition_order(p_order_id, 'in_progress', 'technician', p_actor_name,
                                    '{"implicit": true}'::jsonb);
  end if;

  insert into public.service_reports (order_id, technician_id, work_done, quoted_price, extra_charges, remarks, completed_at)
  values (p_order_id, v_tech.id, btrim(p_work_done), v_order.quoted_price,
          round(coalesce(p_extra_charges, 0), 2), nullif(btrim(p_remarks), ''), now())
  returning * into v_report;

  for v_att in select * from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) loop
    insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by)
    values (p_order_id,
            coalesce(nullif(v_att ->> 'kind', ''), 'photo')::public.attachment_kind,
            v_att ->> 'storage_path',
            v_att ->> 'mime',
            nullif(v_att ->> 'size_bytes', '')::bigint,
            btrim(p_actor_name));
    v_n_att := v_n_att + 1;
  end loop;

  if p_payment is not null and p_payment <> 'null'::jsonb then
    if nullif(p_payment ->> 'receipt_storage_path', '') is not null then
      insert into public.attachments (order_id, kind, storage_path, mime, created_by)
      values (p_order_id, 'receipt', p_payment ->> 'receipt_storage_path', p_payment ->> 'receipt_mime', btrim(p_actor_name))
      returning id into v_receipt;
    end if;
    insert into public.payments (order_id, amount, method, receipt_attachment_id, received_by)
    values (p_order_id,
            round(coalesce(nullif(p_payment ->> 'amount', '')::numeric, v_report.final_amount), 2),
            (p_payment ->> 'method')::public.payment_method,
            v_receipt, btrim(p_actor_name));
  end if;

  v_order := public.transition_order(p_order_id, 'job_done', 'technician', p_actor_name,
    jsonb_build_object('extra_charges', v_report.extra_charges,
                       'final_amount', v_report.final_amount,
                       'attachments', v_n_att,
                       'payment', p_payment is not null and p_payment <> 'null'::jsonb));
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- reschedule_order (Admin, any status before job_done). Status is unchanged.
-- ---------------------------------------------------------------------------
create or replace function public.reschedule_order(
  p_order_id    uuid,
  p_new_at      timestamptz,
  p_reason      text,
  p_actor_role  public.actor_role,
  p_actor_name  text
) returns public.orders
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_old   timestamptz;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  if p_actor_role <> 'admin' then
    raise exception 'Only admin can reschedule (actor is %)', p_actor_role using errcode = 'SJ002';
  end if;
  if p_new_at is null then
    raise exception 'new date/time is required' using errcode = 'SJ004';
  end if;
  if p_reason is null or btrim(p_reason) = '' then
    raise exception 'reason is required' using errcode = 'SJ004';
  end if;

  select * into v_order from public.orders where id = p_order_id for update;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'SJ404';
  end if;
  if v_order.status not in ('new', 'assigned', 'in_progress') then
    raise exception 'Order % is %; only jobs before job_done can be rescheduled',
      v_order.order_no, v_order.status using errcode = 'SJ001';
  end if;

  v_old := v_order.scheduled_at;
  insert into public.reschedules (order_id, reason, old_at, new_at, actor_name)
  values (p_order_id, btrim(p_reason), v_old, p_new_at, btrim(p_actor_name));

  update public.orders set scheduled_at = p_new_at where id = p_order_id returning * into v_order;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), 'reschedule', v_order.status, v_order.status,
          jsonb_build_object('old_at', v_old, 'new_at', p_new_at, 'reason', btrim(p_reason)));
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- add_attachment — extra upload outside complete_job (assigned tech or admin).
-- ---------------------------------------------------------------------------
create or replace function public.add_attachment(
  p_order_id      uuid,
  p_actor_role    public.actor_role,
  p_actor_name    text,
  p_storage_path  text,
  p_kind          public.attachment_kind default 'photo',
  p_mime          text default null,
  p_size_bytes    bigint default null
) returns public.attachments
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_tech  public.technicians;
  v_att   public.attachments;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'SJ404';
  end if;
  if p_actor_role = 'technician' then
    select * into v_tech from public.technicians where id = v_order.assigned_technician_id;
    if v_tech.id is null or lower(btrim(v_tech.name)) <> lower(btrim(p_actor_name)) then
      raise exception 'Only the assigned technician can attach files to order %', v_order.order_no
        using errcode = 'SJ003';
    end if;
  elsif p_actor_role <> 'admin' then
    raise exception 'Only admin or the assigned technician can attach files' using errcode = 'SJ002';
  end if;
  if v_order.status in ('reviewed', 'closed') then
    raise exception 'Order % is %; attachments are locked', v_order.order_no, v_order.status using errcode = 'SJ001';
  end if;

  insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by)
  values (p_order_id, p_kind, p_storage_path, p_mime, p_size_bytes, btrim(p_actor_name))
  returning * into v_att;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), 'attach', v_order.status, v_order.status,
          jsonb_build_object('attachment_id', v_att.id, 'kind', p_kind));
  return v_att;
end $$;

-- ---------------------------------------------------------------------------
-- record_payment — payment captured after completion (assigned tech, or manager/accounts).
-- ---------------------------------------------------------------------------
create or replace function public.record_payment(
  p_order_id              uuid,
  p_actor_role            public.actor_role,
  p_actor_name            text,
  p_amount                numeric,
  p_method                public.payment_method,
  p_receipt_attachment_id uuid default null
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  v_order public.orders;
  v_tech  public.technicians;
  v_pay   public.payments;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  select * into v_order from public.orders where id = p_order_id;
  if not found then
    raise exception 'Order % not found', p_order_id using errcode = 'SJ404';
  end if;
  if p_actor_role = 'technician' then
    select * into v_tech from public.technicians where id = v_order.assigned_technician_id;
    if v_tech.id is null or lower(btrim(v_tech.name)) <> lower(btrim(p_actor_name)) then
      raise exception 'Only the assigned technician can record payment for order %', v_order.order_no
        using errcode = 'SJ003';
    end if;
  elsif p_actor_role <> 'manager' then
    raise exception 'Only the assigned technician or manager/accounts can record payments' using errcode = 'SJ002';
  end if;
  if v_order.status not in ('in_progress', 'job_done', 'reviewed') then
    raise exception 'Order % is %; payments are recorded from in_progress until closed',
      v_order.order_no, v_order.status using errcode = 'SJ001';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be > 0' using errcode = 'SJ004';
  end if;

  insert into public.payments (order_id, amount, method, receipt_attachment_id, received_by)
  values (p_order_id, round(p_amount, 2), p_method, p_receipt_attachment_id, btrim(p_actor_name))
  returning * into v_pay;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), 'payment', v_order.status, v_order.status,
          jsonb_build_object('payment_id', v_pay.id, 'amount', v_pay.amount, 'method', p_method));
  return v_pay;
end $$;

-- ---------------------------------------------------------------------------
-- mark_notification — UI marks a deep link as opened/sent (or failed).
-- ---------------------------------------------------------------------------
create or replace function public.mark_notification(
  p_notification_id uuid,
  p_status          public.notification_status default 'sent'
) returns public.notifications
language plpgsql security definer set search_path = public as $$
declare v_n public.notifications;
begin
  update public.notifications
     set status = p_status,
         sent_at = case when p_status = 'sent' then coalesce(sent_at, now()) else sent_at end
   where id = p_notification_id
  returning * into v_n;
  if not found then
    raise exception 'Notification % not found', p_notification_id using errcode = 'SJ404';
  end if;
  return v_n;
end $$;
