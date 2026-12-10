import { describe, expect, it } from 'vitest';
import { EMPTY_ORDER_FORM, toCreateOrderArgs, validateOrderForm, type OrderFormValues } from './orderForm';

const valid: OrderFormValues = {
  customerName: '  Siti Aminah ',
  customerPhone: '012-345 6789',
  address: '12 Jalan Mawar, Shah Alam',
  problemDescription: 'Aircon leaking water',
  serviceType: 'repair',
  quotedPrice: 'RM 1,200.5',
  branchId: 'b1',
  technicianId: 't-ali',
  scheduledAt: '2026-12-11T14:30',
  adminNotes: '  Call before arriving ',
};

describe('validateOrderForm', () => {
  it('reports every required field on an empty form', () => {
    const r = validateOrderForm(EMPTY_ORDER_FORM);
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(Object.keys(r.errors).sort()).toEqual(
      ['address', 'branchId', 'customerName', 'customerPhone', 'problemDescription', 'quotedPrice', 'serviceType'].sort(),
    );
  });

  it.each(['12345', '03-2161 1234', '+44 20 7946 0958'])('rejects non-MY-mobile phone %s', (phone) => {
    const r = validateOrderForm({ ...valid, customerPhone: phone });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.customerPhone).toMatch(/Malaysian mobile/);
  });

  it.each(['abc', '150.555', '-10', '1e3'])('rejects price %s', (price) => {
    const r = validateOrderForm({ ...valid, quotedPrice: price });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.quotedPrice).toBeDefined();
  });

  it('accepts a valid form', () => {
    expect(validateOrderForm(valid).ok).toBe(true);
  });
});

describe('toCreateOrderArgs', () => {
  it('converts RM to an exact decimal string, normalises phone and converts MYT time to UTC', () => {
    const r = validateOrderForm(valid);
    if (!r.ok) throw new Error('expected valid');
    expect(toCreateOrderArgs(r.data)).toEqual({
      p_customer_name: 'Siti Aminah',
      p_customer_phone: '60123456789',
      p_address: '12 Jalan Mawar, Shah Alam',
      p_service_type: 'repair',
      p_quoted_price: '1200.50',
      p_branch_id: 'b1',
      p_problem_description: 'Aircon leaking water',
      p_admin_notes: 'Call before arriving',
      p_scheduled_at: '2026-12-11T06:30:00.000Z',
      p_technician_id: 't-ali',
    });
  });

  it('avoids float drift (0.1 + 0.2 style) and maps empty optionals to null', () => {
    const r = validateOrderForm({ ...valid, quotedPrice: '0.30', technicianId: '', scheduledAt: '', adminNotes: '   ' });
    if (!r.ok) throw new Error('expected valid');
    const args = toCreateOrderArgs(r.data);
    expect(args.p_quoted_price).toBe('0.30');
    expect(args.p_technician_id).toBeNull();
    expect(args.p_scheduled_at).toBeNull();
    expect(args.p_admin_notes).toBeNull();
  });
});
