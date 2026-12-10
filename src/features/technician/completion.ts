// Completion form state: draft persistence, live final amount, validation and
// the complete_job argument builder. Pure apart from localStorage access.
import { finalAmountSen, fromSen, parseRMInput, type Sen } from '../../lib/money';
import {
  PAYMENT_METHODS,
  type CompleteJobArgs,
  type PaymentMethod,
  type Uuid,
} from '../../types/domain';
import type { DoneUpload } from './uploads';

export interface CompletionDraft {
  v: 1;
  orderId: Uuid;
  workDone: string;
  extraCharges: string; // raw input, RM
  remarks: string;
  paymentEnabled: boolean;
  paymentAmount: string; // raw input, RM
  paymentAmountTouched: boolean; // false = follow the final amount
  paymentMethod: PaymentMethod | '';
  uploads: DoneUpload[];
  receipt: DoneUpload | null;
  savedAt: string;
}

export const emptyDraft = (orderId: Uuid): CompletionDraft => ({
  v: 1,
  orderId,
  workDone: '',
  extraCharges: '',
  remarks: '',
  paymentEnabled: false,
  paymentAmount: '',
  paymentAmountTouched: false,
  paymentMethod: '',
  uploads: [],
  receipt: null,
  savedAt: new Date(0).toISOString(),
});

export const draftKey = (orderId: Uuid): string => `sejuk.techDraft.${orderId}`;

const isStr = (v: unknown): v is string => typeof v === 'string';

function parseUpload(v: unknown): DoneUpload | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (!isStr(o.id) || !isStr(o.name) || !isStr(o.mime) || !isStr(o.path) || typeof o.size !== 'number') return null;
  if (o.kind !== 'photo' && o.kind !== 'video' && o.kind !== 'pdf' && o.kind !== 'receipt') return null;
  return { id: o.id, name: o.name, mime: o.mime, path: o.path, size: o.size, kind: o.kind };
}

/** Load a draft; anything malformed is ignored rather than crashing the form. */
export function loadDraft(orderId: Uuid): CompletionDraft | null {
  let raw: string | null;
  try {
    raw = localStorage.getItem(draftKey(orderId));
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    if (o.v !== 1 || o.orderId !== orderId) return null;
    const base = emptyDraft(orderId);
    const method = PAYMENT_METHODS.includes(o.paymentMethod as PaymentMethod) ? (o.paymentMethod as PaymentMethod) : '';
    return {
      ...base,
      workDone: isStr(o.workDone) ? o.workDone : '',
      extraCharges: isStr(o.extraCharges) ? o.extraCharges : '',
      remarks: isStr(o.remarks) ? o.remarks : '',
      paymentEnabled: o.paymentEnabled === true,
      paymentAmount: isStr(o.paymentAmount) ? o.paymentAmount : '',
      paymentAmountTouched: o.paymentAmountTouched === true,
      paymentMethod: method,
      uploads: Array.isArray(o.uploads) ? o.uploads.map(parseUpload).filter((u): u is DoneUpload => u !== null) : [],
      receipt: parseUpload(o.receipt),
      savedAt: isStr(o.savedAt) ? o.savedAt : base.savedAt,
    };
  } catch {
    return null;
  }
}

export function saveDraft(d: CompletionDraft): void {
  try {
    localStorage.setItem(draftKey(d.orderId), JSON.stringify({ ...d, savedAt: new Date().toISOString() }));
  } catch {
    /* storage full / private mode: the form still works, just without a draft */
  }
}

export function clearDraft(orderId: Uuid): void {
  try {
    localStorage.removeItem(draftKey(orderId));
  } catch {
    /* ignore */
  }
}

/** True when the draft holds anything worth restoring. */
export const draftHasContent = (d: CompletionDraft): boolean =>
  d.workDone.trim() !== '' || d.extraCharges.trim() !== '' || d.remarks.trim() !== '' ||
  d.paymentEnabled || d.uploads.length > 0 || d.receipt !== null;

/** Extra charges input -> sen. Empty = 0; invalid = null. */
export function parseExtra(input: string): Sen | null {
  return input.trim() === '' ? 0 : parseRMInput(input);
}

/** Live final amount for display (quoted + extra). Invalid extra -> quoted only. */
export function liveFinalSen(quotedSen: Sen, extraInput: string): Sen {
  return finalAmountSen(quotedSen, parseExtra(extraInput) ?? 0);
}

export type CompletionErrors = Partial<Record<'workDone' | 'extraCharges' | 'paymentAmount' | 'paymentMethod' | 'uploads', string>>;

export function validateCompletion(d: CompletionDraft, opts: { uploadsBusy: boolean; uploadsFailed: boolean; finalSen: Sen }): CompletionErrors {
  const e: CompletionErrors = {};
  if (d.workDone.trim() === '') e.workDone = 'Describe the work done.';
  if (parseExtra(d.extraCharges) === null) e.extraCharges = 'Enter an amount like 50 or 50.00 (RM).';
  if (d.paymentEnabled) {
    const amt = parseRMInput(effectivePaymentAmount(d, opts.finalSen));
    if (amt === null || amt <= 0) e.paymentAmount = 'Enter the amount received (more than RM 0).';
    if (d.paymentMethod === '') e.paymentMethod = 'Choose how the customer paid.';
  }
  if (opts.uploadsBusy) e.uploads = 'Wait for uploads to finish.';
  else if (opts.uploadsFailed) e.uploads = 'Some uploads failed: tap Retry or remove them.';
  return e;
}

/** Payment amount shown in the input: follows the final amount until edited. */
export const effectivePaymentAmount = (d: CompletionDraft, finalSen: Sen): string =>
  d.paymentAmountTouched ? d.paymentAmount : fromSen(finalSen);

export function buildCompleteArgs(d: CompletionDraft, actorName: string, finalSen: Sen): CompleteJobArgs {
  const extra = parseExtra(d.extraCharges) ?? 0;
  const args: CompleteJobArgs = {
    p_order_id: d.orderId,
    p_actor_name: actorName,
    p_work_done: d.workDone.trim(),
    p_extra_charges: fromSen(extra),
    p_remarks: d.remarks.trim() === '' ? null : d.remarks.trim(),
    p_attachments: d.uploads.map((u) => ({
      storage_path: u.path,
      kind: u.kind === 'receipt' ? 'photo' : u.kind,
      mime: u.mime,
      size_bytes: u.size,
    })),
    p_payment: null,
  };
  if (d.paymentEnabled && d.paymentMethod !== '') {
    const amt = parseRMInput(effectivePaymentAmount(d, finalSen)) ?? finalSen;
    args.p_payment = {
      method: d.paymentMethod,
      amount: fromSen(amt),
      ...(d.receipt ? { receipt_storage_path: d.receipt.path, receipt_mime: d.receipt.mime } : {}),
    };
  }
  return args;
}
