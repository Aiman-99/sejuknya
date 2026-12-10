import { describe, expect, it } from 'vitest';
import type { CountJobsRow, LeaderboardRow } from '../../types/domain';
import {
  averageSen,
  buildKpiCards,
  fillSeries,
  periodChange,
  reconcile,
  sortLeaderRows,
  sumJobs,
  sumSen,
  isAboveAverage,
  toLeaderRows,
} from './metrics';
import { dayBuckets, presetRange } from './range';

const lb = (rank: number, name: string, jobs: number, amount: string, rs = 0): LeaderboardRow => ({
  rank, technician_id: `id-${name}`, technician_name: name, branch_name: 'Shah Alam',
  jobs_completed: jobs, total_amount: amount, reschedules: rs, avg_duration_minutes: 90,
});

// Shaped like this week's live data (amounts as PostgREST returns numeric: strings).
const ROWS: LeaderboardRow[] = [
  lb(1, 'Bala', 9, '1340.00', 1),
  lb(2, 'Ali', 3, '520.50'),
  lb(2, 'John', 3, '410.00', 2),
  lb(4, 'Yusoff', 1, '0.10'),
  lb(5, 'Siti', 0, '0'),
];

describe('period-over-period change', () => {
  it('shows arrow, amount and percent in text', () => {
    const c = periodChange(12, 8, { higherIsBetter: true });
    expect(c).toMatchObject({ direction: 'up', delta: 4, pct: 50, text: '▲ 4 (+50%)', tone: 'good' });
    expect(periodChange(6, 8, { higherIsBetter: true })).toMatchObject({ text: '▼ 2 (−25%)', tone: 'bad', spoken: 'down 2 (25%)' });
  });

  it('handles zero previous, no change and "lower is better"', () => {
    expect(periodChange(3, 0).text).toBe('▲ 3 (new)');
    expect(periodChange(3, 0).pct).toBeNull();
    expect(periodChange(5, 5)).toMatchObject({ direction: 'flat', text: '■ No change', tone: 'neutral' });
    expect(periodChange(4, 2, { higherIsBetter: false }).tone).toBe('bad');
    expect(periodChange(4, 2, { higherIsBetter: null }).tone).toBe('neutral');
  });

  it('formats money changes from sen', () => {
    expect(periodChange(134_000, 100_050, { format: (n) => `RM ${(n / 100).toFixed(2)}` }).text).toBe('▲ RM 339.50 (+34%)');
  });

  it('builds the five cards with average value in whole sen', () => {
    expect(averageSen(134_000, 9)).toBe(14_889); // 148.888… rounds half up
    expect(averageSen(100, 0)).toBeNull();
    const cards = buildKpiCards(
      { jobsCompleted: 9, totalSen: 134_000, reschedules: 1, openJobs: 11, openAsOf: null },
      { jobsCompleted: 6, totalSen: 90_000, reschedules: 3, openJobs: 9, openAsOf: null },
      'now',
    );
    expect(cards.map((c) => c.value)).toEqual(['9', 'RM 1,340.00', '1', 'RM 148.89', '11']);
    expect(cards.map((c) => c.change?.tone)).toEqual(['good', 'good', 'good', 'bad', 'neutral']);
    const noPrevOpen = buildKpiCards(
      { jobsCompleted: 0, totalSen: 0, reschedules: 0, openJobs: 4, openAsOf: null },
      { jobsCompleted: 0, totalSen: 0, reschedules: 0, openJobs: null, openAsOf: null },
      'now',
    );
    expect(noPrevOpen.find((c) => c.id === 'open')?.change).toBeNull();
    expect(noPrevOpen.find((c) => c.id === 'avg')?.value).toBe('—');
  });
});

describe('leaderboard', () => {
  const rows = toLeaderRows(ROWS);

  it('converts money to sen and flags > 1.5× team average', () => {
    expect(rows[0]).toMatchObject({ name: 'Bala', jobs: 9, amountSen: 134_000, aboveAverage: true }); // avg 3.2
    expect(rows.filter((r) => r.aboveAverage).map((r) => r.name)).toEqual(['Bala']);
    // Same rule as workload_stats: 4 jobs vs avg 2.5 is 1.6x but not avg + 3, so no flag.
    expect(isAboveAverage(4, 2.5)).toBe(false);
    expect(isAboveAverage(9, 2.5)).toBe(true);
    expect(isAboveAverage(1, 0)).toBe(false);
  });

  it('sorts by each column, ties keep rank then name', () => {
    expect(sortLeaderRows(rows, 'rank', 'asc').map((r) => r.name)).toEqual(['Bala', 'Ali', 'John', 'Yusoff', 'Siti']);
    expect(sortLeaderRows(rows, 'amount', 'desc').map((r) => r.name)).toEqual(['Bala', 'Ali', 'John', 'Yusoff', 'Siti']);
    expect(sortLeaderRows(rows, 'amount', 'asc').map((r) => r.name)).toEqual(['Siti', 'Yusoff', 'John', 'Ali', 'Bala']);
    expect(sortLeaderRows(rows, 'reschedules', 'desc').map((r) => r.name)).toEqual(['John', 'Bala', 'Ali', 'Yusoff', 'Siti']);
    expect(sortLeaderRows(rows, 'name', 'asc').map((r) => r.name)).toEqual(['Ali', 'Bala', 'John', 'Siti', 'Yusoff']);
    expect(sortLeaderRows(rows, 'jobs', 'desc').map((r) => r.name)).toEqual(['Bala', 'Ali', 'John', 'Yusoff', 'Siti']);
    expect(rows.map((r) => r.name)).toEqual(['Bala', 'Ali', 'John', 'Yusoff', 'Siti']); // input untouched
  });

  it('reconciles the leaderboard with count_jobs and the daily series (no float drift)', () => {
    const total: CountJobsRow = { group_key: 'all', job_count: 16, total_amount: '2270.60' };
    const r = reconcile(rows, Number(total.job_count), 227_060);
    expect(r).toMatchObject({ ok: true, leaderboardJobs: 16, leaderboardSen: 227_060 });
    expect(reconcile(rows, 17, 227_060).ok).toBe(false);

    const week = presetRange('this_week', new Date('2026-12-10T06:00:00Z'));
    const daily: CountJobsRow[] = [
      { group_key: '2026-12-07', job_count: 5, total_amount: '790.00' },
      { group_key: '2026-12-08', job_count: 5, total_amount: '700.50' },
      { group_key: '2026-12-09', job_count: 6, total_amount: '780.10' },
    ];
    const series = fillSeries(dayBuckets(week.from, week.to, new Date('2026-12-10T06:00:00Z')), daily);
    expect(series.map((p) => p.jobs)).toEqual([5, 5, 6, 0, null, null, null]);
    expect(sumJobs(series)).toBe(r.totalJobs);
    expect(sumSen(series)).toBe(r.totalSen);
  });
});
