// Placeholder "Send WhatsApp to technician" link built from the notifications
// row the DB trigger writes on assignment. sejuk-notifications will refine this.
import type { Notification } from '../../types/domain';
import { latestTechnicianNotification } from './notifications';

export function WhatsAppTechLink({ notifications, hasTechnician }: {
  notifications: readonly Notification[];
  hasTechnician: boolean;
}) {
  const n = latestTechnicianNotification(notifications);
  if (!n?.deep_link) {
    return (
      <div>
        <button type="button" disabled aria-describedby="wa-tech-hint"
          className="inline-flex cursor-not-allowed items-center rounded-md bg-slate-200 px-3.5 py-2 text-sm font-medium text-slate-500">
          Send WhatsApp to technician
        </button>
        <p id="wa-tech-hint" className="mt-1 text-xs text-slate-500">
          {hasTechnician ? 'No WhatsApp message has been prepared for this assignment yet.' : 'Assign a technician first.'}
        </p>
      </div>
    );
  }
  return (
    <div>
      <a href={n.deep_link} target="_blank" rel="noopener noreferrer"
        className="inline-flex items-center gap-2 rounded-md bg-emerald-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-emerald-700">
        Send WhatsApp to {n.recipient_name ?? 'technician'}
        <span className="sr-only">(opens WhatsApp in a new tab)</span>
      </a>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-xs text-slate-500">Preview message</summary>
        <pre className="mt-1 rounded bg-slate-50 p-3 font-sans text-xs whitespace-pre-wrap text-slate-700">{n.message}</pre>
      </details>
    </div>
  );
}
