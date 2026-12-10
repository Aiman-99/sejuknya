import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { fakeSupabase } from '../test/fixtures';

vi.mock('../lib/supabase', () => ({ supabase: fakeSupabase, supabaseConfigured: true }));
vi.mock('../features/admin/api', () => ({
  PAGE_SIZE: 25,
  listOrders: () => Promise.resolve({ rows: [], total: 0 }),
  getOrderDetail: () => Promise.resolve(null),
}));

const { AppProviders } = await import('./AppProviders');
const { routes } = await import('./router');
const { ACTOR_STORAGE_KEY } = await import('./actor');

function renderApp(path = '/') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <AppProviders>
      <RouterProvider router={router} />
    </AppProviders>,
  );
  return router;
}

const navLinks = () => within(screen.getByRole('navigation', { name: 'Main' })).getAllByRole('link').map((a) => a.textContent);

describe('app shell + role switch', () => {
  it('starts as Admin and shows admin navigation', async () => {
    const router = renderApp('/');
    expect(await screen.findByRole('heading', { name: 'Orders' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe('/admin');
    expect(navLinks()).toEqual(['Orders', 'New order']);
  });

  it('switching to a technician stores the actor, changes nav and goes to /tech', async () => {
    const user = userEvent.setup();
    const router = renderApp('/admin');
    const select = screen.getByLabelText('Acting as');
    await screen.findByRole('option', { name: 'Technician · Ali' });
    await user.selectOptions(select, 'Technician · Ali');
    expect(router.state.location.pathname).toBe('/tech');
    expect(navLinks()).toEqual(['My jobs']);
    expect(JSON.parse(localStorage.getItem(ACTOR_STORAGE_KEY) ?? '{}')).toEqual({
      role: 'technician',
      name: 'Ali',
      technicianId: 't-ali',
    });
  });

  it('manager sees review queue, dashboard and AI links; admin pages are blocked', async () => {
    const user = userEvent.setup();
    renderApp('/admin');
    await user.selectOptions(screen.getByLabelText('Acting as'), 'Manager');
    expect(navLinks()).toEqual(['Review queue', 'All orders', 'Dashboard', 'Ask AI']);
    expect(await screen.findByRole('heading', { name: 'Review queue' })).toBeInTheDocument();
  });

  it('shows a role notice instead of admin pages for a manager', async () => {
    localStorage.setItem(ACTOR_STORAGE_KEY, JSON.stringify({ role: 'manager', name: 'Mr. Tan (Manager)', technicianId: null }));
    renderApp('/admin/orders/new');
    expect(await screen.findByText('This page is for Admin')).toBeInTheDocument();
  });
});
