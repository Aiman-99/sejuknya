// Pure dashboard maths: period-over-period change, averages, leaderboard
// sorting and the reconciliation check. Money stays in integer sen.
import { formatRM, toSen, type Sen } from '../../lib/money';
import type { CountJobsRow, DbMoney, LeaderboardRow } from '../../types/domain';

// ---------------------------------------------------------------------------
// Change vs previous period
// ---------------------------------------------------------------------------
export type Direction = 'up' | 'down' | 'flat';
export type Tone = 'good' | 'bad' | 'neutral';

export interface Change {
  direction: Direction;
  delta: number;
  /** Whole-number percent, or null when the previous value was 0. */
  pct: number | null;
  /** Arrow + words, so the meaning never rests on colour: "▲ 3 (+25%)". */
  text: string;
  /** Screen-reader sentence: "up 3 (25%)". */
  spoken: string;
  tone: Tone;
}

export function periodChange(
  current: number,
  previous: number,
  opts: { format?: (n: number) => string; higherIsBetter?: boolean | null } = {},
): Change {
  const format = opts.format ?? ((n: number) => n.toLocaleString('en-MY'));
  const delta = current - previous;
  const direction: Direction = delta > 0 ? 'up' : delta < 0 ? 'down' : 'flat';
  const pct = previous === 0 ? null : Math.round((Math.abs(delta) * 100) / Math.abs(previous));
  const pctText = pct === null ? (delta === 0 ? '' : ' (new)') : ` (${delta < 0 ? '−' : '+'}${pct}%)`;
  const text = direction === 'flat' ? '■ No change' : `${direction === 'up' ? '▲' : '▼'} ${format(Math.abs(delta))}${pctText}`;
  const spoken = direction === 'flat' ? 'no change' : `${direction} ${format(Math.abs(delta))}${pct === null ? '' : ` (${pct}%)`}`;
  const better = opts.higherIsBetter;
  const tone: Tone =
    direction === 'flat' || better === null || better === undefined
      ? 'neutral'
      : (direction === 'up') === better ? 'good' : 'bad';
  return { direction, delta, pct, text, spoken, tone };
}

export const formatCount = (n: number): string => n.toLocaleString('en-MY');
export const formatSen = (n: number): string => formatRM(n);

/** Average job value in sen, rounded half up with integer maths; null if no jobs. */
export function averageSen(totalSen: Sen, jobs: number): Sen | null {
  if (jobs <= 0) return null;
  return Math.floor((2 * totalSen + jobs) / (2 * jobs));
}

// ---------------------------------------------------------------------------
// KPI snapshot
// ---------------------------------------------------------------------------
export interface KpiSnapshot {
  jobsCompleted: number;
  totalSen: Sen;
  reschedules: number;
  /** Open (new / assigned / in progress) at `openAsOf`; null when unknown. */
  openJobs: number | null;
  openAsOf: string | null;
}

export interface KpiCardModel {
  id: 'jobs' | 'amount' | 'reschedules' | 'avg' | 'open';
  label: string;
  value: string;
  hint: string;
  change: Change | null;
}

export function buildKpiCards(cur: KpiSnapshot, prev: KpiSnapshot | null, openHint: string): KpiCardModel[] {
  const avgCur = averageSen(cur.totalSen, cur.jobsCompleted);
  const avgPrev = prev ? averageSen(prev.totalSen, prev.jobsCompleted) : null;
  return [
    {
      id: 'jobs', label: 'Jobs completed', value: formatCount(cur.jobsCompleted), hint: 'Completed in range',
      change: prev ? periodChange(cur.jobsCompleted, prev.jobsCompleted, { higherIsBetter: true }) : null,
    },
    {
      id: 'amount', label: 'Total amount', value: formatRM(cur.totalSen), hint: 'Final amounts of completed jobs',
      change: prev ? periodChange(cur.totalSen, prev.totalSen, { format: formatSen, higherIsBetter: true }) : null,
    },
    {
      id: 'reschedules', label: 'Postponed / rescheduled', value: formatCount(cur.reschedules), hint: 'Reschedules logged in range',
      change: prev ? periodChange(cur.reschedules, prev.reschedules, { higherIsBetter: false }) : null,
    },
    {
      id: 'avg', label: 'Average job value', value: avgCur === null ? '—' : formatRM(avgCur), hint: 'Total amount ÷ jobs completed',
      change: avgCur !== null && avgPrev !== null ? periodChange(avgCur, avgPrev, { format: formatSen, higherIsBetter: true }) : null,
    },
    {
      id: 'open', label: 'Open jobs', value: cur.openJobs === null ? '—' : formatCount(cur.openJobs), hint: openHint,
      change: cur.openJobs !== null && prev?.openJobs != null
        ? periodChange(cur.openJobs, prev.openJobs, { higherIsBetter: null })
        : null,
    },
  ];
}

// ---------------------------------------------------------------------------
// Leaderboard
// ---------------------------------------------------------------------------
export interface LeaderRow {
  rank: number;
  technicianId: string;
  name: string;
  branch: string;
  jobs: number;
  amountSen: Sen;
  reschedules: number;
  avgDurationMinutes: number | null;
  aboveAverage: boolean;
}

export type SortKey = 'rank' | 'name' | 'jobs' | 'amount' | 'reschedules';
export type SortDir = 'asc' | 'desc';

/** Team average jobs completed: mean over the leaderboard rows (same as workload_stats). */
export function teamAverage(rows: readonly { jobs: number }[]): number {
  if (rows.length === 0) return 0;
  return rows.reduce((a, r) => a + r.jobs, 0) / rows.length;
}

/**
 * Same overload rule as workload_stats (0004), so the dashboard flag and the
 * AI's "who is overloaded?" answer agree: jobs >= max(1.5 x avg, avg + 3).
 */
export const ABOVE_AVERAGE_FACTOR = 1.5;
export const ABOVE_AVERAGE_MIN_EXTRA = 3;
export const isAboveAverage = (jobs: number, avg: number): boolean =>
  avg > 0 && jobs >= Math.max(ABOVE_AVERAGE_FACTOR * avg, avg + ABOVE_AVERAGE_MIN_EXTRA);

export function toLeaderRows(rows: readonly LeaderboardRow[]): LeaderRow[] {
  const base = rows.map((r) => ({
    rank: Number(r.rank),
    technicianId: r.technician_id,
    name: r.technician_name,
    branch: r.branch_name,
    jobs: Number(r.jobs_completed),
    amountSen: toSen(r.total_amount),
    reschedules: Number(r.reschedules),
    avgDurationMinutes: r.avg_duration_minutes,
    aboveAverage: false,
  }));
  const avg = teamAverage(base);
  return base.map((r) => ({ ...r, aboveAverage: isAboveAverage(r.jobs, avg) }));
}

export function sortLeaderRows(rows: readonly LeaderRow[], key: SortKey, dir: SortDir): LeaderRow[] {
  const val = (r: LeaderRow): number | string => {
    switch (key) {
      case 'rank': return r.rank;
      case 'name': return r.name.toLowerCase();
      case 'jobs': return r.jobs;
      case 'amount': return r.amountSen;
      case 'reschedules': return r.reschedules;
    }
  };
  const sign = dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const va = val(a);
    const vb = val(b);
    if (va < vb) return -sign;
    if (va > vb) return sign;
    // Ties: keep the official ranking, then name.
    return a.rank - b.rank || a.name.localeCompare(b.name);
  });
}

/** Default direction when a column header is first clicked. */
export const defaultSortDir = (key: SortKey): SortDir => (key === 'rank' || key === 'name' ? 'asc' : 'desc');

export interface Reconciliation {
  ok: boolean;
  leaderboardJobs: number;
  leaderboardSen: Sen;
  totalJobs: number;
  totalSen: Sen;
}

/** The dashboard total must equal the sum of the leaderboard rows. */
export function reconcile(rows: readonly LeaderRow[], totalJobs: number, totalSen: Sen): Reconciliation {
  const leaderboardJobs = rows.reduce((a, r) => a + r.jobs, 0);
  const leaderboardSen = rows.reduce((a, r) => a + r.amountSen, 0);
  return {
    ok: leaderboardJobs === totalJobs && leaderboardSen === totalSen,
    leaderboardJobs, leaderboardSen, totalJobs, totalSen,
  };
}

// ---------------------------------------------------------------------------
// Series
// ---------------------------------------------------------------------------
export interface SeriesPoint {
  key: string;
  label: string;
  /** null = no data yet (a future day). */
  jobs: number | null;
  amountSen: number | null;
  /** Ringgit as a number, only for chart scaling. Never summed or displayed. */
  amountRM: number | null;
}

/** Zero-fill count_jobs(group_by day|week) rows onto fixed buckets. */
export function fillSeries(
  buckets: readonly { key: string; label: string; future?: boolean }[],
  rows: readonly CountJobsRow[],
): SeriesPoint[] {
  const byKey = new Map(rows.map((r) => [r.group_key, r]));
  return buckets.map((b) => {
    const r = byKey.get(b.key);
    if (b.future && !r) return { key: b.key, label: b.label, jobs: null, amountSen: null, amountRM: null };
    const sen = r ? toSen(r.total_amount) : 0;
    return { key: b.key, label: b.label, jobs: r ? Number(r.job_count) : 0, amountSen: sen, amountRM: sen / 100 };
  });
}

export interface BreakdownRow {
  key: string;
  label: string;
  jobs: number;
  amountSen: Sen;
}

export function toBreakdown(rows: readonly CountJobsRow[], labelOf: (key: string) => string = (k) => k): BreakdownRow[] {
  return rows
    .map((r) => ({ key: r.group_key, label: labelOf(r.group_key), jobs: Number(r.job_count), amountSen: toSen(r.total_amount) }))
    .sort((a, b) => b.jobs - a.jobs || b.amountSen - a.amountSen || a.label.localeCompare(b.label));
}

export const sumJobs = (rows: readonly { jobs: number | null }[]): number => rows.reduce((a, r) => a + (r.jobs ?? 0), 0);
export const sumSen = (rows: readonly { amountSen: number | null }[]): Sen => rows.reduce((a, r) => a + (r.amountSen ?? 0), 0);

export const moneyToSen = (v: DbMoney | null | undefined): Sen => toSen(v ?? 0);
