import { describe, expect, it } from 'vitest';
import { orderActions } from './orderActions';

describe('orderActions (role-based visibility)', () => {
  it('admin: assign while new, reassign only while assigned, reschedule before job_done', () => {
    expect(orderActions('admin', 'new')).toEqual(['assign', 'reschedule']);
    expect(orderActions('admin', 'assigned')).toEqual(['reassign', 'reschedule']);
    expect(orderActions('admin', 'in_progress')).toEqual(['reschedule']);
    expect(orderActions('admin', 'job_done')).toEqual([]);
    expect(orderActions('admin', 'closed')).toEqual([]);
  });

  it('manager: review job_done, close reviewed, nothing else', () => {
    expect(orderActions('manager', 'job_done')).toEqual(['review']);
    expect(orderActions('manager', 'reviewed')).toEqual(['close']);
    expect(orderActions('manager', 'new')).toEqual([]);
    expect(orderActions('manager', 'assigned')).toEqual([]);
  });

  it('technician gets no admin/manager actions', () => {
    for (const s of ['new', 'assigned', 'in_progress', 'job_done', 'reviewed', 'closed'] as const) {
      expect(orderActions('technician', s)).toEqual([]);
    }
  });
});
