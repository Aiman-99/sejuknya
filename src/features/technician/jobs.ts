// Pure helpers for the technician job list and job detail (no React, no IO).
import { startOfMytDay } from '../../lib/dates';
import { availableTransitions, canCompleteJob, isCompleted } from '../../lib/status';
import type { JobRow, OrderStatus } from '../../types/domain';

export const OPEN_STATUSES: readonly OrderStatus[] = ['assigned', 'in_progress'];
export const RECENT_COMPLETED_STATUSES: readonly OrderStatus[] = ['job_done', 'reviewed', 'closed'];

export interface JobGroups {
  today: JobRow[];
  upcoming: JobRow[];
  /** Open jobs scheduled before today (overdue) or with no schedule. */
  other: JobRow[];
  completed: JobRow[];
}

const DAY_MS = 24 * 60 * 60 * 1000;
const time = (iso: string | null): number => (iso ? new Date(iso).getTime() : Number.POSITIVE_INFINITY);

/** In-progress jobs first, then by scheduled time (unscheduled last). */
function byPriority(a: JobRow, b: JobRow): number {
  const ip = Number(b.status === 'in_progress') - Number(a.status === 'in_progress');
  if (ip !== 0) return ip;
  return time(a.scheduled_at) - time(b.scheduled_at) || a.order_no.localeCompare(b.order_no);
}

export function groupJobs(rows: readonly JobRow[], now: Date = new Date()): JobGroups {
  const todayStart = startOfMytDay(now).getTime();
  const tomorrowStart = todayStart + DAY_MS;
  const g: JobGroups = { today: [], upcoming: [], other: [], completed: [] };
  for (const r of rows) {
    if (isCompleted(r.status)) {
      g.completed.push(r);
      continue;
    }
    if (!OPEN_STATUSES.includes(r.status)) continue;
    const t = r.scheduled_at ? new Date(r.scheduled_at).getTime() : null;
    if (t !== null && t >= todayStart && t < tomorrowStart) g.today.push(r);
    else if (t !== null && t >= tomorrowStart) g.upcoming.push(r);
    else g.other.push(r);
  }
  g.today.sort(byPriority);
  g.upcoming.sort(byPriority);
  g.other.sort(byPriority);
  g.completed.sort((a, b) => time(b.completed_at) - time(a.completed_at));
  return g;
}

export type JobMode =
  | 'start' // assigned: show Start job
  | 'complete' // in_progress: show completion form
  | 'done' // job_done / reviewed / closed: read-only summary
  | 'not_mine' // someone else's job
  | 'none'; // e.g. still `new`

/** Which primary action the job screen shows. Display only; the RPCs are the guard. */
export function jobMode(status: OrderStatus, isAssignee: boolean): JobMode {
  if (isCompleted(status)) return 'done';
  if (!isAssignee) return OPEN_STATUSES.includes(status) ? 'not_mine' : 'none';
  if (availableTransitions('technician', status, { isAssignee }).some((t) => t.to === 'in_progress')) return 'start';
  if (status === 'in_progress' && canCompleteJob('technician', status, { isAssignee })) return 'complete';
  return 'none';
}

/** Google Maps search link for a free-text address. */
export const mapsLink = (address: string): string =>
  `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`;

/** tel: link; stored phones are MSISDN digits (60…), so prefix '+'. */
export function telLink(phone: string): string {
  const digits = phone.replace(/[^\d+]/g, '');
  if (digits.startsWith('+')) return `tel:${digits}`;
  if (digits.startsWith('60')) return `tel:+${digits}`;
  return `tel:${digits}`;
}

/**
 * Glanceable area from a Malaysian address: locality + town around the postcode,
 * e.g. "No. 12, Jalan Sejuk 7/3, Seksyen 7, 40000 Shah Alam, Selangor" -> "Seksyen 7, Shah Alam".
 */
export function areaOf(address: string): string {
  const parts = address.split(',').map((p) => p.trim()).filter(Boolean);
  const i = parts.findIndex((p) => /^\d{5}\s+\S/.test(p));
  if (i < 0) return parts.slice(-2).join(', ') || address;
  const town = parts[i].replace(/^\d{5}\s+/, '');
  const locality = i > 0 ? parts[i - 1] : '';
  const useLocality = locality !== '' && !/^(no\.?|lot|jalan|\d|[a-z]-\d)/i.test(locality) && locality !== town;
  return useLocality ? `${locality}, ${town}` : town;
}
