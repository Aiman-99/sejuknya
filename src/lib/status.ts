// Read-only mirror of public.status_transitions (0002_workflow.sql).
// The database is the authority (transition_order enforces it); this file only
// decides which buttons the UI shows. Keep both in sync.
import type { ActorRole, OrderEventAction, OrderStatus } from '../types/domain';

export interface Transition {
  readonly from: OrderStatus;
  readonly to: OrderStatus;
  readonly role: ActorRole;
  readonly requiresAssignee: boolean;
  readonly action: OrderEventAction;
  readonly label: string;
}

export const TRANSITIONS: readonly Transition[] = [
  { from: 'new', to: 'assigned', role: 'admin', requiresAssignee: false, action: 'assign', label: 'Assign technician' },
  { from: 'assigned', to: 'assigned', role: 'admin', requiresAssignee: false, action: 'reassign', label: 'Reassign' },
  { from: 'assigned', to: 'in_progress', role: 'technician', requiresAssignee: true, action: 'start', label: 'Start job' },
  { from: 'in_progress', to: 'job_done', role: 'technician', requiresAssignee: true, action: 'complete', label: 'Complete job' },
  { from: 'job_done', to: 'reviewed', role: 'manager', requiresAssignee: false, action: 'review', label: 'Mark reviewed' },
  { from: 'reviewed', to: 'closed', role: 'manager', requiresAssignee: false, action: 'close', label: 'Close' },
];

export const STATUS_ORDER: readonly OrderStatus[] = ['new', 'assigned', 'in_progress', 'job_done', 'reviewed', 'closed'];

export const STATUS_LABEL: Readonly<Record<OrderStatus, string>> = {
  new: 'New',
  assigned: 'Assigned',
  in_progress: 'In progress',
  job_done: 'Job done',
  reviewed: 'Reviewed',
  closed: 'Closed',
};

/** Statuses that count as "completed" in KPIs (completed_at is set). */
export const COMPLETED_STATUSES: readonly OrderStatus[] = ['job_done', 'reviewed', 'closed'];
export const isCompleted = (s: OrderStatus): boolean => COMPLETED_STATUSES.includes(s);

/** Statuses an admin may reschedule (any before job_done). */
export const RESCHEDULABLE_STATUSES: readonly OrderStatus[] = ['new', 'assigned', 'in_progress'];

export interface TransitionContext {
  /** True when the current user is the order's assigned technician. */
  isAssignee?: boolean;
}

export function findTransition(from: OrderStatus, to: OrderStatus): Transition | undefined {
  return TRANSITIONS.find((t) => t.from === from && t.to === to);
}

export function canTransition(
  role: ActorRole,
  from: OrderStatus,
  to: OrderStatus,
  ctx: TransitionContext = {},
): boolean {
  const t = findTransition(from, to);
  if (!t || t.role !== role) return false;
  return !t.requiresAssignee || ctx.isAssignee === true;
}

/** Transitions the given user may perform from `status` (for rendering buttons). */
export function availableTransitions(
  role: ActorRole,
  status: OrderStatus,
  ctx: TransitionContext = {},
): Transition[] {
  return TRANSITIONS.filter((t) => t.from === status && canTransition(role, t.from, t.to, ctx));
}

/**
 * complete_job() also accepts `assigned` (it starts the job implicitly), so the
 * technician can finish in one step.
 */
export function canCompleteJob(role: ActorRole, status: OrderStatus, ctx: TransitionContext = {}): boolean {
  return role === 'technician' && ctx.isAssignee === true && (status === 'assigned' || status === 'in_progress');
}

export function canReschedule(role: ActorRole, status: OrderStatus): boolean {
  return role === 'admin' && RESCHEDULABLE_STATUSES.includes(status);
}
