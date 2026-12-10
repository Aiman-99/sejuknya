// Server-side date resolution for AI tools. The model only ever names a range
// label (or explicit MYT calendar dates); the instants come from here, so the
// model never does date arithmetic.
import { customRange, describeRange, mytParts, RANGE_LABELS, resolveRange, type DateRange } from '../../../lib/dates.js';
import type { RangeLabel } from '../../../types/domain.js';

export const AI_RANGE_LABELS = [...RANGE_LABELS, 'all_time', 'custom'] as const;
export type AiRangeLabel = (typeof AI_RANGE_LABELS)[number];

/** Longest custom range the tools accept. */
export const MAX_CUSTOM_DAYS = 366;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface ResolvedAiRange {
  label: AiRangeLabel;
  /** null = unbounded (all_time). */
  from: Date | null;
  to: Date | null;
  description: string;
}

export const HUMAN_LABEL: Record<AiRangeLabel, string> = {
  today: 'Today',
  yesterday: 'Yesterday',
  this_week: 'This week',
  last_week: 'Last week',
  this_month: 'This month',
  last_month: 'Last month',
  last_7_days: 'Last 7 days',
  last_30_days: 'Last 30 days',
  all_time: 'All time',
  custom: 'Period',
};

export class RangeError400 extends Error {}

/** Resolve a tool's range arguments. Throws RangeError400 with a model-readable message. */
export function resolveAiRange(
  input: { range?: AiRangeLabel; from_date?: string; to_date?: string },
  now: Date,
  opts: { allTimeFallback?: boolean } = {},
): ResolvedAiRange {
  const label = input.range ?? (input.from_date ? 'custom' : opts.allTimeFallback ? 'all_time' : undefined);
  if (!label) throw new RangeError400('range is required (e.g. "this_week") or give from_date/to_date');
  if (label === 'all_time') {
    if (!opts.allTimeFallback) {
      // Tools that need bounds get a wide but finite window.
      const p = mytParts(now);
      const r = customRange('2020-01-01', `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`);
      return { label, from: r.from, to: r.to, description: `all time (to ${describeRange(new Date(r.to.getTime() - DAY_MS), r.to)})` };
    }
    return { label, from: null, to: null, description: 'all time' };
  }
  if (label === 'custom') {
    const from = input.from_date;
    const to = input.to_date ?? input.from_date;
    if (!from || !to) throw new RangeError400('custom range needs from_date (YYYY-MM-DD) and optionally to_date');
    let r: DateRange;
    try {
      r = customRange(from, to);
    } catch (e) {
      throw new RangeError400(e instanceof Error ? e.message : 'invalid custom range');
    }
    if ((r.to.getTime() - r.from.getTime()) / DAY_MS > MAX_CUSTOM_DAYS) {
      throw new RangeError400(`custom range is longer than ${MAX_CUSTOM_DAYS} days`);
    }
    return { label, from: r.from, to: r.to, description: r.description };
  }
  const r = resolveRange(label as RangeLabel, now);
  return { label, from: r.from, to: r.to, description: r.description };
}

export const HUMAN_LABEL_MS: Record<AiRangeLabel, string> = {
  today: 'Hari ini',
  yesterday: 'Semalam',
  this_week: 'Minggu ini',
  last_week: 'Minggu lepas',
  this_month: 'Bulan ini',
  last_month: 'Bulan lepas',
  last_7_days: '7 hari lepas',
  last_30_days: '30 hari lepas',
  all_time: 'Semua masa',
  custom: 'Tempoh',
};

export type AnswerLang = 'en' | 'ms';

/** "Last week = 30 Nov – 6 Dec 2026" (or "Minggu lepas = …" for Malay questions). */
export const rangeHeadline = (r: ResolvedAiRange, lang: AnswerLang = 'en'): string => {
  const labels = lang === 'ms' ? HUMAN_LABEL_MS : HUMAN_LABEL;
  return r.label === 'all_time' ? `${labels.all_time}` : `${labels[r.label]} = ${r.description}`;
};

const MALAY_MARKERS = new Set([
  'berapa', 'siapa', 'apa', 'mana', 'bila', 'kenapa', 'bagaimana', 'minggu', 'bulan', 'hari', 'ini', 'lepas', 'lalu',
  'semalam', 'juruteknik', 'siap', 'disiapkan', 'siapkan', 'kerja', 'yang', 'paling', 'banyak', 'jumlah', 'untuk',
  'dalam', 'tak', 'tidak', 'ada', 'sudah', 'dah', 'belum', 'pesanan', 'tempahan', 'boleh', 'saya', 'tunjuk', 'senarai',
]);

/** Crude heuristic: ≥ 2 Malay function words and more Malay than English markers. */
export function detectLang(text: string): AnswerLang {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  const ms = words.filter((w) => MALAY_MARKERS.has(w)).length;
  const en = words.filter((w) => ['what', 'which', 'how', 'who', 'many', 'the', 'did', 'were', 'was', 'week', 'month', 'today', 'jobs'].includes(w)).length;
  return ms >= 2 && ms > en ? 'ms' : 'en';
}

/** Lines for the system prompt so the model can map words to labels and pick custom dates. */
export function dateContext(now: Date): string {
  const p = mytParts(now);
  const days = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  const iso = `${p.year}-${String(p.month + 1).padStart(2, '0')}-${String(p.day).padStart(2, '0')}`;
  const lines = RANGE_LABELS.map((l) => `- ${l}: ${resolveRange(l, now).description}`);
  return [`Today in Malaysia (MYT, UTC+8) is ${days[p.weekday]} ${iso}. Weeks run Monday–Sunday.`, 'Named ranges:', ...lines].join('\n');
}
