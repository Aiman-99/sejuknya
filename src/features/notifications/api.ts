// Data access for notifications. Reads the log table; the only write is the
// mark_notification RPC (rows themselves are created by DB triggers).
import { supabase } from '../../lib/supabase';
import type {
  MarkNotificationArgs,
  Notification,
  NotificationAudience,
  NotificationStatus,
  OrderStatus,
  Uuid,
} from '../../types/domain';

export async function listOrderNotifications(
  orderId: Uuid,
  audiences?: readonly NotificationAudience[],
): Promise<Notification[]> {
  let q = supabase.from('notifications').select('*').eq('order_id', orderId);
  if (audiences && audiences.length > 0) q = q.in('audience', [...audiences]);
  const { data, error } = await q.order('created_at', { ascending: true }).order('id', { ascending: true });
  if (error) throw error;
  return (data ?? []) as Notification[];
}

export async function markNotification(id: Uuid, status: NotificationStatus = 'sent'): Promise<Notification> {
  const args: MarkNotificationArgs = { p_notification_id: id, p_status: status };
  const { data, error } = await supabase.rpc('mark_notification', args);
  if (error) throw error;
  return data as Notification;
}

export interface ManagerInboxItem {
  id: Uuid;
  order_id: Uuid;
  created_at: string;
  message: string;
  order_no: string | null;
  customer_name: string | null;
  technician_name: string | null;
  order_status: OrderStatus | null;
}

interface InboxRow {
  id: Uuid;
  order_id: Uuid;
  created_at: string;
  message: string;
  orders: { order_no: string; customer_name: string; status: OrderStatus; technicians: { name: string } | null } | null;
}

/** Pending job_done notifications for the manager audience (newest first). */
export async function listManagerInbox(limit = 20): Promise<{ items: ManagerInboxItem[]; total: number }> {
  const { data, error, count } = await supabase
    .from('notifications')
    .select('id, order_id, created_at, message, orders(order_no, customer_name, status, technicians(name))', { count: 'exact' })
    .eq('audience', 'manager')
    .eq('event', 'job_done')
    .eq('status', 'pending')
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) throw error;
  const rows = (data ?? []) as unknown as InboxRow[];
  return {
    total: count ?? rows.length,
    items: rows.map((r) => ({
      id: r.id,
      order_id: r.order_id,
      created_at: r.created_at,
      message: r.message,
      order_no: r.orders?.order_no ?? null,
      customer_name: r.orders?.customer_name ?? null,
      technician_name: r.orders?.technicians?.name ?? technicianFromMessage(r.message),
      order_status: r.orders?.status ?? null,
    })),
  };
}

/** Fallback: "Technician: Ali" (0005 text) or "completed by Ali at" (0002 text). */
export function technicianFromMessage(message: string): string | null {
  const m = /^Technician: (.+)$/m.exec(message) ?? / completed by (.+?) at /.exec(message);
  return m && m[1].trim() !== '-' ? m[1].trim() : null;
}
