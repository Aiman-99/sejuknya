-- =============================================================================
-- 0004_read_models.sql — read-only views/RPCs shared by the dashboard and the AI
-- Owner: sejuk-architect.
--
-- Rules
--   * Read-only, SECURITY INVOKER (RLS applies), every list has a row limit.
--   * Ranges are half-open [p_from, p_to). Callers resolve "today", "this week"
--     etc. in Asia/Kuala_Lumpur (src/lib/dates.ts or resolve_date_range()).
--   * Weeks are Monday–Sunday MYT.
--   * "Completed" = completed_at set (status job_done, reviewed or closed);
--     date filters on completed jobs use orders.completed_at.
--   * Amounts are final_amount from service_reports (quoted + extra).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- v_jobs: one flat row per order (the shape list_jobs returns)
-- ---------------------------------------------------------------------------
create or replace view public.v_jobs with (security_invoker = true) as
select
  o.id                      as order_id,
  o.order_no,
  o.status,
  o.service_type,
  o.customer_name,
  o.customer_phone,
  o.address,
  o.problem_description,
  o.branch_id,
  b.name                    as branch_name,
  o.assigned_technician_id  as technician_id,
  t.name                    as technician_name,
  o.quoted_price,
  sr.extra_charges,
  sr.final_amount,
  o.scheduled_at,
  o.created_at,
  o.assigned_at,
  o.started_at,
  o.completed_at,
  o.reviewed_at,
  o.closed_at,
  o.review_flagged,
  case when o.started_at is not null and o.completed_at is not null
       then round(extract(epoch from (o.completed_at - o.started_at)) / 60)::int end
                            as duration_minutes,
  coalesce(rs.reschedule_count, 0)::int   as reschedule_count,
  coalesce(att.photo_count, 0)::int       as photo_count,
  coalesce(att.attachment_count, 0)::int  as attachment_count
from public.orders o
join public.branches b on b.id = o.branch_id
left join public.technicians t on t.id = o.assigned_technician_id
left join public.service_reports sr on sr.order_id = o.id
left join lateral (
  select count(*) as reschedule_count from public.reschedules r where r.order_id = o.id
) rs on true
left join lateral (
  select count(*) filter (where a.kind = 'photo') as photo_count,
         count(*) filter (where a.kind <> 'receipt') as attachment_count
  from public.attachments a where a.order_id = o.id
) att on true;

-- Helper: pick the timestamp a date filter applies to.
create or replace function public.job_date(j public.v_jobs, p_date_field text)
returns timestamptz language sql immutable as $$
  select case p_date_field
           when 'completed' then j.completed_at
           when 'scheduled' then j.scheduled_at
           when 'created'   then j.created_at
         end;
$$;

create or replace function public.check_date_field(p_date_field text)
returns void language plpgsql immutable as $$
begin
  if p_date_field is null or p_date_field not in ('completed', 'scheduled', 'created') then
    raise exception 'date_field must be completed, scheduled or created (got %)', p_date_field
      using errcode = 'SJ004';
  end if;
end $$;

-- ---------------------------------------------------------------------------
-- list_jobs — filtered job list, newest first, max 200 rows (default 50).
--   p_technician: technician name (case-insensitive exact) or id.
-- ---------------------------------------------------------------------------
create or replace function public.list_jobs(
  p_from          timestamptz default null,
  p_to            timestamptz default null,
  p_technician    text default null,
  p_status        public.order_status[] default null,
  p_service_type  public.service_type default null,
  p_date_field    text default 'completed',
  p_branch_id     uuid default null,
  p_limit         int default 50
) returns setof public.v_jobs
language plpgsql stable as $$
begin
  perform public.check_date_field(p_date_field);
  return query
  select j.*
    from public.v_jobs j
   where (p_technician is null
          or lower(j.technician_name) = lower(btrim(p_technician))
          or j.technician_id::text = btrim(p_technician))
     and (p_status is null or j.status = any (p_status))
     and (p_service_type is null or j.service_type = p_service_type)
     and (p_branch_id is null or j.branch_id = p_branch_id)
     and (p_from is null or public.job_date(j, p_date_field) >= p_from)
     and (p_to   is null or public.job_date(j, p_date_field) <  p_to)
   order by coalesce(public.job_date(j, p_date_field), j.created_at) desc, j.order_no desc
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

-- ---------------------------------------------------------------------------
-- count_jobs — counts + amount, optionally grouped.
--   p_group_by: null | technician | status | service_type | branch | day | week
--   day/week keys are MYT dates (week key = Monday, YYYY-MM-DD).
-- ---------------------------------------------------------------------------
create or replace function public.count_jobs(
  p_from          timestamptz default null,
  p_to            timestamptz default null,
  p_status        public.order_status[] default null,
  p_technician    text default null,
  p_service_type  public.service_type default null,
  p_date_field    text default 'completed',
  p_group_by      text default null,
  p_branch_id     uuid default null
) returns table (group_key text, job_count bigint, total_amount numeric)
language plpgsql stable as $$
begin
  perform public.check_date_field(p_date_field);
  if p_group_by is not null and p_group_by not in ('technician', 'status', 'service_type', 'branch', 'day', 'week') then
    raise exception 'group_by must be technician, status, service_type, branch, day or week (got %)', p_group_by
      using errcode = 'SJ004';
  end if;
  return query
  select g.k, g.n, g.amt from (
    select
      case p_group_by
        when 'technician'   then coalesce(j.technician_name, 'Unassigned')
        when 'status'       then j.status::text
        when 'service_type' then j.service_type::text
        when 'branch'       then j.branch_name
        when 'day'  then to_char(public.job_date(j, p_date_field) at time zone 'Asia/Kuala_Lumpur', 'YYYY-MM-DD')
        when 'week' then to_char(date_trunc('week', public.job_date(j, p_date_field) at time zone 'Asia/Kuala_Lumpur'), 'YYYY-MM-DD')
        else 'all'
      end as k,
      count(*)::bigint as n,
      coalesce(sum(j.final_amount), 0)::numeric(12,2) as amt
    from public.v_jobs j
    where (p_technician is null
           or lower(j.technician_name) = lower(btrim(p_technician))
           or j.technician_id::text = btrim(p_technician))
      and (p_status is null or j.status = any (p_status))
      and (p_service_type is null or j.service_type = p_service_type)
      and (p_branch_id is null or j.branch_id = p_branch_id)
      and (p_from is null or public.job_date(j, p_date_field) >= p_from)
      and (p_to   is null or public.job_date(j, p_date_field) <  p_to)
    group by 1
  ) g
  order by case when p_group_by in ('day', 'week') then g.k end asc nulls last,
           g.n desc, g.k
  limit 200;
end $$;

-- ---------------------------------------------------------------------------
-- technician_leaderboard — jobs completed, total amount, reschedules, avg duration.
--   Completed jobs counted by orders.completed_at in range for the assignee.
--   Reschedules counted by reschedules.at in range for orders currently
--   assigned to the technician. Includes active technicians with zero jobs.
-- ---------------------------------------------------------------------------
create or replace function public.technician_leaderboard(
  p_from       timestamptz,
  p_to         timestamptz,
  p_branch_id  uuid default null,
  p_limit      int default 50
) returns table (
  rank                  int,
  technician_id         uuid,
  technician_name       text,
  branch_name           text,
  jobs_completed        bigint,
  total_amount          numeric,
  reschedules           bigint,
  avg_duration_minutes  int
)
language sql stable as $$
  with done as (
    select j.technician_id,
           count(*) as jobs_completed,
           coalesce(sum(j.final_amount), 0)::numeric(12,2) as total_amount,
           round(avg(j.duration_minutes))::int as avg_duration_minutes
      from public.v_jobs j
     where j.completed_at >= p_from and j.completed_at < p_to
     group by j.technician_id
  ), rs as (
    select o.assigned_technician_id as technician_id, count(*) as reschedules
      from public.reschedules r
      join public.orders o on o.id = r.order_id
     where r.at >= p_from and r.at < p_to
     group by o.assigned_technician_id
  )
  select (rank() over (order by coalesce(d.jobs_completed, 0) desc, coalesce(d.total_amount, 0) desc))::int,
         t.id, t.name, b.name,
         coalesce(d.jobs_completed, 0)::bigint,
         coalesce(d.total_amount, 0)::numeric(12,2),
         coalesce(rs.reschedules, 0)::bigint,
         d.avg_duration_minutes
    from public.technicians t
    join public.branches b on b.id = t.branch_id
    left join done d on d.technician_id = t.id
    left join rs on rs.technician_id = t.id
   where (t.active or d.jobs_completed is not null)
     and (p_branch_id is null or t.branch_id = p_branch_id)
   order by 1, t.name
   limit least(greatest(coalesce(p_limit, 50), 1), 200);
$$;

-- ---------------------------------------------------------------------------
-- workload_stats — per-technician completed jobs vs team average in range,
-- plus jobs currently open (assigned / in_progress). Flags overload when
-- completed >= max(1.5 x average, average + 3).
-- ---------------------------------------------------------------------------
create or replace function public.workload_stats(
  p_from       timestamptz,
  p_to         timestamptz,
  p_branch_id  uuid default null
) returns table (
  technician_id       uuid,
  technician_name     text,
  branch_name         text,
  jobs_completed      bigint,
  open_jobs           bigint,
  reschedules         bigint,
  team_avg_completed  numeric,
  ratio_vs_avg        numeric,
  overloaded          boolean
)
language sql stable as $$
  with lb as (
    select * from public.technician_leaderboard(p_from, p_to, p_branch_id, 200)
  ), open_j as (
    select assigned_technician_id as technician_id, count(*) as open_jobs
      from public.orders
     where status in ('assigned', 'in_progress')
     group by assigned_technician_id
  ), avg_c as (
    select coalesce(avg(jobs_completed), 0)::numeric as a from lb
  )
  select lb.technician_id, lb.technician_name, lb.branch_name,
         lb.jobs_completed,
         coalesce(oj.open_jobs, 0)::bigint,
         lb.reschedules,
         round(avg_c.a, 2),
         case when avg_c.a > 0 then round(lb.jobs_completed / avg_c.a, 2) end,
         (avg_c.a > 0 and lb.jobs_completed >= greatest(avg_c.a * 1.5, avg_c.a + 3))
    from lb
    cross join avg_c
    left join open_j oj on oj.technician_id = lb.technician_id
   order by lb.jobs_completed desc, lb.technician_name;
$$;

-- ---------------------------------------------------------------------------
-- get_order — full detail as JSON (order no or uuid). null if not found.
-- ---------------------------------------------------------------------------
create or replace function public.get_order(p_order_no text)
returns jsonb language sql stable as $$
  select jsonb_build_object(
    'order',          to_jsonb(j),
    'admin_notes',    o.admin_notes,
    'review_note',    o.review_note,
    'created_by',     o.created_by,
    'service_report', (select to_jsonb(sr) from public.service_reports sr where sr.order_id = o.id),
    'attachments',    coalesce((select jsonb_agg(to_jsonb(a) order by a.created_at)
                                  from public.attachments a where a.order_id = o.id), '[]'::jsonb),
    'payments',       coalesce((select jsonb_agg(to_jsonb(p) order by p.received_at)
                                  from public.payments p where p.order_id = o.id), '[]'::jsonb),
    'reschedules',    coalesce((select jsonb_agg(to_jsonb(r) order by r.at)
                                  from public.reschedules r where r.order_id = o.id), '[]'::jsonb),
    'events',         coalesce((select jsonb_agg(to_jsonb(e) order by e.at, e.id)
                                  from public.order_events e where e.order_id = o.id), '[]'::jsonb),
    'notifications',  coalesce((select jsonb_agg(to_jsonb(n) order by n.created_at)
                                  from public.notifications n where n.order_id = o.id), '[]'::jsonb)
  )
  from public.orders o
  join public.v_jobs j on j.order_id = o.id
  where upper(o.order_no) = upper(btrim(p_order_no)) or o.id::text = lower(btrim(p_order_no))
  limit 1;
$$;

-- ---------------------------------------------------------------------------
-- resolve_date_range — named MYT ranges, so SQL and TS agree.
--   labels: today, yesterday, this_week, last_week, this_month, last_month,
--           last_7_days, last_30_days
--   description is human text for echoing back, e.g. "30 Nov – 6 Dec 2026".
-- ---------------------------------------------------------------------------
create or replace function public.resolve_date_range(p_label text, p_now timestamptz default now())
returns table (label text, range_from timestamptz, range_to timestamptz, description text)
language plpgsql stable as $$
declare
  tz constant text := 'Asia/Kuala_Lumpur';
  v_local timestamp := p_now at time zone tz;
  v_day   timestamp := date_trunc('day', v_local);
  f timestamp; t timestamp;
begin
  case lower(btrim(p_label))
    when 'today'        then f := v_day;                               t := v_day + interval '1 day';
    when 'yesterday'    then f := v_day - interval '1 day';            t := v_day;
    when 'this_week'    then f := date_trunc('week', v_local);         t := f + interval '7 days';
    when 'last_week'    then f := date_trunc('week', v_local) - interval '7 days'; t := f + interval '7 days';
    when 'this_month'   then f := date_trunc('month', v_local);        t := f + interval '1 month';
    when 'last_month'   then f := date_trunc('month', v_local) - interval '1 month'; t := f + interval '1 month';
    when 'last_7_days'  then f := v_day - interval '6 days';           t := v_day + interval '1 day';
    when 'last_30_days' then f := v_day - interval '29 days';          t := v_day + interval '1 day';
    else
      raise exception 'Unknown range label %', p_label using errcode = 'SJ004';
  end case;
  label := lower(btrim(p_label));
  range_from := f at time zone tz;
  range_to := t at time zone tz;
  description := case
    when t - f = interval '1 day' then to_char(f, 'FMDD Mon YYYY')
    when to_char(f, 'YYYY') = to_char(t - interval '1 day', 'YYYY')
      then to_char(f, 'FMDD Mon') || ' – ' || to_char(t - interval '1 day', 'FMDD Mon YYYY')
    else to_char(f, 'FMDD Mon YYYY') || ' – ' || to_char(t - interval '1 day', 'FMDD Mon YYYY')
  end;
  return next;
end $$;

-- ---------------------------------------------------------------------------
-- Grants (read models are callable by the browser and the /api functions)
-- ---------------------------------------------------------------------------
grant select on public.v_jobs to anon, authenticated;
revoke execute on function public.job_date(public.v_jobs, text) from public;
revoke execute on function public.check_date_field(text) from public;
grant execute on function public.job_date(public.v_jobs, text) to anon, authenticated;
grant execute on function public.check_date_field(text) to anon, authenticated;
grant execute on function public.list_jobs(timestamptz, timestamptz, text, public.order_status[], public.service_type, text, uuid, int) to anon, authenticated;
grant execute on function public.count_jobs(timestamptz, timestamptz, public.order_status[], text, public.service_type, text, text, uuid) to anon, authenticated;
grant execute on function public.technician_leaderboard(timestamptz, timestamptz, uuid, int) to anon, authenticated;
grant execute on function public.workload_stats(timestamptz, timestamptz, uuid) to anon, authenticated;
grant execute on function public.get_order(text) to anon, authenticated;
grant execute on function public.resolve_date_range(text, timestamptz) to anon, authenticated;
