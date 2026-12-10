-- =============================================================================
-- 0007_dashboard.sql — KPI dashboard summary (bonus module)
-- Owner: sejuk-dashboard (applied by sejuk-architect).
--
-- Everything else the dashboard needs already exists in 0004 and is shared with
-- the AI tools (technician_leaderboard, count_jobs grouped by day / week /
-- service_type / branch). This adds the two numbers 0004 cannot give:
--   * reschedules logged in a range for ALL orders (incl. unassigned ones)
--   * open jobs at a point in time, so the open-jobs card can compare periods
--
-- Rules (same as 0004): read-only, SECURITY INVOKER, half-open [p_from, p_to),
-- MYT is resolved by the caller, one row out. Idempotent (create or replace).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- dashboard_kpis — one row of headline numbers for a range.
--   jobs_completed / total_amount : orders with completed_at in [p_from, p_to)
--                                   (same filter as count_jobs, date_field completed)
--   reschedules                   : reschedules.at in range (order branch filter)
--   reschedules_unassigned        : the part of `reschedules` on orders that have
--                                   no technician (the leaderboard cannot show it)
--   open_jobs                     : orders open at least(p_to, p_as_of): created
--                                   before then and not completed by then, i.e.
--                                   status new / assigned / in_progress at that time.
--                                   For a range that includes now this equals the
--                                   current count of new + assigned + in_progress.
--   open_as_of                    : the instant open_jobs was measured at
--   p_branch_id filters on the ORDER's branch (like count_jobs).
-- ---------------------------------------------------------------------------
create or replace function public.dashboard_kpis(
  p_from       timestamptz,
  p_to         timestamptz,
  p_branch_id  uuid default null,
  p_as_of      timestamptz default now()
) returns table (
  jobs_completed          bigint,
  total_amount            numeric,
  reschedules             bigint,
  reschedules_unassigned  bigint,
  open_jobs               bigint,
  open_as_of              timestamptz
)
language plpgsql stable security invoker as $$
declare
  v_at timestamptz := least(p_to, coalesce(p_as_of, now()));
begin
  if p_from is null or p_to is null or p_to <= p_from then
    raise exception 'dashboard_kpis needs p_from < p_to' using errcode = 'SJ004';
  end if;
  if p_to - p_from > interval '400 days' then
    raise exception 'dashboard_kpis range is limited to 400 days' using errcode = 'SJ004';
  end if;
  return query
  select
    (select count(*) from public.v_jobs j
      where j.completed_at >= p_from and j.completed_at < p_to
        and (p_branch_id is null or j.branch_id = p_branch_id))::bigint,
    (select coalesce(sum(j.final_amount), 0) from public.v_jobs j
      where j.completed_at >= p_from and j.completed_at < p_to
        and (p_branch_id is null or j.branch_id = p_branch_id))::numeric(12,2),
    (select count(*) from public.reschedules r join public.orders o on o.id = r.order_id
      where r.at >= p_from and r.at < p_to
        and (p_branch_id is null or o.branch_id = p_branch_id))::bigint,
    (select count(*) from public.reschedules r join public.orders o on o.id = r.order_id
      where r.at >= p_from and r.at < p_to and o.assigned_technician_id is null
        and (p_branch_id is null or o.branch_id = p_branch_id))::bigint,
    (select count(*) from public.orders o
      where o.created_at < v_at
        and (o.completed_at is null or o.completed_at >= v_at)
        and (p_branch_id is null or o.branch_id = p_branch_id))::bigint,
    v_at;
end $$;

revoke execute on function public.dashboard_kpis(timestamptz, timestamptz, uuid, timestamptz) from public;
grant execute on function public.dashboard_kpis(timestamptz, timestamptz, uuid, timestamptz) to anon, authenticated;
