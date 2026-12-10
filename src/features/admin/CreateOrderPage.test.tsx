import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../../test/fixtures';

vi.mock('../../lib/supabase', () => ({ supabase: fakeSupabase, supabaseConfigured: true }));
const createOrder = vi.fn();
// Plain function override for failure cases (a rejecting vi.fn is reported by Vitest itself).
let failWith: unknown = null;
vi.mock('./api', () => ({
  createOrder: (...a: unknown[]) => (failWith ? Promise.reject(failWith) : createOrder(...a)),
}));

const { AppProviders } = await import('../../app/AppProviders');
const { CreateOrderPage } = await import('./CreateOrderPage');

function renderPage() {
  const router = createMemoryRouter(
    [
      { path: '/admin/orders/new', element: <CreateOrderPage /> },
      { path: '/admin/orders/:no/summary', element: <p>summary page</p> },
    ],
    { initialEntries: ['/admin/orders/new'] },
  );
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

describe('CreateOrderPage', () => {
  beforeEach(() => {
    createOrder.mockReset();
    failWith = null;
  });

  it('blocks submit, shows field errors and focuses the first invalid field', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Create order' }));
    expect(createOrder).not.toHaveBeenCalled();
    expect(screen.getByText(/Please fix 7 fields/)).toBeInTheDocument();
    const name = screen.getByLabelText(/Customer name/);
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveFocus();
  });

  it('submits RM as an exact decimal string with the admin actor, then opens the summary', async () => {
    createOrder.mockResolvedValue({ order_no: 'SJK-2026-000999', status: 'assigned' });
    const user = userEvent.setup();
    const router = renderPage();
    await user.type(await screen.findByLabelText(/Customer name/), 'Test Customer');
    await user.type(screen.getByLabelText(/Phone/), '012-345 6789');
    await user.type(screen.getByLabelText(/Service address/), '1 Jalan Test, Shah Alam');
    await user.selectOptions(screen.getByLabelText(/Service type/), 'Cleaning');
    await user.type(screen.getByLabelText(/Quoted price/), '99.9');
    await user.type(screen.getByLabelText(/Problem description/), 'Annual clean');
    await user.selectOptions(screen.getByLabelText(/^Branch/), 'Shah Alam');
    await user.selectOptions(screen.getByLabelText(/Assigned technician/), 'Ali');
    await user.click(screen.getByRole('button', { name: 'Create & assign' }));

    expect(createOrder).toHaveBeenCalledTimes(1);
    const [args, actor] = createOrder.mock.calls[0] as [Record<string, unknown>, Record<string, unknown>];
    expect(args).toMatchObject({
      p_customer_phone: '60123456789',
      p_quoted_price: '99.90',
      p_service_type: 'cleaning',
      p_branch_id: 'b1',
      p_technician_id: 't-ali',
    });
    expect(actor).toMatchObject({ role: 'admin' });
    expect(await screen.findByText('summary page')).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin/orders/SJK-2026-000999/summary');
  });

  it('shows the DB error as a toast when the RPC fails', async () => {
    failWith = { code: 'SJ002', message: 'Only admin can create orders (actor is manager)' };
    const user = userEvent.setup();
    renderPage();
    await user.type(await screen.findByLabelText(/Customer name/), 'Test Customer');
    await user.type(screen.getByLabelText(/Phone/), '0123456789');
    await user.type(screen.getByLabelText(/Service address/), '1 Jalan Test');
    await user.selectOptions(screen.getByLabelText(/Service type/), 'Repair');
    await user.type(screen.getByLabelText(/Quoted price/), '150');
    await user.type(screen.getByLabelText(/Problem description/), 'Not cold');
    await user.selectOptions(screen.getByLabelText(/^Branch/), 'Petaling Jaya');
    await user.click(screen.getByRole('button', { name: 'Create order' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Your role cannot do this');
  });
});
