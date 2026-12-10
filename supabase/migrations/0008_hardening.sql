-- =============================================================================
-- 0008_hardening.sql — QA fixes for the workflow RPCs (0002)
-- Owner: sejuk-architect. Idempotent; safe on a live DB with 0001–0005 applied
-- (does not depend on 0006 / 0007).
--
--   1. Receipts can no longer bypass the 6-file cap: 'receipt' is rejected in
--      complete_job(p_attachments) and add_attachment(p_kind). Receipts come only
--      from complete_job's p_payment.receipt_storage_path or record_payment, and
--      one receipt belongs to at most one payment (unique index).
--   2. Storage paths must be orders/<order_id>/<file> (no sub-folders, no "..").
--   3. Bad payload values in transition_order (scheduled_at, flagged) and bad
--      enum values in complete_job raise SJ004 with a readable message instead of
--      raw 22007 / 22P02 errors.
--   4. mark_notification takes optional p_actor_role / p_actor_name. When given,
--      it checks the actor may act on that audience. Old 2-arg calls still work
--      (legacy / mock-auth path, documented in docs/decisions.md).
--
-- Function names are unchanged. Signatures are unchanged except:
--   * mark_notification(uuid, status)           -> + p_actor_role, p_actor_name (default null)
--   * record_payment(uuid, role, text, numeric, method, uuid)
--                                               -> + p_receipt_storage_path, p_receipt_mime (default null)
-- Named-argument calls (supabase-js) with the old arguments keep working.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

-- Storage path must be orders/<order_id>/<file name>.
create or replace function public.assert_attachment_path(p_order_id uuid, p_path text)
returns void language plpgsql immutable as $$
begin
  if p_path is null
     or position('..' in p_path) > 0
     or p_path !~ ('^orders/' || p_order_id::text || '/[^/]+$') then
    raise exception 'Invalid file path "%": files for this job must be uploaded to orders/%/<file>',
      coalesce(p_path, ''), p_order_id
      using errcode = 'SJ004';
  end if;
end $$;

-- Text -> enum / boolean / timestamptz with a friendly SJ004 on bad input.
create or replace function public.parse_attachment_kind(p text)
returns public.attachment_kind language plpgsql immutable as $$
begin
  return coalesce(nullif(btrim(p), ''), 'photo')::public.attachment_kind;
exception when invalid_text_representation then
  raise exception 'Invalid attachment kind "%": use photo, video or pdf', p using errcode = 'SJ004';
end $$;

create or replace function public.parse_payment_method(p text)
returns public.payment_method language plpgsql immutable as $$
begin
  if p is null or btrim(p) = '' then
    raise exception 'Payment method is required (cash, transfer, card or ewallet)' using errcode = 'SJ004';
  end if;
  return btrim(p)::public.payment_method;
exception when invalid_text_representation then
  raise exception 'Invalid payment method "%": use cash, transfer, card or ewallet', p using errcode = 'SJ004';
end $$;

create or replace function public.parse_bool(p text, p_field text)
returns boolean language plpgsql immutable as $$
begin
  return nullif(btrim(p), '')::boolean;
exception when invalid_text_representation then
  raise exception '% must be true or false (got "%")', p_field, p using errcode = 'SJ004';
end $$;

create or replace function public.parse_timestamptz(p text, p_field text)
returns timestamptz language plpgsql stable as $$
begin
  return nullif(btrim(p), '')::timestamptz;
exception when invalid_datetime_format or datetime_field_overflow or invalid_text_representation then
  raise exception '% is not a valid date/time (got "%")', p_field, p using errcode = 'SJ004';
end $$;

create or replace function public.parse_money(p text, p_field text)
returns numeric language plpgsql immutable as $$
begin
  return nullif(btrim(p), '')::numeric;
exception when invalid_text_representation then
  raise exception '% must be a number (got "%")', p_field, p using errcode = 'SJ004';
end $$;

-- One receipt attachment belongs to at most one payment.
create unique index if not exists payments_receipt_once
  on public.payments (receipt_attachment_id) where receipt_attachment_id is not null;

-- ---------------------------------------------------------------------------
-- transition_order — same rules as 0002; friendly errors for payload values.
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
  v_order     public.orders;
  v_rule      public.status_transitions;
  v_tech      public.technicians;
  v_from      public.order_status;
  v_new_tech  uuid;
  v_prev_tech uuid;
  v_sched     timestamptz;
  v_flagged   boolean;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  p_payload := coalesce(p_payload, '{}'::jsonb);
  if jsonb_typeof(p_payload) <> 'object' then
    raise exception 'payload must be a JSON object' using errcode = 'SJ004';
  end if;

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
    v_sched := public.parse_timestamptz(p_payload ->> 'scheduled_at', 'scheduled_at');
    v_prev_tech := v_order.assigned_technician_id;
    update public.orders
       set status = 'assigned',
           assigned_technician_id = v_new_tech,
           assigned_at = now(),
           scheduled_at = coalesce(v_sched, scheduled_at)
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
    v_flagged := coalesce(public.parse_bool(p_payload ->> 'flagged', 'flagged'), false);
    update public.orders
       set status = 'reviewed',
           reviewed_at = now(),
           review_flagged = v_flagged,
           review_note = nullif(btrim(p_payload ->> 'note'), '')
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
-- complete_job — same contract as 0002, plus:
--   * attachments: kind photo|video|pdf only, path orders/<order_id>/<file>
--   * payment receipt: path checked, exactly one receipt per payment
--   * bad kind / method / amount -> SJ004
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
  v_kind    public.attachment_kind;
  v_receipt uuid;
  v_n_att   int := 0;
  v_has_pay boolean := p_payment is not null and p_payment <> 'null'::jsonb;
  v_method  public.payment_method;
  v_amount  numeric;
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

  -- Validate everything before writing anything (clear errors, nothing partial).
  for v_att in select * from jsonb_array_elements(coalesce(p_attachments, '[]'::jsonb)) loop
    if jsonb_typeof(v_att) <> 'object' then
      raise exception 'each attachment must be an object with storage_path' using errcode = 'SJ004';
    end if;
    v_kind := public.parse_attachment_kind(v_att ->> 'kind');
    if v_kind = 'receipt' then
      raise exception 'Receipts are not job attachments; send the receipt with the payment (receipt_storage_path)'
        using errcode = 'SJ004';
    end if;
    perform public.assert_attachment_path(p_order_id, v_att ->> 'storage_path');
  end loop;
  if v_has_pay then
    if jsonb_typeof(p_payment) <> 'object' then
      raise exception 'payment must be a JSON object' using errcode = 'SJ004';
    end if;
    v_method := public.parse_payment_method(p_payment ->> 'method');
    v_amount := public.parse_money(p_payment ->> 'amount', 'payment amount');
    if v_amount is not null and v_amount <= 0 then
      raise exception 'payment amount must be > 0' using errcode = 'SJ004';
    end if;
    if nullif(p_payment ->> 'receipt_storage_path', '') is not null then
      perform public.assert_attachment_path(p_order_id, p_payment ->> 'receipt_storage_path');
    end if;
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
    begin
      insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by)
      values (p_order_id,
              public.parse_attachment_kind(v_att ->> 'kind'),
              v_att ->> 'storage_path',
              v_att ->> 'mime',
              nullif(v_att ->> 'size_bytes', '')::bigint,
              btrim(p_actor_name));
    exception when invalid_text_representation then
      raise exception 'size_bytes must be a whole number' using errcode = 'SJ004';
    end;
    v_n_att := v_n_att + 1;
  end loop;

  if v_has_pay then
    if nullif(p_payment ->> 'receipt_storage_path', '') is not null then
      insert into public.attachments (order_id, kind, storage_path, mime, created_by)
      values (p_order_id, 'receipt', p_payment ->> 'receipt_storage_path', p_payment ->> 'receipt_mime', btrim(p_actor_name))
      returning id into v_receipt;
    end if;
    insert into public.payments (order_id, amount, method, receipt_attachment_id, received_by)
    values (p_order_id, round(coalesce(v_amount, v_report.final_amount), 2), v_method, v_receipt, btrim(p_actor_name));
  end if;

  v_order := public.transition_order(p_order_id, 'job_done', 'technician', p_actor_name,
    jsonb_build_object('extra_charges', v_report.extra_charges,
                       'final_amount', v_report.final_amount,
                       'attachments', v_n_att,
                       'payment', v_has_pay));
  return v_order;
end $$;

-- ---------------------------------------------------------------------------
-- add_attachment — photo/video/pdf only; path checked.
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
  if coalesce(p_kind, 'photo') = 'receipt' then
    raise exception 'Receipts are added with the payment (record_payment / complete_job), not as attachments'
      using errcode = 'SJ004';
  end if;
  perform public.assert_attachment_path(p_order_id, p_storage_path);

  insert into public.attachments (order_id, kind, storage_path, mime, size_bytes, created_by)
  values (p_order_id, coalesce(p_kind, 'photo'), p_storage_path, p_mime, p_size_bytes, btrim(p_actor_name))
  returning * into v_att;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), 'attach', v_order.status, v_order.status,
          jsonb_build_object('attachment_id', v_att.id, 'kind', v_att.kind));
  return v_att;
end $$;

-- ---------------------------------------------------------------------------
-- record_payment — now also takes the receipt file itself (one per payment).
-- p_receipt_attachment_id is still accepted but must be an unused receipt of
-- this order. Old signature is dropped (no frontend caller; named calls with
-- the old arguments still resolve to the new function).
-- ---------------------------------------------------------------------------
drop function if exists public.record_payment(uuid, public.actor_role, text, numeric, public.payment_method, uuid);

create or replace function public.record_payment(
  p_order_id              uuid,
  p_actor_role            public.actor_role,
  p_actor_name            text,
  p_amount                numeric,
  p_method                public.payment_method,
  p_receipt_attachment_id uuid default null,
  p_receipt_storage_path  text default null,
  p_receipt_mime          text default null
) returns public.payments
language plpgsql security definer set search_path = public as $$
declare
  v_order   public.orders;
  v_tech    public.technicians;
  v_pay     public.payments;
  v_receipt uuid := p_receipt_attachment_id;
begin
  perform public.assert_actor(p_actor_role, p_actor_name);
  select * into v_order from public.orders where id = p_order_id for update;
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
  if p_method is null then
    raise exception 'Payment method is required (cash, transfer, card or ewallet)' using errcode = 'SJ004';
  end if;
  if p_amount is null or p_amount <= 0 then
    raise exception 'amount must be > 0' using errcode = 'SJ004';
  end if;
  if v_receipt is not null and nullif(p_receipt_storage_path, '') is not null then
    raise exception 'Give either receipt_attachment_id or receipt_storage_path, not both' using errcode = 'SJ004';
  end if;

  if v_receipt is not null then
    if not exists (select 1 from public.attachments
                    where id = v_receipt and order_id = p_order_id and kind = 'receipt') then
      raise exception 'Receipt % is not a receipt of order %', v_receipt, v_order.order_no using errcode = 'SJ004';
    end if;
    if exists (select 1 from public.payments where receipt_attachment_id = v_receipt) then
      raise exception 'Receipt % is already linked to another payment', v_receipt using errcode = 'SJ004';
    end if;
  elsif nullif(p_receipt_storage_path, '') is not null then
    perform public.assert_attachment_path(p_order_id, p_receipt_storage_path);
    insert into public.attachments (order_id, kind, storage_path, mime, created_by)
    values (p_order_id, 'receipt', p_receipt_storage_path, p_receipt_mime, btrim(p_actor_name))
    returning id into v_receipt;
  end if;

  insert into public.payments (order_id, amount, method, receipt_attachment_id, received_by)
  values (p_order_id, round(p_amount, 2), p_method, v_receipt, btrim(p_actor_name))
  returning * into v_pay;

  insert into public.order_events (order_id, actor_role, actor_name, action, from_status, to_status, payload)
  values (p_order_id, p_actor_role, btrim(p_actor_name), 'payment', v_order.status, v_order.status,
          jsonb_build_object('payment_id', v_pay.id, 'amount', v_pay.amount, 'method', p_method,
                             'receipt_attachment_id', v_receipt));
  return v_pay;
end $$;

-- ---------------------------------------------------------------------------
-- mark_notification — optional actor check.
--   With p_actor_role + p_actor_name:
--     manager audience    -> manager or admin
--     technician audience -> admin, or the technician the message was sent to
--     customer audience   -> admin, manager, or the order's assigned technician
--   Without them (the deployed UI's 2-arg call): allowed, as before. This is the
--   documented mock-auth limitation; a real JWT app_role still has to match via
--   assert_actor when an actor is passed.
--   Status can move pending -> sent|failed and failed -> sent; sent is final.
-- ---------------------------------------------------------------------------
drop function if exists public.mark_notification(uuid, public.notification_status);

create or replace function public.mark_notification(
  p_notification_id uuid,
  p_status          public.notification_status default 'sent',
  p_actor_role      public.actor_role default null,
  p_actor_name      text default null
) returns public.notifications
language plpgsql security definer set search_path = public as $$
declare
  v_n     public.notifications;
  v_order public.orders;
  v_tech  public.technicians;
  v_ok    boolean;
begin
  select * into v_n from public.notifications where id = p_notification_id for update;
  if not found then
    raise exception 'Notification % not found', p_notification_id using errcode = 'SJ404';
  end if;
  if p_status is null or p_status = 'pending' then
    raise exception 'status must be sent or failed' using errcode = 'SJ004';
  end if;

  if p_actor_role is not null or p_actor_name is not null then
    perform public.assert_actor(p_actor_role, p_actor_name);
    select * into v_order from public.orders where id = v_n.order_id;
    select * into v_tech from public.technicians where id = v_order.assigned_technician_id;
    v_ok := case v_n.audience
      when 'manager'    then p_actor_role in ('manager', 'admin')
      when 'technician' then p_actor_role = 'admin'
                             or (p_actor_role = 'technician'
                                 and lower(btrim(coalesce(v_n.recipient_name, ''))) = lower(btrim(p_actor_name)))
      when 'customer'   then p_actor_role in ('admin', 'manager')
                             or (p_actor_role = 'technician' and v_tech.id is not null
                                 and lower(btrim(v_tech.name)) = lower(btrim(p_actor_name)))
      else false
    end;
    if not v_ok then
      raise exception '% % cannot update a % notification on order %',
        p_actor_role, p_actor_name, v_n.audience, v_order.order_no using errcode = 'SJ002';
    end if;
  end if;

  if v_n.status = 'sent' and p_status <> 'sent' then
    raise exception 'Notification already sent' using errcode = 'SJ001';
  end if;

  update public.notifications
     set status = p_status,
         sent_at = case when p_status = 'sent' then coalesce(sent_at, now()) else sent_at end
   where id = p_notification_id
  returning * into v_n;
  return v_n;
end $$;

-- ---------------------------------------------------------------------------
-- Grants (dropped functions lose theirs; helpers stay internal)
-- ---------------------------------------------------------------------------
revoke execute on function public.assert_attachment_path(uuid, text) from public, anon, authenticated;
revoke execute on function public.parse_attachment_kind(text) from public, anon, authenticated;
revoke execute on function public.parse_payment_method(text) from public, anon, authenticated;
revoke execute on function public.parse_bool(text, text) from public, anon, authenticated;
revoke execute on function public.parse_timestamptz(text, text) from public, anon, authenticated;
revoke execute on function public.parse_money(text, text) from public, anon, authenticated;

revoke execute on function public.record_payment(uuid, public.actor_role, text, numeric, public.payment_method, uuid, text, text) from public;
grant  execute on function public.record_payment(uuid, public.actor_role, text, numeric, public.payment_method, uuid, text, text) to anon, authenticated;
revoke execute on function public.mark_notification(uuid, public.notification_status, public.actor_role, text) from public;
grant  execute on function public.mark_notification(uuid, public.notification_status, public.actor_role, text) to anon, authenticated;
-- Replaced in place (create or replace keeps grants), restated for clarity:
grant execute on function public.transition_order(uuid, public.order_status, public.actor_role, text, jsonb) to anon, authenticated;
grant execute on function public.complete_job(uuid, text, text, numeric, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.add_attachment(uuid, public.actor_role, text, text, public.attachment_kind, text, bigint) to anon, authenticated;
