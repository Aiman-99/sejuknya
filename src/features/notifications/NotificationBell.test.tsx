import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { ManagerInboxItem } from './api';

const inbox = vi.fn<() => Promise<{ items: ManagerInboxItem[]; total: number }>>();
const mark = vi.fn<(id: string, status?: string) => Promise<unknown>>();
vi.mock('./api', () => ({
  listManagerInbox: () => inbox(),
  markNotification: (id: string, status?: string) => mark(id, status),
}));

const { NotificationBell } = await import('./NotificationBell');
const { panelPosition } = await import('./model');
const { ActorProvider } = await import('../../app/ActorProvider');
const { MANAGER_ACTOR, ADMIN_ACTOR } = await import('../../app/actor');

const item = (i: number): ManagerInboxItem => ({
  id: `n${i}`,
  order_id: `o${i}`,
  created_at: '2026-12-10T07:45:00Z',
  message: i === 1 ? 'Flags:\n- No photos uploaded' : 'Flags: none',
  order_no: `SJK-2026-00010${i}`,
  customer_name: `Customer with a rather long name number ${i}`,
  technician_name: 'Ali',
  order_status: 'job_done',
});

function renderBell(actor = MANAGER_ACTOR) {
  const router = createMemoryRouter(
    [
      { path: '/', element: <header><NotificationBell /></header> },
      { path: '/manager/orders/:orderNo', element: <p>order page</p> },
    ],
    { initialEntries: ['/'] },
  );
  render(
    <ActorProvider initial={actor}>
      <RouterProvider router={router} />
    </ActorProvider>,
  );
  return router;
}

beforeEach(() => {
  inbox.mockReset();
  mark.mockReset().mockResolvedValue({});
});

describe('NotificationBell', () => {
  it('renders nothing for non-managers', () => {
    inbox.mockResolvedValue({ items: [], total: 0 });
    renderBell(ADMIN_ACTOR);
    expect(screen.queryByRole('button', { name: /notifications/i })).toBeNull();
  });

  it('lists rows with order no, customer, technician; tapping navigates, closes and marks sent', async () => {
    inbox.mockResolvedValue({ items: [item(1), item(2)], total: 2 });
    const user = userEvent.setup();
    const router = renderBell();
    await user.click(await screen.findByRole('button', { name: 'Notifications, 2 unread' }));
    const panel = screen.getByRole('region', { name: /jobs completed/i });
    // portalled to <body>, positioned fixed
    expect(panel.parentElement).toBe(document.body);
    expect(panel.className).toContain('fixed');
    expect(within(panel).getByText('SJK-2026-000101')).toBeInTheDocument();
    expect(within(panel).getByText('Customer with a rather long name number 1')).toBeInTheDocument();
    expect(within(panel).getAllByText(/Technician Ali/)).toHaveLength(2);
    expect(within(panel).getByText('No photos')).toBeInTheDocument();

    await user.click(within(panel).getByText('SJK-2026-000102'));
    expect(router.state.location.pathname).toBe('/manager/orders/SJK-2026-000102');
    expect(mark).toHaveBeenCalledWith('n2', 'sent');
    expect(screen.queryByRole('region', { name: /jobs completed/i })).toBeNull();
  });

  it('closes on Escape and outside tap; shows the empty state', async () => {
    inbox.mockResolvedValue({ items: [], total: 0 });
    const user = userEvent.setup();
    renderBell();
    const bell = await screen.findByRole('button', { name: 'Notifications, none unread' });
    await user.click(bell);
    expect(await screen.findByText('No new completed jobs.')).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByText('No new completed jobs.')).toBeNull();
    await user.click(bell);
    await user.click(document.body);
    expect(screen.queryByText('No new completed jobs.')).toBeNull();
  });
});

describe('panelPosition', () => {
  const rect = (left: number, right: number, bottom = 50) => ({ left, right, bottom, top: 10 }) as DOMRect;

  it('is full width under the header on phones', () => {
    expect(panelPosition(rect(110, 146), 104, 390)).toEqual({ top: 112, left: 8, right: 8 });
  });

  it('is clamped inside the viewport on wider screens', () => {
    // bell near the left: would overflow left if right-aligned
    expect(panelPosition(rect(110, 146), 60, 700)).toEqual({ top: 58, left: 8, width: 352 });
    // bell at the right: right-aligned to the bell
    expect(panelPosition(rect(1180, 1216), 60, 1280)).toEqual({ top: 58, left: 1216 - 352, width: 352 });
  });
});
