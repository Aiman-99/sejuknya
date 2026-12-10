import type { Notification } from '../../types/domain';

/** Most recent WhatsApp notification addressed to the technician, if any. */
export function latestTechnicianNotification(ns: readonly Notification[]): Notification | null {
  const tech = ns.filter((n) => n.audience === 'technician');
  if (tech.length === 0) return null;
  return [...tech].sort((a, b) => b.created_at.localeCompare(a.created_at))[0] ?? null;
}
