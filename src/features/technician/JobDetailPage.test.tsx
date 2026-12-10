import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../../test/fixtures';
import type { CompleteJobArgs, OrderDetail, OrderStatus } from '../../types/domain';

const ORDER_ID = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
const api = vi.hoisted(() => ({
  getJob: vi.fn(),
  startJob: vi.fn(),
  completeJob: vi.fn(),
  listMyJobs: vi.fn(),
}));

vi.mock('../../lib/supabase', () => ({ supabase: fakeSupabase, supabaseConfigured: true }));
vi.mock('./api', () => api);
vi.mock('./uploadClient', () => ({
  compressImage: (f: File) => Promise.resolve(f),
  uploadWithProgress: (_p: string, _f: Blob, _t: string, onProgress: (n: number) => void) => {
    onProgress(1);
    return Promise.resolve();
  },
}));

const { AppProviders } = await import('../../app/AppProviders');
const { routes } = await import('../../app/router');
const { draftKey } = await import('./completion');

function detail(status: OrderStatus, techId = 't-ali'): OrderDetail {
  return {
    order: {
      order_id: ORDER_ID, order_no: 'SJK-2026-000162', status, service_type: 'cleaning', customer_name: 'TEST – UI smoke',
      customer_phone: '60123000111', address: '12, Jalan Test, Seksyen 7, 40000 Shah Alam, Selangor', problem_description: 'Not cold',
      branch_id: 'b1', branch_name: 'Shah Alam', technician_id: techId, technician_name: techId === 't-ali' ? 'Ali' : 'John',
      quoted_price: '150.00', extra_charges: null, final_amount: null, scheduled_at: '2026-12-10T02:00:00Z', created_at: '2026-12-09T00:00:00Z',
      assigned_at: null, started_at: null, completed_at: null, reviewed_at: null, closed_at: null, review_flagged: false,
      duration_minutes: null, reschedule_count: 0, photo_count: 0, attachment_count: 0,
    },
    admin_notes: 'Bring ladder', review_note: null, created_by: 'Aisyah', service_report: null,
    attachments: [], payments: [], reschedules: [], events: [], notifications: [],
  };
}

function renderJob() {
  const router = createMemoryRouter(routes, { initialEntries: ['/tech/jobs/SJK-2026-000162'] });
  render(
    <AppProviders actor={{ role: 'technician', name: 'Ali', technicianId: 't-ali' }}>
      <RouterProvider router={router} />
    </AppProviders>,
  );
}

const img = (name: string) => new File(['x'], name, { type: 'image/jpeg' });

beforeEach(() => {
  vi.clearAllMocks();
});

describe('technician job detail', () => {
  it('assigned job shows Start job, maps link and tap-to-call, no form', async () => {
    api.getJob.mockResolvedValue(detail('assigned'));
    renderJob();
    expect(await screen.findByRole('button', { name: 'Start job' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Open in Google Maps/ })).toHaveAttribute('href', expect.stringContaining('google.com/maps'));
    expect(screen.getByRole('link', { name: /Call customer/ })).toHaveAttribute('href', 'tel:+60123000111');
    expect(screen.getByText('Bring ladder')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Work done/)).toBeNull();
  });

  it("someone else's job shows no actions", async () => {
    api.getJob.mockResolvedValue(detail('in_progress', 't-john'));
    renderJob();
    expect(await screen.findByText(/assigned to John/)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Start job' })).toBeNull();
    expect(screen.queryByLabelText(/Work done/)).toBeNull();
  });

  it('live final amount, 7th file rejected, draft saved, submit shows success + WhatsApp panel', async () => {
    const user = userEvent.setup();
    api.getJob.mockResolvedValue(detail('in_progress'));
    api.completeJob.mockImplementation((a: CompleteJobArgs) =>
      Promise.resolve({ id: a.p_order_id, order_no: 'SJK-2026-000162', status: 'job_done', completed_at: '2026-12-10T05:00:00Z' }),
    );
    renderJob();

    const work = await screen.findByLabelText(/Work done/);
    await user.type(work, 'Cleaned filters');
    await user.type(screen.getByLabelText(/Extra charges/), '35.50');
    expect(screen.getByTestId('final-amount')).toHaveTextContent('RM 185.50');

    const input = screen.getByTestId('attachment-input');
    fireEvent.change(input, { target: { files: Array.from({ length: 7 }, (_, i) => img(`p${i + 1}.jpg`)) } });
    const notAdded = await screen.findByText('Not added:');
    expect(notAdded.closest('[role="alert"]')).toHaveTextContent(/"p7\.jpg" not added: maximum 6 files/);
    expect(await screen.findByText('File not added')).toBeInTheDocument(); // toast too
    await waitFor(() => expect(screen.getAllByText(/Uploaded/)).toHaveLength(6));
    expect(screen.getByTestId('file-count')).toHaveTextContent('6 / 6');

    const saved = JSON.parse(localStorage.getItem(draftKey(ORDER_ID)) ?? '{}');
    expect(saved.workDone).toBe('Cleaned filters');
    expect(saved.uploads).toHaveLength(6);

    await user.click(screen.getByRole('checkbox', { name: /Customer paid now/ }));
    expect(screen.getByLabelText(/Amount received/)).toHaveValue('185.50');
    await user.click(screen.getByRole('radio', { name: 'Cash' }));
    await user.click(screen.getByRole('button', { name: /Complete job/ }));

    expect(await screen.findByRole('heading', { name: 'Job SJK-2026-000162 completed' })).toBeInTheDocument();
    expect(screen.getByTestId('whatsapp-panel')).toHaveAttribute('data-order-id', ORDER_ID);
    const args = api.completeJob.mock.calls[0][0] as CompleteJobArgs;
    expect(args.p_attachments).toHaveLength(6);
    expect(args.p_attachments?.[0].storage_path).toMatch(new RegExp(`^orders/${ORDER_ID}/[0-9a-f-]{36}\\.jpg$`));
    expect(args.p_payment).toEqual({ method: 'cash', amount: '185.50' });
    expect(localStorage.getItem(draftKey(ORDER_ID))).toBeNull();
  });

  it('maps SJ003 to a friendly toast and keeps the draft', async () => {
    const user = userEvent.setup();
    api.getJob.mockResolvedValue(detail('in_progress'));
    api.completeJob.mockRejectedValue({ code: 'SJ003', message: 'Only the assigned technician (John) can complete' });
    renderJob();
    await user.type(await screen.findByLabelText(/Work done/), 'Done');
    await user.click(screen.getByRole('button', { name: /Complete job/ }));
    expect(await screen.findByText('Not your job')).toBeInTheDocument();
    expect(localStorage.getItem(draftKey(ORDER_ID))).not.toBeNull();
  });
});
