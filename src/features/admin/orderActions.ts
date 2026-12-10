// Which order actions to show for a role + status. Display only: the DB
// (transition_order / reschedule_order) is the authority. Built on src/lib/status.ts.
import { canReschedule, canTransition } from '../../lib/status';
import type { ActorRole, OrderStatus } from '../../types/domain';

export type OrderAction = 'assign' | 'reassign' | 'reschedule' | 'review' | 'close';

export function orderActions(role: ActorRole, status: OrderStatus): OrderAction[] {
  const out: OrderAction[] = [];
  if (status === 'new' && canTransition(role, 'new', 'assigned')) out.push('assign');
  if (status === 'assigned' && canTransition(role, 'assigned', 'assigned')) out.push('reassign');
  if (canReschedule(role, status)) out.push('reschedule');
  if (status === 'job_done' && canTransition(role, 'job_done', 'reviewed')) out.push('review');
  if (status === 'reviewed' && canTransition(role, 'reviewed', 'closed')) out.push('close');
  return out;
}
