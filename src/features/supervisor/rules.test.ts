import { describe, expect, it } from 'vitest';
import { managerFlags } from '../../lib/whatsapp';
import type { Attachment, JobRow, OrderDetail } from '../../types/domain';
import {
  alertsAsNote,
  alertsForJobRow,
  alertsForOrderDetail,
  evaluateSupervisor,
  explainQuestion,
  flagTitlesFromMessage,
  isOverQuote,
  type SupervisorInput,
} from './rules';

const base: SupervisorInput = {
  status: 'job_done',
  quotedPrice: '150.00',
  finalAmount: '150.00',
  extraCharges: '0.00',
  mediaCount: 2,
  startedAt: '2026-12-01T02:00:00Z',
  completedAt: '2026-12-01T03:00:00Z',
  remarks: null,
};
const codes = (i: Partial<SupervisorInput>) => evaluateSupervisor({ ...base, ...i }).map((a) => a.code);

describe('evaluateSupervisor', () => {
  it('returns nothing for a clean job', () => {
    expect(evaluateSupervisor(base)).toEqual([]);
  });

  it('returns nothing before the job is done', () => {
    for (const status of ['new', 'assigned', 'in_progress'] as const) {
      expect(codes({ status, finalAmount: '800.00', mediaCount: 0 })).toEqual([]);
    }
  });

  it('applies to reviewed and closed jobs too', () => {
    expect(codes({ status: 'reviewed', mediaCount: 0 })).toEqual(['no_photos']);
    expect(codes({ status: 'closed', mediaCount: 0 })).toEqual(['no_photos']);
  });

  describe('over_quote', () => {
    it('flags RM 150 -> RM 800 as high with ratio and difference', () => {
      const [a] = evaluateSupervisor({ ...base, finalAmount: '800.00', extraCharges: '650.00', remarks: 'Compressor' });
      expect(a).toEqual({
        code: 'over_quote',
        severity: 'high',
        title: 'Over quote',
        detail: 'Final RM 800.00 is 5.3× the quote of RM 150.00 (+RM 650.00)',
      });
    });
    it('is medium between 1.5x and 2x, and not raised at exactly 1.5x or 2x boundary rules', () => {
      expect(codes({ finalAmount: '225.00' })).toEqual([]); // exactly 1.5x
      expect(evaluateSupervisor({ ...base, finalAmount: '225.01' })[0].severity).toBe('medium');
      expect(evaluateSupervisor({ ...base, finalAmount: '300.00' })[0].severity).toBe('medium'); // exactly 2x
      expect(evaluateSupervisor({ ...base, finalAmount: '300.01' })[0].severity).toBe('high');
    });
    it('skips when there is no final amount yet', () => {
      expect(codes({ finalAmount: null })).toEqual([]);
    });
    it('treats a zero or missing quote as high with a no-quote message', () => {
      for (const quotedPrice of ['0.00', null]) {
        const [a] = evaluateSupervisor({ ...base, quotedPrice, finalAmount: '50.00' });
        expect(a.code).toBe('over_quote');
        expect(a.severity).toBe('high');
        expect(a.detail).toBe('Final RM 50.00 on a job with no quoted price');
      }
      expect(codes({ quotedPrice: '0.00', finalAmount: '0.00' })).toEqual([]);
    });
    it('agrees with the SQL / WhatsApp threshold (managerFlags) for many amounts', () => {
      for (let q = 0; q <= 30000; q += 1250) {
        for (let f = 0; f <= 90000; f += 977) {
          expect(isOverQuote(q, f)).toBe(managerFlags(q, f, 1).includes('over_quote'));
        }
      }
    });
  });

  describe('no_photos', () => {
    it('flags zero media as high', () => {
      const a = evaluateSupervisor({ ...base, mediaCount: 0 });
      expect(a).toHaveLength(1);
      expect(a[0]).toMatchObject({ code: 'no_photos', severity: 'high', title: 'No photos' });
    });
    it('skips when the count is unknown', () => {
      expect(codes({ mediaCount: null })).toEqual([]);
    });
  });

  describe('too_fast', () => {
    it('flags under 15 minutes', () => {
      const a = evaluateSupervisor({ ...base, completedAt: '2026-12-01T02:09:30Z' });
      expect(a[0]).toMatchObject({ code: 'too_fast', severity: 'medium' });
      expect(a[0].detail).toBe('Marked done 9 min after starting (expected at least 15 min)');
    });
    it('says under 1 min for very fast jobs', () => {
      expect(evaluateSupervisor({ ...base, completedAt: '2026-12-01T02:00:20Z' })[0].detail).toMatch(/under 1 min/);
    });
    it('does not flag exactly 15 minutes', () => {
      expect(codes({ completedAt: '2026-12-01T02:15:00Z' })).toEqual([]);
    });
    it('skips when a timestamp is missing, invalid or out of order', () => {
      expect(codes({ startedAt: null })).toEqual([]);
      expect(codes({ completedAt: null })).toEqual([]);
      expect(codes({ startedAt: 'not a date' })).toEqual([]);
      expect(codes({ completedAt: '2026-12-01T01:59:00Z' })).toEqual([]);
    });
  });

  describe('extra_without_remarks', () => {
    it('flags extra charges with blank remarks', () => {
      for (const remarks of [null, '', '   ']) {
        const a = evaluateSupervisor({ ...base, extraCharges: '30.00', finalAmount: '180.00', remarks });
        expect(a).toEqual([
          {
            code: 'extra_without_remarks',
            severity: 'medium',
            title: 'Extra charges not explained',
            detail: 'Extra charges of RM 30.00 with no remarks explaining them',
          },
        ]);
      }
    });
    it('passes with remarks, zero extra, or remarks not loaded', () => {
      expect(codes({ extraCharges: '30.00', finalAmount: '180.00', remarks: 'Replaced capacitor' })).toEqual([]);
      expect(codes({ extraCharges: '0.00' })).toEqual([]);
      expect(codes({ extraCharges: null })).toEqual([]);
      expect(codes({ extraCharges: '30.00', finalAmount: '180.00', remarks: undefined })).toEqual([]);
    });
  });

  it('orders high severity first', () => {
    expect(codes({ finalAmount: '400.00', extraCharges: '250.00', mediaCount: 0, completedAt: '2026-12-01T02:05:00Z' })).toEqual([
      'over_quote',
      'no_photos',
      'too_fast',
      'extra_without_remarks',
    ]);
  });
});

const row = (p: Partial<JobRow> = {}): JobRow => ({
  order_id: 'o1', order_no: 'SJK-2026-000143', status: 'job_done', service_type: 'repair',
  customer_name: 'C', customer_phone: '60123456789', address: 'A', problem_description: 'P',
  branch_id: 'b1', branch_name: 'Shah Alam', technician_id: 't', technician_name: 'John',
  quoted_price: 150, extra_charges: 650, final_amount: 800, scheduled_at: null,
  created_at: '2026-12-01T00:00:00Z', assigned_at: null, started_at: '2026-12-01T02:00:00Z',
  completed_at: '2026-12-01T04:00:00Z', reviewed_at: null, closed_at: null, review_flagged: false,
  duration_minutes: 120, reschedule_count: 0, photo_count: 2, attachment_count: 2, ...p,
});

describe('alertsForJobRow', () => {
  it('flags over quote from list data and skips the remarks rule', () => {
    expect(alertsForJobRow(row()).map((a) => a.code)).toEqual(['over_quote']);
  });
  it('no photos when there are no non-receipt attachments', () => {
    expect(alertsForJobRow(row({ final_amount: 150, extra_charges: 0, photo_count: 0, attachment_count: 0 })).map((a) => a.code))
      .toEqual(['no_photos']);
  });
  it('skips no_photos when only non-photo attachments exist (video vs PDF unknown)', () => {
    expect(alertsForJobRow(row({ final_amount: 150, extra_charges: 0, photo_count: 0, attachment_count: 1 }))).toEqual([]);
  });
});

const att = (kind: Attachment['kind'], i: number): Attachment => ({
  id: `a${i}`, order_id: 'o1', kind, storage_path: `p${i}`, mime: null, size_bytes: null, created_by: null, created_at: '2026-12-01T00:00:00Z',
});
const detail = (attachments: Attachment[], remarks: string | null = null): OrderDetail => ({
  order: row({ final_amount: 150, extra_charges: 0 }),
  admin_notes: null, review_note: null, created_by: 'Admin',
  service_report: {
    order_id: 'o1', technician_id: 't', work_done: 'w', quoted_price: '150.00', extra_charges: '20.00',
    final_amount: '170.00', remarks, completed_at: '2026-12-01T04:00:00Z', created_at: '2026-12-01T04:00:00Z',
  },
  attachments, payments: [], reschedules: [], events: [], notifications: [],
});

describe('alertsForOrderDetail', () => {
  it('excludes receipts and PDFs from the media count', () => {
    expect(alertsForOrderDetail(detail([att('receipt', 1), att('pdf', 2)])).map((a) => a.code))
      .toEqual(['no_photos', 'extra_without_remarks']);
  });
  it('counts videos as evidence and uses report remarks', () => {
    expect(alertsForOrderDetail(detail([att('video', 1)], 'Extra gas'))).toEqual([]);
  });
});

describe('text helpers', () => {
  const alerts = evaluateSupervisor({ ...base, finalAmount: '800.00', mediaCount: 0 });
  it('builds a review note', () => {
    expect(alertsAsNote(alerts)).toBe(
      'Over quote: Final RM 800.00 is 5.3× the quote of RM 150.00 (+RM 650.00).\n' +
        'No photos: Job marked done with no photos or videos uploaded (receipts do not count).',
    );
  });
  it('builds an AI question under 500 chars naming the order and alerts', () => {
    const q = explainQuestion('SJK-2026-000143', alerts);
    expect(q).toMatch(/^Explain the issues with order SJK-2026-000143: Over quote, No photos\./);
    expect(q.length).toBeLessThanOrEqual(500);
  });
  it('maps SQL manager message flags to titles', () => {
    expect(flagTitlesFromMessage('Photos: 0\nFlags:\n- Final amount is more than 1.5x the quoted price\n- No photos uploaded\nPlease review in Sejuknya.'))
      .toEqual(['Over quote', 'No photos']);
    expect(flagTitlesFromMessage('Flags: none\nPlease review.')).toEqual([]);
    expect(flagTitlesFromMessage('Flags:\n- Something new')).toEqual(['Something new']);
  });
});
