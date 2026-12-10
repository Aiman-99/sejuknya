import { describe, expect, it } from 'vitest';
import {
  dayBuckets,
  mytDateKey,
  parseDateKey,
  presetRange,
  previousPeriod,
  rangeFromParams,
  stepWeekParams,
  trendWindow,
} from './range';

// Thu 10 Dec 2026, 14:00 MYT = 06:00 UTC.
const NOW = new Date('2026-12-10T06:00:00Z');
const iso = (d: Date) => d.toISOString();

describe('week boundaries in MYT', () => {
  it('this week is Mon 7 Dec 00:00 MYT to Mon 14 Dec 00:00 MYT', () => {
    const r = presetRange('this_week', NOW);
    expect(iso(r.from)).toBe('2026-12-06T16:00:00.000Z');
    expect(iso(r.to)).toBe('2026-12-13T16:00:00.000Z');
    expect(r.description).toBe('7 Dec – 13 Dec 2026');
  });

  it('uses the MYT date, not UTC, near midnight', () => {
    // Sun 13 Dec 23:30 MYT is still this week; Mon 14 Dec 00:30 MYT (Sun 16:30 UTC) is next week.
    expect(presetRange('this_week', new Date('2026-12-13T15:30:00Z')).description).toBe('7 Dec – 13 Dec 2026');
    expect(presetRange('this_week', new Date('2026-12-13T16:30:00Z')).description).toBe('14 Dec – 20 Dec 2026');
  });

  it('last week, this month and last 4 weeks', () => {
    expect(presetRange('last_week', NOW).description).toBe('30 Nov – 6 Dec 2026');
    const m = presetRange('this_month', NOW);
    expect(iso(m.from)).toBe('2026-11-30T16:00:00.000Z');
    expect(iso(m.to)).toBe('2026-12-31T16:00:00.000Z');
    expect(presetRange('last_4_weeks', NOW).description).toBe('16 Nov – 13 Dec 2026');
  });

  it('reads the URL: week snaps to Monday, future clamps, junk falls back to this week', () => {
    const w = rangeFromParams({ week: '2026-11-18' }, NOW);
    expect(w.kind).toBe('week');
    expect(w.description).toBe('16 Nov – 22 Nov 2026');
    expect(rangeFromParams({ week: '2026-12-01' }, NOW).kind).toBe('last_week');
    expect(rangeFromParams({ week: '2027-01-05' }, NOW).kind).toBe('this_week');
    expect(rangeFromParams({ range: 'bogus' }, NOW).kind).toBe('this_week');
    expect(rangeFromParams({ range: 'this_month' }, NOW).kind).toBe('this_month');
    expect(parseDateKey('2026-02-31')).toBeNull();
  });

  it('crosses a year boundary', () => {
    const r = rangeFromParams({ week: '2026-12-31' }, new Date('2027-01-20T00:00:00Z'));
    expect(r.description).toBe('28 Dec 2026 – 3 Jan 2027');
    expect(mytDateKey(r.from)).toBe('2026-12-28');
  });
});

describe('previous period', () => {
  it('compares a running week with the same point last week', () => {
    const p = previousPeriod(presetRange('this_week', NOW), NOW);
    expect(p.partial).toBe(true);
    expect(iso(p.from)).toBe('2026-11-29T16:00:00.000Z');
    expect(iso(p.to)).toBe('2026-12-03T06:00:00.000Z'); // Thu 3 Dec 14:00 MYT
    expect(p.label).toBe('vs same point last week');
    expect(p.description).toBe('30 Nov – 3 Dec 2026');
  });

  it('compares a finished week with the whole week before', () => {
    const p = previousPeriod(presetRange('last_week', NOW), NOW);
    expect(p.partial).toBe(false);
    expect(p.description).toBe('23 Nov – 29 Nov 2026');
    expect(p.label).toBe('vs week before');
  });

  it('this month vs last month (cut to elapsed time), last 4 weeks vs the 4 before', () => {
    const m = previousPeriod(presetRange('this_month', NOW), NOW);
    expect(iso(m.from)).toBe('2026-10-31T16:00:00.000Z'); // 1 Nov MYT
    expect(m.to.getTime() - m.from.getTime()).toBe(NOW.getTime() - presetRange('this_month', NOW).from.getTime());
    const w = previousPeriod(rangeFromParams({ week: '2026-11-02' }, NOW), NOW);
    expect(w.description).toBe('26 Oct – 1 Nov 2026');
    const f = previousPeriod(presetRange('last_4_weeks', NOW), NOW);
    expect(mytDateKey(f.from)).toBe('2026-10-19');
  });
});

describe('week stepper', () => {
  it('steps back from this week to last week, then to explicit weeks', () => {
    const tw = presetRange('this_week', NOW);
    expect(stepWeekParams(tw, -1, NOW)).toEqual({ range: 'last_week', week: null });
    expect(stepWeekParams(tw, 1, NOW)).toBeNull();
    const lw = presetRange('last_week', NOW);
    expect(stepWeekParams(lw, -1, NOW)).toEqual({ range: null, week: '2026-11-23' });
    expect(stepWeekParams(lw, 1, NOW)).toEqual({ range: null, week: null });
  });

  it('steps from the last week of a month or 4-week range', () => {
    expect(stepWeekParams(presetRange('this_month', NOW), -1, NOW)).toEqual({ range: 'last_week', week: null });
    expect(stepWeekParams(presetRange('last_4_weeks', NOW), 1, NOW)).toBeNull();
  });
});

describe('buckets', () => {
  it('has seven MYT days for a week, marking future days', () => {
    const days = dayBuckets(presetRange('this_week', NOW).from, presetRange('this_week', NOW).to, NOW);
    expect(days.map((d) => d.label)).toEqual(['Mon 7', 'Tue 8', 'Wed 9', 'Thu 10', 'Fri 11', 'Sat 12', 'Sun 13']);
    expect(days.map((d) => d.future)).toEqual([false, false, false, false, true, true, true]);
  });

  it('trend window is six whole weeks ending with the selected week', () => {
    const t = trendWindow(presetRange('this_week', NOW), NOW);
    expect(trendWindow(presetRange('this_month', NOW), NOW).buckets.at(-1)?.key).toBe('2026-12-07');
    expect(t.buckets.map((b) => b.key)).toEqual(['2026-11-02', '2026-11-09', '2026-11-16', '2026-11-23', '2026-11-30', '2026-12-07']);
    expect(iso(t.to)).toBe('2026-12-13T16:00:00.000Z');
  });
});
