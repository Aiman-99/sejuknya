// Data access for the admin/manager order screens. Writes go through RPCs only.
import { actorArgs, type Actor } from '../../app/actor';
import { supabase } from '../../lib/supabase';
import { alertsForJobRow } from '../supervisor/rules';
import {
  STORAGE_BUCKET,
  type AssignTechnicianArgs,
  type CreateOrderArgs,
  type JobRow,
  type Order,
  type OrderDetail,
  type OrderStatus,
  type RescheduleOrderArgs,
  type TransitionOrderArgs,
  type Uuid,
} from '../../types/domain';

export const PAGE_SIZE = 25;

export interface OrderListFilters {
  statuses: OrderStatus[];
  branchId: Uuid | null;
  technicianId: Uuid | null;
  search: string;
  page: number; // 0-based
}

/** Keep only characters that are safe inside a PostgREST or=() filter value. */
export function sanitizeSearch(q: string): string {
  return q.replace(/[^\p{L}\p{N}\s\-.@'/]/gu, '').replace(/\s+/g, ' ').trim().slice(0, 60);
}

export async function listOrders(f: OrderListFilters, pageSize = PAGE_SIZE): Promise<{ rows: JobRow[]; total: number }> {
  let q = supabase.from('v_jobs').select('*', { count: 'exact' });
  if (f.statuses.length > 0) q = q.in('status', f.statuses);
  if (f.branchId) q = q.eq('branch_id', f.branchId);
  if (f.technicianId) q = q.eq('technician_id', f.technicianId);
  const s = sanitizeSearch(f.search);
  if (s) q = q.or(`order_no.ilike."%${s}%",customer_name.ilike."%${s}%"`);
  const from = f.page * pageSize;
  const { data, error, count } = await q
    .order('created_at', { ascending: false })
    .order('order_no', { ascending: false })
    .range(from, from + pageSize - 1);
  if (error) throw error;
  return { rows: (data ?? []) as JobRow[], total: count ?? 0 };
}

/** Rows scanned for the "Flagged only" filter (supervisor rules run in the browser). */
export const FLAGGED_SCAN_LIMIT = 200;

/**
 * "Flagged only": fetch up to FLAGGED_SCAN_LIMIT newest rows with the same
 * filters, keep those with supervisor alerts, then page in the browser.
 */
export async function listFlaggedOrders(
  f: OrderListFilters,
): Promise<{ rows: JobRow[]; total: number; scanned: number; scanTotal: number }> {
  const all = await listOrders({ ...f, page: 0 }, FLAGGED_SCAN_LIMIT);
  const flagged = all.rows.filter((r) => alertsForJobRow(r).length > 0);
  const from = f.page * PAGE_SIZE;
  return { rows: flagged.slice(from, from + PAGE_SIZE), total: flagged.length, scanned: all.rows.length, scanTotal: all.total };
}

export async function getOrderDetail(orderNoOrId: string): Promise<OrderDetail | null> {
  const { data, error } = await supabase.rpc('get_order', { p_order_no: orderNoOrId });
  if (error) throw error;
  return (data as OrderDetail | null) ?? null;
}

export async function createOrder(args: Omit<CreateOrderArgs, 'p_actor_role' | 'p_actor_name'>, actor: Actor): Promise<Order> {
  const full: CreateOrderArgs = { ...actorArgs(actor), ...args };
  const { data, error } = await supabase.rpc('create_order', full);
  if (error) throw error;
  return data as Order;
}

export async function assignTechnician(
  orderId: Uuid,
  technicianId: Uuid,
  actor: Actor,
  scheduledAt: string | null = null,
): Promise<Order> {
  const args: AssignTechnicianArgs = { p_order_id: orderId, p_technician_id: technicianId, ...actorArgs(actor), p_scheduled_at: scheduledAt };
  const { data, error } = await supabase.rpc('assign_technician', args);
  if (error) throw error;
  return data as Order;
}

export async function rescheduleOrder(orderId: Uuid, newAt: string, reason: string, actor: Actor): Promise<Order> {
  const args: RescheduleOrderArgs = { p_order_id: orderId, p_new_at: newAt, p_reason: reason, ...actorArgs(actor) };
  const { data, error } = await supabase.rpc('reschedule_order', args);
  if (error) throw error;
  return data as Order;
}

export async function transitionOrder(
  orderId: Uuid,
  to: OrderStatus,
  actor: Actor,
  payload: Record<string, unknown> = {},
): Promise<Order> {
  const args: TransitionOrderArgs = { p_order_id: orderId, p_to_status: to, ...actorArgs(actor), p_payload: payload };
  const { data, error } = await supabase.rpc('transition_order', args);
  if (error) throw error;
  return data as Order;
}

/** Signed URLs for attachment paths; missing files map to null (seed paths are placeholders). */
export async function signAttachmentUrls(paths: string[]): Promise<Record<string, string | null>> {
  const out: Record<string, string | null> = Object.fromEntries(paths.map((p) => [p, null]));
  if (paths.length === 0) return out;
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).createSignedUrls(paths, 60 * 10);
  if (error || !data) return out;
  for (const item of data) {
    if (item.path && item.signedUrl && !item.error) out[item.path] = item.signedUrl;
  }
  return out;
}
