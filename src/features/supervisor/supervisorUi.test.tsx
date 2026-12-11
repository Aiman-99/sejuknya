import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../../test/fixtures';
import type { JobRow } from '../../types/domain';

const row = (p: Partial<JobRow>): JobRow => ({
  order_id: p.order_no ?? 'o', order_no: 'SJK-2026-000100', status: 'job_done', service_type: 'repair',
  customer_name: 'Customer', customer_phone: '60123456789', address: 'A', problem_description: 'P',
  branch_id: 'b1', branch_name: 'Shah Alam', technician_id: 't-john', technician_name: 'John',
  quoted_price: 150, extra_charges: 0, final_amount: 150, scheduled_at: null,
  created_at: '2026-12-01T00:00:00Z', assigned_at: null, started_at: '2026-12-01T02:00:00Z',
  completed_at: '2026-12-01T04:00:00Z', reviewed_at: null, closed_at: null, review_flagged: false,
  duration_minutes: 120, reschedule_count: 0, photo_count: 2, attachment_count: 2, ...p,
});
const ROWS: JobRow[] = [
  row({ order_no: 'SJK-2026-000143', customer_name: 'Over Quoted', final_amount: 800, extra_charges: 650 }),
  row({ order_no: 'SJK-2026-000121', customer_name: 'No Photos', photo_count: 0, attachment_count: 0 }),
  row({ order_no: 'SJK-2026-000110', customer_name: 'Clean Job' }),
];

// Query-builder stand-in for v_jobs: records the range and returns ROWS.
const ranges: Array<[number, number]> = [];
function vJobsQuery() {
  const q = {
    in: () => q, eq: () => q, or: () => q, order: () => q,
    range: (from: number, to: number) => {
      ranges.push([from, to]);
      return Promise.resolve({ data: ROWS.slice(from, to + 1), error: null, count: ROWS.length });
    },
  };
  return q;
}
vi.mock('../../lib/supabase', () => ({
  supabaseConfigured: true,
  supabase: {
    from: (table: string) => (table === 'v_jobs' ? { select: () => vJobsQuery() } : fakeSupabase.from(table)),
  },
}));

const askAi = vi.fn();
vi.mock('../ai/api', () => ({ askAi: (...a: unknown[]) => askAi(...a) }));

const { AppProviders } = await import('../../app/AppProviders');
const { OrderListPage } = await import('../admin/OrderListPage');
const { listFlaggedOrders } = await import('../admin/api');
const { SupervisorBanner } = await import('./SupervisorBanner');
const { evaluateSupervisor } = await import('./rules');

function renderAt(element: React.ReactNode, path = '/manager') {
  const router = createMemoryRouter([{ path: '*', element }], { initialEntries: [path] });
  render(<AppProviders><RouterProvider router={router} /></AppProviders>);
  return router;
}

describe('order list alert chips', () => {
  beforeEach(() => { ranges.length = 0; });

  it('renders text chips per row, with the detail for screen readers', async () => {
    renderAt(<OrderListPage basePath="/manager" title="Review queue" defaultStatus="job_done" flaggedFilter />);
    const overRow = (await screen.findByText('Over Quoted')).closest('tr')!;
    const [chips] = within(overRow).getAllByRole('list', { name: 'Supervisor alerts' });
    expect(within(chips).getByText('Over quote')).toBeInTheDocument();
    expect(within(chips).getByText(/5\.3× the quote of RM 150\.00/)).toBeInTheDocument();
    const noPhotoRow = screen.getByText('No Photos').closest('tr')!;
    expect(within(noPhotoRow).getAllByText('No photos').length).toBeGreaterThan(0);
    const cleanRow = screen.getByText('Clean Job').closest('tr')!;
    expect(within(cleanRow).queryByRole('list', { name: 'Supervisor alerts' })).toBeNull();
  });

  it('"Flagged only" hides rows without alerts and is in the URL', async () => {
    const user = userEvent.setup();
    const router = renderAt(<OrderListPage basePath="/manager" title="Review queue" defaultStatus="job_done" flaggedFilter />);
    await screen.findByText('Clean Job');
    const toggle = screen.getByRole('button', { name: /flagged only/i });
    expect(toggle).toHaveAttribute('aria-pressed', 'false');
    await user.click(toggle);
    await waitFor(() => expect(screen.queryByText('Clean Job')).toBeNull());
    expect(screen.getByText('Over Quoted')).toBeInTheDocument();
    expect(screen.getByText('No Photos')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('2 flagged orders');
    expect(router.state.location.search).toContain('flagged=1');
    expect(screen.getByRole('button', { name: /flagged only/i })).toHaveAttribute('aria-pressed', 'true');
  });

  it('has no "Flagged only" toggle unless enabled', async () => {
    renderAt(<OrderListPage basePath="/admin" title="Orders" />);
    await screen.findByText('Clean Job');
    expect(screen.queryByRole('button', { name: /flagged only/i })).toBeNull();
  });

  it('listFlaggedOrders scans up to 200 rows and pages the flagged ones', async () => {
    const res = await listFlaggedOrders({ statuses: ['job_done'], branchId: null, technicianId: null, search: '', page: 0 });
    expect(ranges.at(-1)).toEqual([0, 199]);
    expect(res.rows.map((r) => r.order_no)).toEqual(['SJK-2026-000143', 'SJK-2026-000121']);
    expect(res.total).toBe(2);
  });
});

describe('SupervisorBanner', () => {
  const alerts = evaluateSupervisor({
    status: 'job_done', quotedPrice: '150.00', finalAmount: '800.00', extraCharges: '650.00',
    mediaCount: 0, startedAt: null, completedAt: null, remarks: null,
  });
  beforeEach(() => askAi.mockReset());

  it('renders nothing without alerts', () => {
    renderAt(<SupervisorBanner orderNo="SJK-2026-000110" alerts={[]} basePath="/manager" />);
    expect(screen.queryByText(/Supervisor alerts/)).toBeNull();
  });

  it('lists every alert with detail and explains with AI on request', async () => {
    askAi.mockResolvedValue({ ok: true, data: { answer: 'SJK-2026-000143 was billed RM 800.', toolCalls: [], model: 'm', latencyMs: 1 } });
    const user = userEvent.setup();
    renderAt(<SupervisorBanner orderNo="SJK-2026-000143" alerts={alerts} basePath="/manager" />);
    const banner = screen.getByRole('region', { name: /Supervisor alerts \(3\)/ });
    expect(within(banner).getByText(/5\.3× the quote/)).toBeInTheDocument();
    expect(within(banner).getByText('No photos')).toBeInTheDocument();
    expect(within(banner).getByText('Extra charges not explained')).toBeInTheDocument();
    expect(askAi).not.toHaveBeenCalled();
    await user.click(within(banner).getByRole('button', { name: 'Explain with AI' }));
    expect(askAi.mock.calls[0][0]).toMatch(/^Explain the issues with order SJK-2026-000143: Over quote, No photos, Extra charges not explained/);
    expect(await within(banner).findByRole('link', { name: 'SJK-2026-000143' })).toHaveAttribute('href', '/manager/orders/SJK-2026-000143');
  });

  it('shows the friendly busy message on 429 and keeps the alerts', async () => {
    askAi.mockResolvedValue({ ok: false, status: 429, error: { error: 'busy', message: 'x' } });
    const user = userEvent.setup();
    renderAt(<SupervisorBanner orderNo="SJK-2026-000143" alerts={alerts} basePath="/manager" />);
    await user.click(screen.getByRole('button', { name: 'Explain with AI' }));
    expect(await screen.findByText(/AI is busy, try again in a minute/)).toBeInTheDocument();
    expect(screen.getByText('Over quote')).toBeInTheDocument();
  });
});

describe('ReviewPanel supervisor prefill', () => {
  it('offers to flag and copy the alert text into the review note (no submit)', async () => {
    const { ReviewPanel } = await import('../admin/ActionPanels');
    const user = userEvent.setup();
    const onDone = vi.fn();
    renderAt(<ReviewPanel order={row({})} onDone={onDone} onCancel={() => {}} suggestedNote="Over quote: Final RM 800.00." />);
    await user.click(screen.getByRole('button', { name: 'Flag and use alerts as note' }));
    expect(screen.getByRole('checkbox', { name: /flag an issue/i })).toBeChecked();
    expect(screen.getByRole('textbox', { name: /review note/i })).toHaveValue('Over quote: Final RM 800.00.');
    expect(onDone).not.toHaveBeenCalled();
  });

  it('shows no prefill offer without alerts', async () => {
    const { ReviewPanel } = await import('../admin/ActionPanels');
    renderAt(<ReviewPanel order={row({})} onDone={() => {}} onCancel={() => {}} />);
    expect(screen.queryByRole('button', { name: /use alerts as note/i })).toBeNull();
  });
});
