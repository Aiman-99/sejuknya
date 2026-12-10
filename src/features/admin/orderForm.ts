// Create-order form: values, zod validation and mapping to create_order args.
// The DB re-validates everything; this gives fast, friendly feedback.
import { z } from 'zod';
import { fromMytInputValue } from '../../lib/dates';
import { fromSen, parseRMInput, type Sen } from '../../lib/money';
import { isMyMobile, normalizeMyPhone } from '../../lib/phone';
import { SERVICE_TYPES, type CreateOrderArgs, type ServiceType } from '../../types/domain';

export interface OrderFormValues {
  customerName: string;
  customerPhone: string;
  address: string;
  problemDescription: string;
  serviceType: ServiceType | '';
  quotedPrice: string; // RM as typed, e.g. "150" or "1,200.50"
  branchId: string;
  technicianId: string; // '' = assign later
  scheduledAt: string; // <input type="datetime-local"> value in MYT, or ''
  adminNotes: string;
}

export type OrderFormField = keyof OrderFormValues;
export type OrderFormErrors = Partial<Record<OrderFormField, string>>;

export const EMPTY_ORDER_FORM: OrderFormValues = {
  customerName: '',
  customerPhone: '',
  address: '',
  problemDescription: '',
  serviceType: '',
  quotedPrice: '',
  branchId: '',
  technicianId: '',
  scheduledAt: '',
  adminNotes: '',
};

const DATETIME_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

export const orderFormSchema = z.object({
  customerName: z.string().trim().min(2, 'Enter the customer name').max(120, 'Keep it under 120 characters'),
  customerPhone: z
    .string()
    .trim()
    .min(1, 'Enter a phone number')
    .refine(isMyMobile, 'Enter a Malaysian mobile number, e.g. 012-345 6789'),
  address: z.string().trim().min(5, 'Enter the service address').max(500, 'Keep it under 500 characters'),
  problemDescription: z
    .string()
    .trim()
    .min(3, 'Describe the problem or job')
    .max(2000, 'Keep it under 2000 characters'),
  serviceType: z.enum(SERVICE_TYPES, { error: 'Choose a service type' }),
  quotedPrice: z
    .string()
    .trim()
    .min(1, 'Enter the quoted price')
    .refine((v) => parseRMInput(v) !== null, 'Enter an amount in RM, e.g. 150 or 150.50 (max 2 decimals)'),
  branchId: z.string().min(1, 'Choose a branch'),
  technicianId: z.string(),
  scheduledAt: z
    .string()
    .refine((v) => v === '' || DATETIME_LOCAL.test(v), 'Enter a valid date and time'),
  adminNotes: z.string().max(1000, 'Keep notes under 1000 characters'),
});

export type ValidOrderForm = z.infer<typeof orderFormSchema>;

export function validateOrderForm(
  values: OrderFormValues,
): { ok: true; data: ValidOrderForm } | { ok: false; errors: OrderFormErrors } {
  const r = orderFormSchema.safeParse(values);
  if (r.success) return { ok: true, data: r.data };
  const errors: OrderFormErrors = {};
  for (const issue of r.error.issues) {
    const key = issue.path[0] as OrderFormField | undefined;
    if (key && !errors[key]) errors[key] = issue.message;
  }
  return { ok: false, errors };
}

/** Quoted price as integer sen (validated input only). */
export const quotedSen = (v: ValidOrderForm): Sen => parseRMInput(v.quotedPrice) ?? 0;

export function toCreateOrderArgs(v: ValidOrderForm): Omit<CreateOrderArgs, 'p_actor_role' | 'p_actor_name'> {
  return {
    p_customer_name: v.customerName,
    p_customer_phone: normalizeMyPhone(v.customerPhone) ?? v.customerPhone,
    p_address: v.address,
    p_service_type: v.serviceType,
    p_quoted_price: fromSen(quotedSen(v)),
    p_branch_id: v.branchId,
    p_problem_description: v.problemDescription,
    p_admin_notes: v.adminNotes.trim() === '' ? null : v.adminNotes.trim(),
    p_scheduled_at: v.scheduledAt ? fromMytInputValue(v.scheduledAt) : null,
    p_technician_id: v.technicianId === '' ? null : v.technicianId,
  };
}
