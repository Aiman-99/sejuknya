import type { Branch, Technician } from '../types/domain';

export const BRANCHES: Branch[] = [
  { id: 'b1', code: 'SHA', name: 'Shah Alam', city: 'Shah Alam', created_at: '2026-01-01T00:00:00Z' },
  { id: 'b2', code: 'PJY', name: 'Petaling Jaya', city: 'Petaling Jaya', created_at: '2026-01-01T00:00:00Z' },
];

export const TECHNICIANS: Technician[] = [
  { id: 't-ali', name: 'Ali', phone: '60123456001', branch_id: 'b1', active: true, created_at: '2026-01-01T00:00:00Z' },
  { id: 't-john', name: 'John', phone: '60123456002', branch_id: 'b2', active: true, created_at: '2026-01-01T00:00:00Z' },
];

/** Minimal stand-in for the supabase client used by ReferenceDataProvider. */
export const fakeSupabase = {
  from: (table: string) => ({
    select: () => ({
      order: () =>
        Promise.resolve({ data: table === 'branches' ? BRANCHES : table === 'technicians' ? TECHNICIANS : [], error: null }),
    }),
  }),
};
