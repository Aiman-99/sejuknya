import { useReferenceData } from '../../app/referenceData';
import { formatMyt } from '../../lib/dates';
import { STATUS_LABEL } from '../../lib/status';
import type { OrderEvent, OrderEventAction } from '../../types/domain';
import { ROLE_LABEL } from '../../app/actor';

const ACTION_LABEL: Record<OrderEventAction, string> = {
  create: 'Order created',
  assign: 'Technician assigned',
  reassign: 'Technician reassigned',
  start: 'Job started',
  complete: 'Job completed',
  review: 'Reviewed',
  close: 'Closed',
  reschedule: 'Rescheduled',
  attach: 'Attachment added',
  payment: 'Payment recorded',
};

const str = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

function details(e: OrderEvent, techName: (id: string) => string): string[] {
  const p = e.payload ?? {};
  const out: string[] = [];
  const tech = str(p.technician_id);
  const prev = str(p.previous_technician_id);
  if (tech) out.push(prev ? `${techName(prev)} → ${techName(tech)}` : `To ${techName(tech)}`);
  if (e.action === 'reschedule') {
    out.push(`${formatMyt(str(p.old_at))} → ${formatMyt(str(p.new_at))}`);
    if (str(p.reason)) out.push(`Reason: ${str(p.reason)}`);
  }
  if (e.action === 'review') {
    if (p.flagged === true) out.push('Flagged for follow-up');
    if (str(p.note)) out.push(`Note: ${str(p.note)}`);
  }
  return out;
}

export function Timeline({ events }: { events: readonly OrderEvent[] }) {
  const ref = useReferenceData();
  if (events.length === 0) return <p className="text-sm text-slate-500">No events recorded.</p>;
  return (
    <ol className="relative space-y-4 border-l border-slate-200 pl-5">
      {events.map((e) => (
        <li key={e.id} className="relative">
          <span aria-hidden className="absolute top-1.5 -left-[25px] h-2.5 w-2.5 rounded-full border-2 border-white bg-brand-500 ring-1 ring-brand-300" />
          <div className="flex flex-wrap items-baseline justify-between gap-x-3">
            <p className="text-sm font-medium text-slate-900">
              {ACTION_LABEL[e.action] ?? e.action}
              {e.from_status !== e.to_status && e.to_status && (
                <span className="ml-2 text-xs font-normal text-slate-500">
                  {e.from_status ? STATUS_LABEL[e.from_status] : 'Start'} → {STATUS_LABEL[e.to_status]}
                </span>
              )}
            </p>
            <time dateTime={e.at} className="text-xs text-slate-500">{formatMyt(e.at)}</time>
          </div>
          <p className="text-xs text-slate-600">
            by {e.actor_name.replace(/\s*\((Admin|Manager|Technician)\)$/, '')} <span className="text-slate-400">({ROLE_LABEL[e.actor_role] ?? e.actor_role})</span>
          </p>
          {details(e, (id) => ref.technicianName(id)).map((d) => (
            <p key={d} className="text-xs text-slate-600">{d}</p>
          ))}
        </li>
      ))}
    </ol>
  );
}
