// Data access for the technician portal. Reads use v_jobs / get_order; every
// write goes through an RPC (transition_order, complete_job).
import { actorArgs, type Actor } from '../../app/actor';
import { supabase } from '../../lib/supabase';
import type {
  CompleteJobArgs,
  JobRow,
  Order,
  OrderDetail,
  TransitionOrderArgs,
  Uuid,
} from '../../types/domain';
import { OPEN_STATUSES, RECENT_COMPLETED_STATUSES } from './jobs';

const RECENT_DAYS = 7;
const RECENT_LIMIT = 15;

/** Open jobs (assigned / in progress) plus jobs completed in the last 7 days. */
export async function listMyJobs(technicianId: Uuid): Promise<JobRow[]> {
  const since = new Date(Date.now() - RECENT_DAYS * 24 * 60 * 60 * 1000).toISOString();
  const [open, done] = await Promise.all([
    supabase
      .from('v_jobs')
      .select('*')
      .eq('technician_id', technicianId)
      .in('status', [...OPEN_STATUSES])
      .order('scheduled_at', { ascending: true, nullsFirst: false })
      .limit(100),
    supabase
      .from('v_jobs')
      .select('*')
      .eq('technician_id', technicianId)
      .in('status', [...RECENT_COMPLETED_STATUSES])
      .gte('completed_at', since)
      .order('completed_at', { ascending: false })
      .limit(RECENT_LIMIT),
  ]);
  if (open.error) throw open.error;
  if (done.error) throw done.error;
  return [...((open.data ?? []) as JobRow[]), ...((done.data ?? []) as JobRow[])];
}

export async function getJob(orderNo: string): Promise<OrderDetail | null> {
  const { data, error } = await supabase.rpc('get_order', { p_order_no: orderNo });
  if (error) throw error;
  return (data as OrderDetail | null) ?? null;
}

export async function startJob(orderId: Uuid, actor: Actor): Promise<Order> {
  const args: TransitionOrderArgs = { p_order_id: orderId, p_to_status: 'in_progress', ...actorArgs(actor), p_payload: {} };
  const { data, error } = await supabase.rpc('transition_order', args);
  if (error) throw error;
  return data as Order;
}

/** Atomic: report + attachments + optional payment + status job_done. */
export async function completeJob(args: CompleteJobArgs): Promise<Order> {
  const { data, error } = await supabase.rpc('complete_job', args);
  if (error) throw error;
  return data as Order;
}
