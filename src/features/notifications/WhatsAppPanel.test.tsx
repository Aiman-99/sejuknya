import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Notification } from '../../types/domain';

const list = vi.fn<(orderId: string, audiences?: readonly string[]) => Promise<Notification[]>>();
const mark = vi.fn<(id: string, status?: string) => Promise<Notification>>();
vi.mock('./api', () => ({
  listOrderNotifications: (orderId: string, audiences?: readonly string[]) => list(orderId, audiences),
  markNotification: (id: string, status?: string) => mark(id, status),
}));

const { WhatsAppPanel } = await import('./WhatsAppPanel');
const { splitNotifications, linkFor } = await import('./model');

const row = (over: Partial<Notification>): Notification => ({
  id: 'n1',
  order_id: 'o1',
  event: 'job_done',
  channel: 'whatsapp',
  audience: 'customer',
  recipient_name: 'Ahmad',
  recipient_phone: '60123456789',
  message: 'Hi Ahmad,\nJob X has been completed',
  deep_link: 'https://wa.me/60123456789?text=Hi',
  status: 'pending',
  sent_at: null,
  created_at: '2026-12-10T07:45:00Z',
  ...over,
});

beforeEach(() => {
  list.mockReset();
  mark.mockReset();
});

describe('WhatsAppPanel', () => {
  it('renders a real wa.me link, preview and status; tapping marks sent', async () => {
    list.mockResolvedValue([row({})]);
    mark.mockResolvedValue(row({ status: 'sent', sent_at: '2026-12-10T08:00:00Z' }));
    const user = userEvent.setup();
    render(<WhatsAppPanel orderId="o1" audiences={['customer']} />);

    const link = await screen.findByRole('link', { name: /send whatsapp to ahmad/i });
    expect(link).toHaveAttribute('href', 'https://wa.me/60123456789?text=Hi');
    expect(link).toHaveAttribute('target', '_blank');
    expect(screen.getByText(/Job X has been completed/)).toBeInTheDocument();
    expect(screen.getByText('Not sent yet')).toBeInTheDocument();
    expect(list).toHaveBeenCalledWith('o1', ['customer']);

    link.addEventListener('click', (e) => e.preventDefault()); // jsdom cannot navigate
    await user.click(link);
    expect(mark).toHaveBeenCalledWith('n1', 'sent');
    expect(await screen.findByText(/^Opened /)).toBeInTheDocument();
  });

  it('shows the empty state', async () => {
    list.mockResolvedValue([]);
    render(<WhatsAppPanel orderId="o1" />);
    expect(await screen.findByText(/No WhatsApp messages yet/)).toBeInTheDocument();
  });

  it('shows an error with retry', async () => {
    list.mockRejectedValueOnce({ message: 'boom' }).mockResolvedValueOnce([row({})]);
    const user = userEvent.setup();
    render(<WhatsAppPanel orderId="o1" />);
    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('boom')).toBeInTheDocument();
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /send whatsapp/i })).toBeInTheDocument();
  });

  it('compact variant uses full-width buttons and copies the message', async () => {
    list.mockResolvedValue([row({ audience: 'technician', event: 'assigned', recipient_name: 'Ali' })]);
    const user = userEvent.setup();
    const writeText = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
    render(<WhatsAppPanel orderId="o1" variant="compact" />);
    const link = await screen.findByRole('link', { name: /send whatsapp to ali/i });
    expect(link.className).toContain('w-full');
    await user.click(screen.getByRole('button', { name: 'Copy message' }));
    expect(writeText).toHaveBeenCalledWith('Hi Ahmad,\nJob X has been completed');
    expect(await screen.findByText('Copied to clipboard.')).toBeInTheDocument();
  });
});

describe('model', () => {
  it('keeps the latest per event+audience as current, older as earlier', () => {
    const r = splitNotifications([
      row({ id: 'a', audience: 'technician', event: 'assigned', created_at: '2026-12-01T00:00:00Z' }),
      row({ id: 'b', audience: 'technician', event: 'assigned', created_at: '2026-12-02T00:00:00Z' }),
      row({ id: 'c', audience: 'manager' }),
      row({ id: 'd', audience: 'customer' }),
    ]);
    expect(r.current.map((n) => n.id)).toEqual(['d', 'b', 'c']);
    expect(r.earlier.map((n) => n.id)).toEqual(['a']);
  });

  it('rebuilds a link when the stored one is missing', () => {
    expect(linkFor({ deep_link: null, recipient_phone: '0123456789', message: 'hi there' })).toBe(
      'https://wa.me/60123456789?text=hi%20there',
    );
    expect(linkFor({ deep_link: null, recipient_phone: null, message: 'x' })).toBeNull();
  });
});
