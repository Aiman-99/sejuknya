-- =============================================================================
-- 0003_rls_storage.sql — Row Level Security, grants, Storage bucket
-- Owner: sejuk-architect.
--
-- DEMO SECURITY MODEL (mock login) — trade-off, documented in docs/data-model.md
--   * The browser uses the anon key. anon/authenticated may SELECT every table
--     (internal ops tool, fictional data) but may NOT insert/update/delete any
--     table directly: there are no write policies and write grants are revoked.
--   * All writes go through SECURITY DEFINER RPCs (0002), which enforce the
--     state machine, role and assignee rules in one place.
--   * The actor role/name passed to the RPCs is asserted by the client (mock
--     login), so a malicious caller with the anon key could claim "admin".
--     assert_actor() already rejects a mismatch when a real Supabase JWT carries
--     an app_role claim, so switching to Supabase Auth tightens this without
--     changing any RPC signature.
--   * The service-role key bypasses RLS and is server-only (/api functions).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- RLS: enable on every table, read-only demo policy
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array[
    'branches', 'technicians', 'orders', 'service_reports', 'attachments', 'payments',
    'order_events', 'notifications', 'reschedules', 'status_transitions'
  ] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists demo_read on public.%I', t);
    execute format('create policy demo_read on public.%I for select to anon, authenticated using (true)', t);
  end loop;
end $$;

-- ---------------------------------------------------------------------------
-- Grants: read yes, direct write no (belt and braces on top of RLS)
-- ---------------------------------------------------------------------------
grant usage on schema public to anon, authenticated;
grant select on all tables in schema public to anon, authenticated;
revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
revoke usage, select, update on sequence public.order_no_seq from anon, authenticated;

-- Functions: nothing callable by default; then whitelist the public RPCs.
revoke execute on all functions in schema public from public, anon, authenticated;

grant execute on function public.transition_order(uuid, public.order_status, public.actor_role, text, jsonb) to anon, authenticated;
grant execute on function public.create_order(public.actor_role, text, text, text, text, public.service_type, numeric, uuid, text, text, timestamptz, uuid) to anon, authenticated;
grant execute on function public.assign_technician(uuid, uuid, public.actor_role, text, timestamptz) to anon, authenticated;
grant execute on function public.complete_job(uuid, text, text, numeric, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.reschedule_order(uuid, timestamptz, text, public.actor_role, text) to anon, authenticated;
grant execute on function public.add_attachment(uuid, public.actor_role, text, text, public.attachment_kind, text, bigint) to anon, authenticated;
grant execute on function public.record_payment(uuid, public.actor_role, text, numeric, public.payment_method, uuid) to anon, authenticated;
grant execute on function public.mark_notification(uuid, public.notification_status) to anon, authenticated;
grant execute on function public.normalize_my_phone(text) to anon, authenticated;
grant execute on function public.wa_link(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Storage: private bucket job-attachments
--   Path convention: orders/<order_id>/<uuid>.<ext>
--   Reads go through signed URLs (createSignedUrl), which needs the SELECT policy.
--   Uploads allowed for anon (mock login) only under orders/; no update/delete.
-- ---------------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'job-attachments', 'job-attachments', false, 26214400,   -- 25 MB per file
  array['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif',
        'video/mp4', 'video/quicktime', 'video/webm', 'application/pdf']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "job-attachments read" on storage.objects;
create policy "job-attachments read" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'job-attachments');

drop policy if exists "job-attachments upload" on storage.objects;
create policy "job-attachments upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'job-attachments' and (storage.foldername(name))[1] = 'orders');
