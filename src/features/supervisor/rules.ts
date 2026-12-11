// AI Workflow Supervisor, rule layer. Pure functions: no I/O, no React.
// Evaluates a completed job and returns alerts for the manager. Rules always
// run in the browser; the optional "Explain with AI" button only adds prose.
//
// The over-quote threshold (final > 1.5x quoted) is the same integer
// comparison as wa_tpl_manager_job_done (0005_notifications.sql) and
// managerFlags (src/lib/whatsapp.ts), so the WhatsApp text and these alerts agree.
import { formatRM, toSen, type Sen } from '../../lib/money';
import type { DbMoney, JobRow, OrderDetail, OrderStatus } from '../../types/domain';

export type AlertCode = 'over_quote' | 'no_photos' | 'too_fast' | 'extra_without_remarks';
export type AlertSeverity = 'high' | 'medium';

export interface SupervisorAlert {
  code: AlertCode;
  severity: AlertSeverity;
  title: string;
  detail: string;
}

export interface SupervisorInput {
  status: OrderStatus;
  quotedPrice: DbMoney | null;
  /** null until the technician submits the service report. */
  finalAmount: DbMoney | null;
  extraCharges: DbMoney | null;
  /** Photo + video attachments (receipts and PDFs excluded). null = unknown, rule skipped. */
  mediaCount: number | null;
  startedAt: string | null;
  completedAt: string | null;
  /** Report remarks. undefined = not loaded (list rows), rule skipped. */
  remarks?: string | null;
}

export const ALERT_TITLE: Readonly<Record<AlertCode, string>> = {
  over_quote: 'Over quote',
  no_photos: 'No photos',
  too_fast: 'Done too fast',
  extra_without_remarks: 'Extra charges not explained',
};

/** Minimum believable in_progress -> job_done time. */
export const MIN_JOB_MINUTES = 15;

const DONE_STATUSES: readonly OrderStatus[] = ['job_done', 'reviewed', 'closed'];

/** final > 1.5x quoted, integer sen maths (same as SQL: f > q * 1.5). */
export const isOverQuote = (quoted: Sen, final: Sen): boolean => final * 2 > quoted * 3;

/** "5.3" for 800 / 150, rounded to one decimal, integer maths. */
function ratioText(quoted: Sen, final: Sen): string {
  const tenths = Math.round((final * 10) / quoted);
  return `${Math.floor(tenths / 10)}.${tenths % 10}`;
}

function overQuote(i: SupervisorInput): SupervisorAlert | null {
  if (i.finalAmount === null || i.finalAmount === undefined) return null;
  const q = toSen(i.quotedPrice);
  const f = toSen(i.finalAmount);
  if (!isOverQuote(q, f)) return null;
  const detail =
    q <= 0
      ? `Final ${formatRM(f)} on a job with no quoted price`
      : `Final ${formatRM(f)} is ${ratioText(q, f)}× the quote of ${formatRM(q)} (+${formatRM(f - q)})`;
  return { code: 'over_quote', severity: q <= 0 || f > q * 2 ? 'high' : 'medium', title: ALERT_TITLE.over_quote, detail };
}

function noPhotos(i: SupervisorInput): SupervisorAlert | null {
  if (i.mediaCount === null || i.mediaCount > 0) return null;
  return {
    code: 'no_photos',
    severity: 'high',
    title: ALERT_TITLE.no_photos,
    detail: 'Job marked done with no photos or videos uploaded (receipts do not count)',
  };
}

function tooFast(i: SupervisorInput): SupervisorAlert | null {
  if (!i.startedAt || !i.completedAt) return null;
  const ms = Date.parse(i.completedAt) - Date.parse(i.startedAt);
  if (!Number.isFinite(ms) || ms < 0 || ms >= MIN_JOB_MINUTES * 60_000) return null;
  const mins = Math.floor(ms / 60_000);
  return {
    code: 'too_fast',
    severity: 'medium',
    title: ALERT_TITLE.too_fast,
    detail: `Marked done ${mins < 1 ? 'under 1 min' : `${mins} min`} after starting (expected at least ${MIN_JOB_MINUTES} min)`,
  };
}

function extraWithoutRemarks(i: SupervisorInput): SupervisorAlert | null {
  if (i.remarks === undefined) return null;
  const extra = toSen(i.extraCharges);
  if (extra <= 0 || (i.remarks ?? '').trim() !== '') return null;
  return {
    code: 'extra_without_remarks',
    severity: 'medium',
    title: ALERT_TITLE.extra_without_remarks,
    detail: `Extra charges of ${formatRM(extra)} with no remarks explaining them`,
  };
}

/** All alerts for a job, high severity first. Empty before the job is done. */
export function evaluateSupervisor(i: SupervisorInput): SupervisorAlert[] {
  if (!DONE_STATUSES.includes(i.status)) return [];
  const alerts = [overQuote(i), noPhotos(i), tooFast(i), extraWithoutRemarks(i)].filter(
    (a): a is SupervisorAlert => a !== null,
  );
  return alerts.sort((a, b) => (a.severity === b.severity ? 0 : a.severity === 'high' ? -1 : 1));
}

/**
 * From a v_jobs row (list screens). v_jobs has photo_count (kind = photo) and
 * attachment_count (everything except receipts). If there are non-photo
 * attachments but no photos we cannot tell video from PDF, so the photo rule is
 * skipped rather than guessed. Remarks are not in v_jobs: that rule is detail-only.
 */
export function alertsForJobRow(r: JobRow): SupervisorAlert[] {
  const mediaCount = r.photo_count > 0 ? r.photo_count : r.attachment_count === 0 ? 0 : null;
  return evaluateSupervisor({
    status: r.status,
    quotedPrice: r.quoted_price,
    finalAmount: r.final_amount,
    extraCharges: r.extra_charges,
    mediaCount,
    startedAt: r.started_at,
    completedAt: r.completed_at,
  });
}

/** From get_order (detail screen): exact media count and remarks. */
export function alertsForOrderDetail(d: OrderDetail): SupervisorAlert[] {
  const o = d.order;
  const sr = d.service_report;
  return evaluateSupervisor({
    status: o.status,
    quotedPrice: sr?.quoted_price ?? o.quoted_price,
    finalAmount: sr?.final_amount ?? o.final_amount,
    extraCharges: sr?.extra_charges ?? o.extra_charges,
    mediaCount: d.attachments.filter((a) => a.kind === 'photo' || a.kind === 'video').length,
    startedAt: o.started_at,
    completedAt: o.completed_at,
    remarks: sr ? sr.remarks : undefined,
  });
}

/** Text to pre-fill the manager's review note when flagging. */
export const alertsAsNote = (alerts: readonly SupervisorAlert[]): string =>
  alerts.map((a) => `${a.title}: ${a.detail}.`).join('\n');

/** Question for /api/ai/query (get_order tool). Kept under the 500-char limit. */
export const explainQuestion = (orderNo: string, alerts: readonly SupervisorAlert[]): string =>
  `Explain the issues with order ${orderNo}: ${alerts.map((a) => a.title).join(', ')}. ` +
  'Use the order details and say what the manager should check before approving.';

/** Map the bullet lines of the SQL manager message (0005) to alert titles. */
const SQL_FLAG_TITLE: ReadonlyArray<[RegExp, string]> = [
  [/more than 1\.5x the quoted price/i, ALERT_TITLE.over_quote],
  [/no photos/i, ALERT_TITLE.no_photos],
];

export function flagTitlesFromMessage(message: string): string[] {
  const m = /Flags:\s*\n((?:- .*(?:\n|$))+)/.exec(message);
  if (!m) return [];
  return m[1]
    .split('\n')
    .map((l) => l.replace(/^- /, '').trim())
    .filter(Boolean)
    .map((line) => SQL_FLAG_TITLE.find(([re]) => re.test(line))?.[1] ?? line);
}
