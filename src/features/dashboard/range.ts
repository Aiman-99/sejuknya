// Dashboard date ranges. All weeks are Monday–Sunday in MYT, all ranges are
// half-open [from, to) UTC instants, built on src/lib/dates.ts so they match
// resolve_date_range() in SQL and the AI's "this week" / "last week".
import { describeRange, mytMidnight, mytParts, startOfMytWeek } from '../../lib/dates';

export const DAY_MS = 24 * 60 * 60 * 1000;
const WEEK_MS = 7 * DAY_MS;

export const RANGE_PRESETS = ['this_week', 'last_week', 'this_month', 'last_4_weeks'] as const;
export type RangePreset = (typeof RANGE_PRESETS)[number];

export const PRESET_LABEL: Record<RangePreset, string> = {
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_4_weeks: 'Last 4 weeks',
};

export interface DashRange {
  /** A preset, or 'week' for an explicit week picked with the stepper. */
  kind: RangePreset | 'week';
  from: Date;
  to: Date;
  /** "7 Dec – 13 Dec 2026" */
  description: string;
}

export interface ComparisonPeriod {
  from: Date;
  to: Date;
  description: string;
  /** True when the selected range is still running and we compare like-for-like elapsed time. */
  partial: boolean;
  /** "vs same point last week", "vs last week", … */
  label: string;
}

const addMs = (d: Date, ms: number): Date => new Date(d.getTime() + ms);

/** "2026-12-07" for the MYT calendar date of an instant. */
export function mytDateKey(d: Date): string {
  const p = mytParts(d);
  return `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
}

/** MYT midnight of a "YYYY-MM-DD" key, or null if malformed. */
export function parseDateKey(s: string | null | undefined): Date | null {
  const m = s ? /^(\d{4})-(\d{2})-(\d{2})$/.exec(s) : null;
  if (!m) return null;
  const d = mytMidnight(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return mytDateKey(d) === s ? d : null; // rejects 2026-02-31
}

export const isPreset = (s: string | null | undefined): s is RangePreset =>
  (RANGE_PRESETS as readonly string[]).includes(s ?? '');

function weekRange(monday: Date, kind: DashRange['kind']): DashRange {
  const to = addMs(monday, WEEK_MS);
  return { kind, from: monday, to, description: describeRange(monday, to) };
}

export function presetRange(preset: RangePreset, now: Date = new Date()): DashRange {
  const thisMonday = startOfMytWeek(now);
  switch (preset) {
    case 'this_week':
      return weekRange(thisMonday, preset);
    case 'last_week':
      return weekRange(addMs(thisMonday, -WEEK_MS), preset);
    case 'this_month': {
      const p = mytParts(now);
      const from = mytMidnight(p.year, p.month, 1);
      const to = mytMidnight(p.year, p.month + 1, 1);
      return { kind: preset, from, to, description: describeRange(from, to) };
    }
    case 'last_4_weeks': {
      // The current week plus the three before it.
      const from = addMs(thisMonday, -3 * WEEK_MS);
      const to = addMs(thisMonday, WEEK_MS);
      return { kind: preset, from, to, description: describeRange(from, to) };
    }
  }
}

/**
 * Range from URL params. `week=YYYY-MM-DD` (any day; snapped to its Monday)
 * wins over `range=`; future weeks are clamped to this week; default this week.
 */
export function rangeFromParams(params: { range?: string | null; week?: string | null }, now: Date = new Date()): DashRange {
  const day = parseDateKey(params.week);
  if (day) {
    const thisMonday = startOfMytWeek(now);
    const monday = startOfMytWeek(day);
    if (monday.getTime() >= thisMonday.getTime()) return presetRange('this_week', now);
    if (monday.getTime() === thisMonday.getTime() - WEEK_MS) return presetRange('last_week', now);
    return weekRange(monday, 'week');
  }
  return presetRange(isPreset(params.range) ? params.range : 'this_week', now);
}

/**
 * The previous equal period: the week before (week ranges), the month before
 * (this month) or the 4 weeks before (last 4 weeks). If the selected range
 * contains `now`, both sides are cut to the same elapsed time, so a Thursday
 * is compared with last Thursday rather than with a whole week.
 */
export function previousPeriod(r: DashRange, now: Date = new Date()): ComparisonPeriod {
  let from: Date;
  let to: Date;
  let unit: string;
  if (r.kind === 'this_month') {
    const p = mytParts(r.from);
    from = mytMidnight(p.year, p.month - 1, 1);
    to = r.from;
    unit = 'last month';
  } else if (r.kind === 'last_4_weeks') {
    from = addMs(r.from, -4 * WEEK_MS);
    to = r.from;
    unit = 'previous 4 weeks';
  } else {
    from = addMs(r.from, -WEEK_MS);
    to = r.from;
    unit = 'week before';
    if (r.kind === 'this_week') unit = 'last week';
  }
  const running = now.getTime() > r.from.getTime() && now.getTime() < r.to.getTime();
  if (running) {
    const elapsed = now.getTime() - r.from.getTime();
    to = new Date(Math.min(from.getTime() + elapsed, to.getTime()));
  }
  // describeRange treats `to` as exclusive midnight; for a cut period show the day it stops in.
  const shownTo = running ? new Date(startOfDayAfter(to)) : to;
  return {
    from,
    to,
    partial: running,
    description: describeRange(from, shownTo),
    label: running ? `vs same point ${unit}` : `vs ${unit}`,
  };
}

function startOfDayAfter(d: Date): number {
  const p = mytParts(new Date(d.getTime() - 1));
  return mytMidnight(p.year, p.month, p.day + 1).getTime();
}

/**
 * Monday of the week the stepper and the trend start from: the range's own
 * week, or its last week that has started (this month ends in the future).
 */
export function anchorMonday(r: DashRange, now: Date = new Date()): Date {
  if (r.kind === 'this_week' || r.kind === 'last_week' || r.kind === 'week') return r.from;
  const last = startOfMytWeek(new Date(r.to.getTime() - 1));
  const thisMonday = startOfMytWeek(now);
  return last.getTime() > thisMonday.getTime() ? thisMonday : last;
}

/**
 * URL params for the week before/after the range (week stepper), or null when
 * that week is in the future. Normalises to the presets where they apply.
 */
export function stepWeekParams(r: DashRange, dir: -1 | 1, now: Date = new Date()): { range: string | null; week: string | null } | null {
  const thisMonday = startOfMytWeek(now).getTime();
  const target = anchorMonday(r, now).getTime() + dir * WEEK_MS;
  if (target > thisMonday) return null;
  if (target === thisMonday) return { range: null, week: null };
  if (target === thisMonday - WEEK_MS) return { range: 'last_week', week: null };
  return { range: null, week: mytDateKey(new Date(target)) };
}

export interface DayBucket {
  key: string; // YYYY-MM-DD (MYT)
  label: string; // "Mon 7"
  start: Date;
  future: boolean;
}

const WEEKDAY = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** One bucket per MYT calendar day in [from, to). MYT has no DST, so days are 24 h. */
export function dayBuckets(from: Date, to: Date, now: Date = new Date()): DayBucket[] {
  const out: DayBucket[] = [];
  for (let t = from.getTime(); t < to.getTime() && out.length < 62; t += DAY_MS) {
    const d = new Date(t);
    const p = mytParts(d);
    out.push({ key: mytDateKey(d), label: `${WEEKDAY[p.weekday]} ${p.day}`, start: d, future: t > now.getTime() });
  }
  return out;
}

/** Six whole weeks ending with the range's last week (for the weekly trend). */
export function trendWindow(r: DashRange, now: Date = new Date(), weeks = 6): { from: Date; to: Date; buckets: { key: string; label: string }[] } {
  const lastMonday = anchorMonday(r, now);
  const from = addMs(lastMonday, -(weeks - 1) * WEEK_MS);
  const to = addMs(lastMonday, WEEK_MS);
  const buckets = Array.from({ length: weeks }, (_, i) => {
    const d = addMs(from, i * WEEK_MS);
    const p = mytParts(d);
    return { key: mytDateKey(d), label: `${p.day} ${MONTHS[p.month]}` };
  });
  return { from, to, buckets };
}
