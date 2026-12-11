// Map an extraction result onto the Create Order form. Pure, unit-tested.
// Empty fields are filled straight away; fields the admin already typed are
// only overwritten after they confirm.
import type { OrderFormField, OrderFormValues } from '../admin/orderForm';
import type { Confidence, ExtractResponse } from './extractContract';

/** When the sheet has a date but no time. Flagged "please verify". */
export const DEFAULT_TIME = '09:00';

export type AiMarks = Partial<Record<OrderFormField, Confidence>>;

export interface PrefillConflict {
  field: OrderFormField;
  current: string;
  proposed: string;
}

export interface PrefillPlan {
  /** Values for fields that are empty now (safe to apply). */
  apply: Partial<OrderFormValues>;
  /** Fields the admin already filled with something different. */
  conflicts: PrefillConflict[];
  /** All proposed values (apply + conflicts). */
  proposed: Partial<OrderFormValues>;
  confidence: AiMarks;
  notes: string[];
}

export const PREFILL_LABEL: Partial<Record<OrderFormField, string>> = {
  customerName: 'Customer name',
  customerPhone: 'Phone',
  address: 'Service address',
  serviceType: 'Service type',
  problemDescription: 'Problem description',
  quotedPrice: 'Quoted price',
  scheduledAt: 'Scheduled date & time',
};

export function planPrefill(values: OrderFormValues, res: Pick<ExtractResponse, 'fields' | 'confidence' | 'notes'>): PrefillPlan {
  const f = res.fields;
  const c = res.confidence;
  const proposed: Partial<OrderFormValues> = {};
  const confidence: AiMarks = {};
  const notes = [...res.notes];
  const put = (field: OrderFormField, value: string | null, conf: Confidence | undefined) => {
    if (value === null || value === '') return;
    (proposed as Record<string, string>)[field] = value;
    confidence[field] = conf ?? 'low';
  };

  put('customerName', f.customer_name, c.customer_name);
  put('customerPhone', f.customer_phone, c.customer_phone);
  put('address', f.address, c.address);
  put('serviceType', f.service_type, c.service_type);
  put('problemDescription', f.service_details, c.service_details);
  put('quotedPrice', f.amount, c.amount);
  if (f.date) {
    const timeKnown = f.time !== null;
    const both: Confidence = c.date === 'high' && (!timeKnown || c.time === 'high') ? 'high' : 'low';
    put('scheduledAt', `${f.date}T${f.time ?? DEFAULT_TIME}`, timeKnown ? both : 'low');
    if (!timeKnown) notes.push(`No time on the sheet, so ${DEFAULT_TIME} was used. Please set the right time.`);
  }

  const apply: Partial<OrderFormValues> = {};
  const conflicts: PrefillConflict[] = [];
  for (const [field, value] of Object.entries(proposed) as [OrderFormField, string][]) {
    const current = String(values[field] ?? '').trim();
    if (current === '') (apply as Record<string, string>)[field] = value;
    else if (current !== value.trim()) conflicts.push({ field, current, proposed: value });
    else delete confidence[field]; // already the same: nothing for the admin to check
  }
  return { apply, conflicts, proposed, confidence, notes };
}

/** Extra input classes for an AI-filled field (amber = please verify). */
export const aiInputClass = (c: Confidence | undefined): string =>
  c === 'low' ? 'border-amber-400 bg-amber-50 ring-1 ring-amber-300' : c === 'high' ? 'border-brand-300 bg-brand-50/40' : '';
