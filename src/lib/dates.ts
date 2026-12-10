// Date helpers for Asia/Kuala_Lumpur (MYT, fixed UTC+8, no DST).
// Mirrors public.resolve_date_range() in 0004_read_models.sql.
// Ranges are half-open [from, to). Weeks run Monday–Sunday.
import type { RangeLabel } from '../types/domain';

export const MYT_TZ = 'Asia/Kuala_Lumpur';
const MYT_OFFSET_MS = 8 * 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface DateRange {
  label: RangeLabel | 'custom';
  from: Date; // inclusive (UTC instant)
  to: Date; // exclusive (UTC instant)
  /** Human text for echoing back, e.g. "30 Nov – 6 Dec 2026". */
  description: string;
}

export const RANGE_LABELS: readonly RangeLabel[] = [
  'today', 'yesterday', 'this_week', 'last_week', 'this_month', 'last_month', 'last_7_days', 'last_30_days',
];

/** Calendar parts of an instant as seen in MYT. */
export function mytParts(d: Date): { year: number; month: number; day: number; weekday: number } {
  const s = new Date(d.getTime() + MYT_OFFSET_MS);
  // weekday: 0 = Monday … 6 = Sunday
  return { year: s.getUTCFullYear(), month: s.getUTCMonth(), day: s.getUTCDate(), weekday: (s.getUTCDay() + 6) % 7 };
}

/** UTC instant of 00:00 MYT on the given MYT calendar date (month is 0-based; overflow ok). */
export function mytMidnight(year: number, month: number, day: number): Date {
  return new Date(Date.UTC(year, month, day) - MYT_OFFSET_MS);
}

export function startOfMytDay(d: Date): Date {
  const p = mytParts(d);
  return mytMidnight(p.year, p.month, p.day);
}

export function startOfMytWeek(d: Date): Date {
  const p = mytParts(d);
  return mytMidnight(p.year, p.month, p.day - p.weekday);
}

const addDays = (d: Date, n: number): Date => new Date(d.getTime() + n * DAY_MS);

export function resolveRange(label: RangeLabel, now: Date = new Date()): DateRange {
  const p = mytParts(now);
  const today = mytMidnight(p.year, p.month, p.day);
  let from: Date;
  let to: Date;
  switch (label) {
    case 'today': from = today; to = addDays(today, 1); break;
    case 'yesterday': from = addDays(today, -1); to = today; break;
    case 'this_week': from = startOfMytWeek(now); to = addDays(from, 7); break;
    case 'last_week': from = addDays(startOfMytWeek(now), -7); to = addDays(from, 7); break;
    case 'this_month': from = mytMidnight(p.year, p.month, 1); to = mytMidnight(p.year, p.month + 1, 1); break;
    case 'last_month': from = mytMidnight(p.year, p.month - 1, 1); to = mytMidnight(p.year, p.month, 1); break;
    case 'last_7_days': from = addDays(today, -6); to = addDays(today, 1); break;
    case 'last_30_days': from = addDays(today, -29); to = addDays(today, 1); break;
    default: {
      const never: never = label;
      throw new Error(`Unknown range label: ${String(never)}`);
    }
  }
  return { label, from, to, description: describeRange(from, to) };
}

/** Custom range from MYT calendar dates "YYYY-MM-DD" (both inclusive). */
export function customRange(fromDate: string, toDateInclusive: string): DateRange {
  const parse = (s: string): Date => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
    if (!m) throw new Error(`Expected YYYY-MM-DD, got ${s}`);
    return mytMidnight(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  };
  const from = parse(fromDate);
  const to = addDays(parse(toDateInclusive), 1);
  if (to <= from) throw new Error('Range end must be on or after start');
  return { label: 'custom', from, to, description: describeRange(from, to) };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** "10 Dec 2026", "30 Nov – 6 Dec 2026", "28 Dec 2026 – 3 Jan 2027" (to is exclusive). */
export function describeRange(from: Date, to: Date): string {
  const a = mytParts(from);
  const b = mytParts(new Date(to.getTime() - DAY_MS));
  const fmt = (x: { day: number; month: number }) => `${x.day} ${MONTHS[x.month]}`;
  if (a.year === b.year && a.month === b.month && a.day === b.day) return `${fmt(a)} ${a.year}`;
  if (a.year === b.year) return `${fmt(a)} – ${fmt(b)} ${b.year}`;
  return `${fmt(a)} ${a.year} – ${fmt(b)} ${b.year}`;
}

/** RPC-ready params: { p_from, p_to } as ISO strings. */
export const rangeParams = (r: DateRange): { p_from: string; p_to: string } => ({
  p_from: r.from.toISOString(),
  p_to: r.to.toISOString(),
});

/** "10 Dec 2026, 3:45 PM" in MYT (matches fmt_myt() in SQL). */
export function formatMyt(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const d = typeof value === 'string' ? new Date(value) : value;
  const s = new Date(d.getTime() + MYT_OFFSET_MS);
  const h = s.getUTCHours();
  const mm = String(s.getUTCMinutes()).padStart(2, '0');
  return `${s.getUTCDate()} ${MONTHS[s.getUTCMonth()]} ${s.getUTCFullYear()}, ${h % 12 || 12}:${mm} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "10 Dec 2026" in MYT. */
export function formatMytDate(value: string | Date | null | undefined): string {
  if (!value) return '—';
  const p = mytParts(typeof value === 'string' ? new Date(value) : value);
  return `${p.day} ${MONTHS[p.month]} ${p.year}`;
}

/** Value for <input type="datetime-local"> in MYT, and back to an ISO instant. */
export function toMytInputValue(value: string | Date): string {
  const d = typeof value === 'string' ? new Date(value) : value;
  return new Date(d.getTime() + MYT_OFFSET_MS).toISOString().slice(0, 16);
}
export function fromMytInputValue(local: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(local);
  if (!m) throw new Error(`Expected YYYY-MM-DDTHH:mm, got ${local}`);
  return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - MYT_OFFSET_MS).toISOString();
}
