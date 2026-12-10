import { describe, expect, it } from 'vitest';
import type { JobRow, OrderStatus } from '../../types/domain';
import {
  buildCompleteArgs,
  clearDraft,
  draftKey,
  emptyDraft,
  liveFinalSen,
  loadDraft,
  saveDraft,
  validateCompletion,
} from './completion';
import { areaOf, groupJobs, jobMode, telLink } from './jobs';
import { buildStoragePath, remainingSlots, selectFiles } from './uploads';

const ORDER = '11111111-2222-3333-4444-555555555555';

function job(p: Partial<JobRow> & { order_no: string; status: OrderStatus }): JobRow {
  return {
    order_id: p.order_no, service_type: 'repair', customer_name: 'C', customer_phone: '60123', address: 'A',
    problem_description: '', branch_id: 'b1', branch_name: 'B', technician_id: 't-ali', technician_name: 'Ali',
    quoted_price: '100.00', extra_charges: null, final_amount: null, scheduled_at: null, created_at: '2026-12-01T00:00:00Z',
    assigned_at: null, started_at: null, completed_at: null, reviewed_at: null, closed_at: null, review_flagged: false,
    duration_minutes: null, reschedule_count: 0, photo_count: 0, attachment_count: 0, ...p,
  };
}

describe('final amount (sen, no float math)', () => {
  it('adds quoted + extra exactly', () => {
    expect(liveFinalSen(15000, '35.50')).toBe(18550);
    expect(liveFinalSen(10, '0.20')).toBe(30); // 0.1 + 0.2 trap
    expect(liveFinalSen(15000, 'RM 1,000')).toBe(115000);
  });
  it('treats empty extra as 0 and invalid extra as quoted only', () => {
    expect(liveFinalSen(15000, '')).toBe(15000);
    expect(liveFinalSen(15000, 'abc')).toBe(15000);
    expect(liveFinalSen(15000, '-5')).toBe(15000);
  });
});

describe('6-file limit', () => {
  const f = (name: string, type = 'image/jpeg', size = 1000) => ({ name, type, size });
  it('accepts up to the free slots and rejects the 7th by name', () => {
    const six = Array.from({ length: 6 }, (_, i) => f(`p${i + 1}.jpg`));
    expect(selectFiles(six, 6).accepted).toHaveLength(6);
    const r = selectFiles([f('p7.jpg')], remainingSlots(0, 6));
    expect(r.accepted).toHaveLength(0);
    expect(r.rejected[0]).toMatch(/"p7\.jpg" not added: maximum 6 files/);
  });
  it('counts files already on the order', () => {
    expect(remainingSlots(2, 3)).toBe(1);
    expect(remainingSlots(4, 3)).toBe(0);
    const r = selectFiles([f('a.jpg'), f('b.jpg')], remainingSlots(2, 3));
    expect(r.accepted.map((x) => x.name)).toEqual(['a.jpg']);
    expect(r.rejected).toHaveLength(1);
  });
  it('rejects wrong types and huge videos, accepts video/pdf', () => {
    const r = selectFiles(
      [f('x.docx', 'application/msword'), f('v.mp4', 'video/mp4', 30 * 1024 * 1024), f('ok.mp4', 'video/mp4'), f('r.pdf', 'application/pdf'), f('noext.MOV', '')],
      6,
    );
    expect(r.accepted.map((x) => x.name)).toEqual(['ok.mp4', 'r.pdf', 'noext.MOV']);
    expect(r.rejected).toHaveLength(2);
  });
  it('builds the storage path the policy requires', () => {
    expect(buildStoragePath(ORDER, 'image/jpeg', 'abc')).toBe(`orders/${ORDER}/abc.jpg`);
    expect(buildStoragePath(ORDER, 'application/pdf', 'abc')).toBe(`orders/${ORDER}/abc.pdf`);
  });
});

describe('draft persistence', () => {
  it('round-trips through localStorage and clears', () => {
    const d = { ...emptyDraft(ORDER), workDone: 'Cleaned coil', extraCharges: '20',
      uploads: [{ id: 'u1', name: 'a.jpg', kind: 'photo' as const, mime: 'image/jpeg', size: 10, path: `orders/${ORDER}/u1.jpg` }] };
    saveDraft(d);
    const back = loadDraft(ORDER);
    expect(back?.workDone).toBe('Cleaned coil');
    expect(back?.uploads).toEqual(d.uploads);
    clearDraft(ORDER);
    expect(loadDraft(ORDER)).toBeNull();
  });
  it('ignores malformed or foreign drafts', () => {
    localStorage.setItem(draftKey(ORDER), '{not json');
    expect(loadDraft(ORDER)).toBeNull();
    localStorage.setItem(draftKey(ORDER), JSON.stringify({ ...emptyDraft('other'), v: 1 }));
    expect(loadDraft(ORDER)).toBeNull();
    localStorage.setItem(draftKey(ORDER), JSON.stringify({ v: 1, orderId: ORDER, workDone: 5, uploads: [{ bad: true }], paymentMethod: 'gold' }));
    const d = loadDraft(ORDER);
    expect(d?.workDone).toBe('');
    expect(d?.uploads).toEqual([]);
    expect(d?.paymentMethod).toBe('');
  });
});

describe('validation and complete_job args', () => {
  const ok = { uploadsBusy: false, uploadsFailed: false, finalSen: 15000 };
  it('requires work done, valid extra, and payment method when paying', () => {
    const e = validateCompletion({ ...emptyDraft(ORDER), extraCharges: 'x', paymentEnabled: true }, ok);
    expect(Object.keys(e).sort()).toEqual(['extraCharges', 'paymentMethod', 'workDone']);
    expect(validateCompletion({ ...emptyDraft(ORDER), workDone: 'x' }, { ...ok, uploadsBusy: true }).uploads).toMatch(/Wait/);
  });
  it('payment amount follows the final amount until edited', () => {
    const d = { ...emptyDraft(ORDER), workDone: ' Done ', extraCharges: '35.5', paymentEnabled: true, paymentMethod: 'cash' as const,
      receipt: { id: 'r', name: 'r.jpg', kind: 'receipt' as const, mime: 'image/jpeg', size: 5, path: `orders/${ORDER}/r.jpg` } };
    const args = buildCompleteArgs(d, 'Ali', 18550);
    expect(args).toMatchObject({
      p_order_id: ORDER, p_actor_name: 'Ali', p_work_done: 'Done', p_extra_charges: '35.50', p_remarks: null, p_attachments: [],
      p_payment: { method: 'cash', amount: '185.50', receipt_storage_path: `orders/${ORDER}/r.jpg`, receipt_mime: 'image/jpeg' },
    });
    const edited = buildCompleteArgs({ ...d, paymentAmount: '100', paymentAmountTouched: true, receipt: null }, 'Ali', 18550);
    expect(edited.p_payment).toEqual({ method: 'cash', amount: '100.00' });
    expect(buildCompleteArgs({ ...d, paymentEnabled: false }, 'Ali', 18550).p_payment).toBeNull();
  });
});

describe('which action shows for which status', () => {
  it('maps status + assignee to the screen mode', () => {
    expect(jobMode('assigned', true)).toBe('start');
    expect(jobMode('in_progress', true)).toBe('complete');
    expect(jobMode('assigned', false)).toBe('not_mine');
    expect(jobMode('in_progress', false)).toBe('not_mine');
    expect(jobMode('new', true)).toBe('none');
    for (const s of ['job_done', 'reviewed', 'closed'] as const) expect(jobMode(s, true)).toBe('done');
  });
});

describe('job list grouping', () => {
  const now = new Date('2026-12-10T04:00:00Z'); // 12:00 MYT
  it('puts today first (in progress on top), then upcoming, then other open, completed apart', () => {
    const g = groupJobs(
      [
        job({ order_no: 'A', status: 'assigned', scheduled_at: '2026-12-10T06:00:00Z' }),
        job({ order_no: 'B', status: 'in_progress', scheduled_at: '2026-12-10T08:00:00Z' }),
        job({ order_no: 'C', status: 'assigned', scheduled_at: '2026-12-11T01:00:00Z' }),
        job({ order_no: 'D', status: 'assigned', scheduled_at: '2026-12-09T01:00:00Z' }),
        job({ order_no: 'E', status: 'assigned', scheduled_at: null }),
        job({ order_no: 'F', status: 'job_done', completed_at: '2026-12-09T01:00:00Z' }),
        job({ order_no: 'G', status: 'closed', completed_at: '2026-12-10T01:00:00Z' }),
        // 23:30 MYT on 10 Dec is still today; 00:30 MYT 11 Dec is upcoming
        job({ order_no: 'H', status: 'assigned', scheduled_at: '2026-12-10T15:30:00Z' }),
        job({ order_no: 'I', status: 'assigned', scheduled_at: '2026-12-10T16:30:00Z' }),
      ],
      now,
    );
    expect(g.today.map((j) => j.order_no)).toEqual(['B', 'A', 'H']);
    expect(g.upcoming.map((j) => j.order_no)).toEqual(['I', 'C']);
    expect(g.other.map((j) => j.order_no)).toEqual(['D', 'E']);
    expect(g.completed.map((j) => j.order_no)).toEqual(['G', 'F']);
  });
});

describe('links and area', () => {
  it('formats tel and area', () => {
    expect(telLink('60123456001')).toBe('tel:+60123456001');
    expect(areaOf('No. 12, Jalan Sejuk 7/3, Seksyen 7, 40000 Shah Alam, Selangor')).toBe('Seksyen 7, Shah Alam');
    expect(areaOf('88, Jalan Midah 2, Taman Midah, 56000 Kuala Lumpur')).toBe('Taman Midah, Kuala Lumpur');
    expect(areaOf('B-12-3, Pangsapuri Damansara Jaya, Jalan SS 22/19, 47400 Petaling Jaya')).toBe('Petaling Jaya');
  });
});
