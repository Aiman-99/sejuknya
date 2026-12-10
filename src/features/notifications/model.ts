// Pure helpers for the notifications UI (unit-tested).
import { waLink } from '../../lib/whatsapp';
import type { Notification, NotificationAudience, NotificationStatus } from '../../types/domain';

export const AUDIENCE_ORDER: readonly NotificationAudience[] = ['customer', 'technician', 'manager'];

export const AUDIENCE_LABEL: Readonly<Record<NotificationAudience, string>> = {
  customer: 'Customer',
  technician: 'Technician',
  manager: 'Manager / accounts',
};

export const EVENT_LABEL: Readonly<Record<string, string>> = {
  assigned: 'Job assigned',
  job_done: 'Job completed',
};

export const STATUS_TEXT: Readonly<Record<NotificationStatus, string>> = {
  pending: 'Not sent yet',
  sent: 'Opened in WhatsApp',
  failed: 'Failed',
};

/**
 * Latest message per (event, audience) is "current"; older ones (e.g. the
 * message for a technician who was later replaced) are "earlier".
 * Current is ordered customer, technician, manager; then newest first.
 */
export function splitNotifications(ns: readonly Notification[]): { current: Notification[]; earlier: Notification[] } {
  const newestFirst = [...ns].sort((a, b) => b.created_at.localeCompare(a.created_at) || b.id.localeCompare(a.id));
  const seen = new Set<string>();
  const current: Notification[] = [];
  const earlier: Notification[] = [];
  for (const n of newestFirst) {
    const key = `${n.event}|${n.audience}`;
    if (seen.has(key)) earlier.push(n);
    else {
      seen.add(key);
      current.push(n);
    }
  }
  current.sort(
    (a, b) => AUDIENCE_ORDER.indexOf(a.audience) - AUDIENCE_ORDER.indexOf(b.audience) || b.created_at.localeCompare(a.created_at),
  );
  return { current, earlier };
}

/** Stored deep link, or one rebuilt from phone + message (works for old and new rows). */
export function linkFor(n: Pick<Notification, 'deep_link' | 'recipient_phone' | 'message'>): string | null {
  if (n.deep_link && n.deep_link.startsWith('https://wa.me/')) return n.deep_link;
  return waLink(n.recipient_phone, n.message);
}
