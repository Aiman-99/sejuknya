-- =============================================================================
-- 0005_notifications.sql — final WhatsApp templates + idempotent enqueue
-- Owner: sejuk-notifications (reviewed by sejuk-architect).
--
-- Safe to paste on a live DB that already has 0001–0004, and safe to re-run.
--   * Replaces the placeholder message text written by 0002's
--     enqueue_job_done_notifications / enqueue_assigned_notification.
--     Function names and signatures are unchanged, so tg_orders_notify, the
--     seed and every RPC keep working.
--   * Templates are pure functions (wa_tpl_*), mirrored 1:1 in
--     src/lib/whatsapp.ts (unit-tested there).
--   * job_done fires at most once per order and audience: an explicit check
--     plus a partial unique index (no duplicates on retries / double calls).
--   * Refreshes the text of notifications already in the table so old rows
--     read like new ones (status / sent_at are untouched).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Formatting helpers (mirrors of src/lib/money.ts, phone.ts, types/domain.ts)
-- ---------------------------------------------------------------------------

-- 1234.5 -> "RM 1,234.50"
create or replace function public.fmt_rm(p numeric)
returns text language sql immutable as $$
  select 'RM ' || to_char(coalesce(p, 0), 'FM999,999,990.00');
$$;

-- "60123456789" -> "+60 12-345 6789" (anything else -> "+<digits>", empty -> "-")
create or replace function public.fmt_my_phone(p text)
returns text language sql immutable as $$
  select case
           when d ~ '^60(1[0-9])([0-9]{3,4})([0-9]{4})$'
             then regexp_replace(d, '^60(1[0-9])([0-9]{3,4})([0-9]{4})$', '+60 \1-\2 \3')
           when d = '' then '-'
           else '+' || d
         end
  from (select regexp_replace(coalesce(p, ''), '[^0-9]', '', 'g') as d) x;
$$;

-- 'gas_refill' -> 'Gas refill' (same as SERVICE_TYPE_LABEL)
create or replace function public.fmt_service_type(p text)
returns text language sql immutable as $$
  select upper(left(s, 1)) || substr(s, 2) from (select replace(coalesce(p, ''), '_', ' ') as s) x;
$$;

-- ---------------------------------------------------------------------------
-- Pure templates (no table access). Keep in sync with src/lib/whatsapp.ts.
-- ---------------------------------------------------------------------------

-- Customer on job_done: the brief's template, verbatim.
create or replace function public.wa_tpl_customer_job_done(
  p_customer_name text, p_order_no text, p_technician_name text, p_completed_at timestamptz
) returns text language sql stable as $$
  select 'Hi ' || coalesce(nullif(btrim(p_customer_name), ''), 'there') || E',\n'
      || 'Job ' || p_order_no || ' has been completed by Technician ' || coalesce(nullif(btrim(p_technician_name), ''), '-')
      || ' at ' || public.fmt_myt(p_completed_at) || E'.\n'
      || E'Please check and leave feedback.\n'
      || 'Thank you!';
$$;

-- Technician on assignment.
create or replace function public.wa_tpl_technician_assigned(
  p_technician_name text, p_order_no text, p_customer_name text, p_customer_phone text,
  p_address text, p_service_type text, p_scheduled_at timestamptz,
  p_problem text, p_notes text
) returns text language sql stable as $$
  select 'Hi ' || coalesce(nullif(btrim(p_technician_name), ''), 'there') || E', you have a new job.\n'
      || 'Order: ' || p_order_no || E'\n'
      || 'Customer: ' || coalesce(p_customer_name, '-') || E'\n'
      || 'Phone: ' || public.fmt_my_phone(p_customer_phone) || E'\n'
      || 'Address: ' || coalesce(p_address, '-') || E'\n'
      || 'Service: ' || public.fmt_service_type(p_service_type) || E'\n'
      || 'Schedule: ' || case when p_scheduled_at is null then 'To be confirmed' else public.fmt_myt(p_scheduled_at) end
      || coalesce(E'\nProblem: ' || nullif(btrim(p_problem), ''), '')
      || coalesce(E'\nNotes: ' || nullif(btrim(p_notes), ''), '')
      || E'\nPlease open Sejuknya > My jobs to start. Thank you!';
$$;

-- Manager / accounts on job_done. Flags: final > 1.5x quoted, no photos.
create or replace function public.wa_tpl_manager_job_done(
  p_order_no text, p_technician_name text, p_customer_name text, p_service_type text,
  p_completed_at timestamptz, p_quoted numeric, p_final numeric, p_photo_count int
) returns text language sql stable as $$
  with v as (
    select coalesce(p_quoted, 0) as q,
           coalesce(p_final, p_quoted, 0) as f,
           coalesce(p_photo_count, 0) as ph
  ), fl as (
    select v.*,
           (v.f > v.q * 1.5) as over_quote,
           (v.ph = 0)        as no_photos
    from v
  )
  select '[Sejuknya] Job completed: ' || p_order_no || E'\n'
      || 'Technician: ' || coalesce(nullif(btrim(p_technician_name), ''), '-') || E'\n'
      || 'Customer: ' || coalesce(p_customer_name, '-') || E'\n'
      || 'Service: ' || public.fmt_service_type(p_service_type) || E'\n'
      || 'Completed: ' || public.fmt_myt(p_completed_at) || E'\n'
      || 'Quoted: ' || public.fmt_rm(q) || E'\n'
      || 'Final: ' || public.fmt_rm(f)
      || case when f > q then ' (+' || public.fmt_rm(f - q) || ' extra)' else '' end || E'\n'
      || 'Photos: ' || ph || E'\n'
      || case when over_quote or no_photos
              then 'Flags:'
                || case when over_quote then E'\n- Final amount is more than 1.5x the quoted price' else '' end
                || case when no_photos  then E'\n- No photos uploaded' else '' end
              else 'Flags: none' end
      || E'\nPlease review in Sejuknya.'
  from fl;
$$;

-- ---------------------------------------------------------------------------
-- Message for an order + audience, read from the tables.
-- p_technician_id: for 'technician' (defaults to the current assignee).
-- Returns null when the order (or technician) does not exist.
-- ---------------------------------------------------------------------------
create or replace function public.wa_message(
  p_order_id uuid, p_audience public.notification_audience, p_technician_id uuid default null
) returns text language plpgsql stable security definer set search_path = public as $$
declare
  o  public.orders;
  t  public.technicians;
  sr public.service_reports;
  v_photos int;
begin
  select * into o from public.orders where id = p_order_id;
  if o.id is null then return null; end if;

  if p_audience = 'technician' then
    select * into t from public.technicians where id = coalesce(p_technician_id, o.assigned_technician_id);
    if t.id is null then return null; end if;
    return public.wa_tpl_technician_assigned(
      t.name, o.order_no, o.customer_name, o.customer_phone, o.address, o.service_type::text,
      o.scheduled_at, o.problem_description, o.admin_notes);
  end if;

  select * into t from public.technicians where id = o.assigned_technician_id;
  if p_audience = 'customer' then
    return public.wa_tpl_customer_job_done(o.customer_name, o.order_no, t.name, coalesce(o.completed_at, now()));
  end if;

  -- manager
  select * into sr from public.service_reports where order_id = p_order_id;
  select count(*) into v_photos from public.attachments where order_id = p_order_id and kind = 'photo';
  return public.wa_tpl_manager_job_done(
    o.order_no, t.name, o.customer_name, o.service_type::text, coalesce(o.completed_at, now()),
    o.quoted_price, coalesce(sr.final_amount, o.quoted_price), v_photos);
end $$;

-- ---------------------------------------------------------------------------
-- At most one job_done notification per order and audience.
-- Remove any duplicates first (keep the oldest) so the index can be built.
-- ---------------------------------------------------------------------------
delete from public.notifications n
 using public.notifications k
 where n.event = 'job_done' and k.event = 'job_done'
   and n.order_id = k.order_id and n.audience = k.audience
   and (k.created_at, k.id::text) < (n.created_at, n.id::text);

create unique index if not exists notifications_job_done_once
  on public.notifications (order_id, audience) where event = 'job_done';

-- ---------------------------------------------------------------------------
-- Enqueue functions (same names/signatures as 0002; called by tg_orders_notify
-- and by seed.sql).
-- ---------------------------------------------------------------------------
create or replace function public.enqueue_job_done_notifications(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  m record;
  v_msg text;
begin
  select * into o from public.orders where id = p_order_id;
  if o.id is null then return; end if;
  select * into m from public.ops_manager_contact();

  -- Customer (brief template)
  if not exists (select 1 from public.notifications
                  where order_id = o.id and event = 'job_done' and audience = 'customer') then
    v_msg := public.wa_message(o.id, 'customer');
    insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
    values (o.id, 'job_done', 'customer', o.customer_name, o.customer_phone, v_msg,
            public.wa_link(o.customer_phone, v_msg))
    on conflict (order_id, audience) where event = 'job_done' do nothing;
  end if;

  -- Manager / accounts
  if not exists (select 1 from public.notifications
                  where order_id = o.id and event = 'job_done' and audience = 'manager') then
    v_msg := public.wa_message(o.id, 'manager');
    insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
    values (o.id, 'job_done', 'manager', m.name, m.phone, v_msg, public.wa_link(m.phone, v_msg))
    on conflict (order_id, audience) where event = 'job_done' do nothing;
  end if;
end $$;

-- One row per (re)assignment. A repeat call for the same technician (while
-- that is still the latest assignment message) is a no-op.
create or replace function public.enqueue_assigned_notification(p_order_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o public.orders;
  t public.technicians;
  v_last_phone text;
  v_msg text;
begin
  select * into o from public.orders where id = p_order_id;
  select * into t from public.technicians where id = o.assigned_technician_id;
  if t.id is null then return; end if;

  select recipient_phone into v_last_phone
    from public.notifications
   where order_id = o.id and event = 'assigned' and audience = 'technician'
   order by created_at desc, id desc
   limit 1;
  if v_last_phone is not distinct from t.phone then return; end if;

  v_msg := public.wa_message(o.id, 'technician', t.id);
  insert into public.notifications (order_id, event, audience, recipient_name, recipient_phone, message, deep_link)
  values (o.id, 'assigned', 'technician', t.name, t.phone, v_msg, public.wa_link(t.phone, v_msg));
end $$;

-- ---------------------------------------------------------------------------
-- Refresh text of rows written by the old placeholder builders.
-- ---------------------------------------------------------------------------
update public.notifications n
   set message   = x.msg,
       deep_link = public.wa_link(n.recipient_phone, x.msg)
  from (
    select n2.id,
           public.wa_message(
             n2.order_id, n2.audience,
             case when n2.audience = 'technician'
                  then (select t.id from public.technicians t where t.phone = n2.recipient_phone
                         order by t.created_at limit 1) end) as msg
      from public.notifications n2
  ) x
 where x.id = n.id
   and x.msg is not null
   and x.msg is distinct from n.message;

-- ---------------------------------------------------------------------------
-- Grants: internal helpers are not callable by anon (0003 revoked "all
-- functions" before these existed). The pure templates are harmless but stay
-- internal too; the UI uses src/lib/whatsapp.ts for previews.
-- ---------------------------------------------------------------------------
revoke execute on function public.fmt_rm(numeric) from public, anon, authenticated;
revoke execute on function public.fmt_my_phone(text) from public, anon, authenticated;
revoke execute on function public.fmt_service_type(text) from public, anon, authenticated;
revoke execute on function public.wa_tpl_customer_job_done(text, text, text, timestamptz) from public, anon, authenticated;
revoke execute on function public.wa_tpl_technician_assigned(text, text, text, text, text, text, timestamptz, text, text) from public, anon, authenticated;
revoke execute on function public.wa_tpl_manager_job_done(text, text, text, text, timestamptz, numeric, numeric, int) from public, anon, authenticated;
revoke execute on function public.wa_message(uuid, public.notification_audience, uuid) from public, anon, authenticated;
