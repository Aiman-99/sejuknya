// Money helpers. DB stores numeric(10,2) ringgit; app code uses integer sen.
// No floating-point arithmetic on amounts: parse decimal strings by hand.
import type { DbMoney } from '../types/domain';

export type Sen = number; // integer, 1 RM = 100 sen

const MONEY_RE = /^(-)?(\d+)(?:\.(\d{0,2}))?$/;

/** DB numeric (number or string, e.g. "150.5") -> integer sen. null/'' -> 0. */
export function toSen(value: DbMoney | null | undefined): Sen {
  if (value === null || value === undefined || value === '') return 0;
  const s = typeof value === 'number' ? value.toFixed(2) : value.trim();
  const m = MONEY_RE.exec(s);
  if (!m) throw new Error(`Invalid money value: ${String(value)}`);
  const [, neg, whole, frac = ''] = m;
  const sen = Number(whole) * 100 + Number(frac.padEnd(2, '0'));
  return neg ? -sen : sen;
}

/** Integer sen -> decimal string for RPC args, e.g. 15050 -> "150.50". */
export function fromSen(sen: Sen): string {
  assertSen(sen);
  const abs = Math.abs(sen);
  return `${sen < 0 ? '-' : ''}${Math.floor(abs / 100)}.${String(abs % 100).padStart(2, '0')}`;
}

/** "RM 1,234.50" (negative: "-RM 12.00"). */
export function formatRM(sen: Sen, opts: { symbol?: boolean } = {}): string {
  assertSen(sen);
  const abs = Math.abs(sen);
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  const body = `${whole}.${String(abs % 100).padStart(2, '0')}`;
  const symbol = opts.symbol === false ? '' : 'RM ';
  return `${sen < 0 ? '-' : ''}${symbol}${body}`;
}

/** Convenience: format a DB value directly. */
export const formatDbMoney = (value: DbMoney | null | undefined): string => formatRM(toSen(value));

/**
 * Parse user input ("150", "150.5", "RM 1,200.00") -> sen, or null if invalid.
 * Negative amounts are rejected (prices and charges are never negative).
 */
export function parseRMInput(input: string): Sen | null {
  const cleaned = input.trim().replace(/^RM\s*/i, '').replace(/,/g, '');
  if (cleaned === '') return null;
  const m = MONEY_RE.exec(cleaned);
  if (!m || m[1]) return null;
  const sen = toSen(cleaned);
  return sen <= 99_999_999 ? sen : null; // numeric(10,2) max
}

export const addSen = (...values: Sen[]): Sen => values.reduce((a, b) => a + b, 0);

/** Mirrors service_reports.final_amount (quoted + extra). Display-only; DB is authoritative. */
export const finalAmountSen = (quoted: Sen, extra: Sen): Sen => addSen(quoted, extra);

function assertSen(sen: Sen): void {
  if (!Number.isSafeInteger(sen)) throw new Error(`Sen must be an integer, got ${sen}`);
}
