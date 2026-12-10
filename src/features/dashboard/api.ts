// Dashboard data access. Every number is aggregated in SQL by read-only RPCs:
// the same technician_leaderboard / count_jobs the AI tools call (0004), plus
// dashboard_kpis (0007) for reschedule totals and open jobs at a point in time.
import { supabase } from '../../lib/supabase';
import { toSen } from '../../lib/money';
import type { CountGroupBy, CountJobsRow, DbMoney, LeaderboardRow, OrderStatus, Uuid } from '../../types/domain';
import type { KpiSnapshot } from './metrics';

interface Period {
  from: Date;
  to: Date;
}

const iso = (p: Period) => ({ p_from: p.from.toISOString(), p_to: p.to.toISOString() });
const OPEN_STATUSES: OrderStatus[] = ['new', 'assigned', 'in_progress'];

interface DashboardKpisRow {
  jobs_completed: number;
  total_amount: DbMoney;
  reschedules: number;
  reschedules_unassigned: number;
  open_jobs: number;
  open_as_of: string;
}

/** PostgREST says the function is not in its schema cache (0007 not pasted yet). */
export function isMissingFunction(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const e = err as { code?: unknown; message?: unknown };
  return e.code === 'PGRST202' || e.code === '42883' || /could not find the function/i.test(String(e.message ?? ''));
}

export async function fetchLeaderboard(p: Period, branchId: Uuid | null): Promise<LeaderboardRow[]> {
  const { data, error } = await supabase.rpc('technician_leaderboard', { ...iso(p), p_branch_id: branchId, p_limit: 200 });
  if (error) throw error;
  return (data ?? []) as LeaderboardRow[];
}

export async function fetchCount(
  p: Period | null,
  opts: { groupBy?: CountGroupBy; branchId: Uuid | null; status?: OrderStatus[] },
): Promise<CountJobsRow[]> {
  const { data, error } = await supabase.rpc('count_jobs', {
    ...(p ? iso(p) : {}),
    p_group_by: opts.groupBy ?? null,
    p_branch_id: opts.branchId,
    p_status: opts.status ?? null,
    p_date_field: 'completed',
  });
  if (error) throw error;
  return (data ?? []) as CountJobsRow[];
}

async function fetchKpiRow(p: Period, branchId: Uuid | null): Promise<DashboardKpisRow> {
  const { data, error } = await supabase.rpc('dashboard_kpis', { ...iso(p), p_branch_id: branchId });
  if (error) throw error;
  const row = (data as DashboardKpisRow[] | null)?.[0];
  if (!row) throw new Error('dashboard_kpis returned no row');
  return row;
}

export interface KpiResult {
  current: KpiSnapshot;
  previous: KpiSnapshot;
  /** 'full' = dashboard_kpis (0007); 'fallback' = 0004 RPCs only. */
  source: 'full' | 'fallback';
  /** Reschedules on orders with no technician (not in any leaderboard row). */
  unassignedReschedules: number;
}

const fromKpiRow = (r: DashboardKpisRow): KpiSnapshot => ({
  jobsCompleted: Number(r.jobs_completed),
  totalSen: toSen(r.total_amount),
  reschedules: Number(r.reschedules),
  openJobs: Number(r.open_jobs),
  openAsOf: r.open_as_of,
});

/**
 * Headline numbers for the range and the comparison period. Falls back to the
 * 0004 RPCs when dashboard_kpis is missing: completed + amount from count_jobs,
 * reschedules summed from technician_leaderboard, open jobs = today's snapshot
 * (no comparison).
 */
let kpisMissing = false; // remembered per page load so we stop asking for a missing RPC

export async function fetchKpis(cur: Period, prev: Period, branchId: Uuid | null): Promise<KpiResult> {
  if (!kpisMissing) try {
    const [c, p] = await Promise.all([fetchKpiRow(cur, branchId), fetchKpiRow(prev, branchId)]);
    return {
      current: fromKpiRow(c),
      previous: fromKpiRow(p),
      source: 'full',
      unassignedReschedules: Number(c.reschedules_unassigned),
    };
  } catch (e) {
    if (!isMissingFunction(e)) throw e;
    kpisMissing = true;
  }
  const [cc, pc, clb, plb, open] = await Promise.all([
    fetchCount(cur, { branchId }),
    fetchCount(prev, { branchId }),
    fetchLeaderboard(cur, branchId),
    fetchLeaderboard(prev, branchId),
    fetchCount(null, { branchId, status: OPEN_STATUSES }),
  ]);
  const snap = (rows: CountJobsRow[], lb: LeaderboardRow[], openJobs: number | null): KpiSnapshot => ({
    jobsCompleted: Number(rows[0]?.job_count ?? 0),
    totalSen: toSen(rows[0]?.total_amount ?? 0),
    reschedules: lb.reduce((a, r) => a + Number(r.reschedules), 0),
    openJobs,
    openAsOf: openJobs === null ? null : new Date().toISOString(),
  });
  const isCurrent = cur.to.getTime() > Date.now();
  return {
    current: snap(cc, clb, isCurrent ? Number(open[0]?.job_count ?? 0) : null),
    previous: snap(pc, plb, null),
    source: 'fallback',
    unassignedReschedules: 0,
  };
}

export interface SeriesResult {
  daily: CountJobsRow[];
  weekly: CountJobsRow[];
  byService: CountJobsRow[];
  byBranch: CountJobsRow[];
}

export async function fetchSeries(range: Period, trend: Period, branchId: Uuid | null): Promise<SeriesResult> {
  const [daily, weekly, byService, byBranch] = await Promise.all([
    fetchCount(range, { groupBy: 'day', branchId }),
    fetchCount(trend, { groupBy: 'week', branchId }),
    fetchCount(range, { groupBy: 'service_type', branchId }),
    fetchCount(range, { groupBy: 'branch', branchId }),
  ]);
  return { daily, weekly, byService, byBranch };
}
