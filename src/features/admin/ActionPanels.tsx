// Inline forms for order actions. Each calls one RPC and reports DB errors as toasts.
import { useState, type FormEvent } from 'react';
import { useActor } from '../../app/actor';
import { useReferenceData } from '../../app/referenceData';
import { useToast } from '../../app/toast';
import { fieldAria } from '../../app/fieldAria';
import { Button, Field, inputClass } from '../../app/ui';
import { fromMytInputValue } from '../../lib/dates';
import { toAppError } from '../../lib/errors';
import type { JobRow } from '../../types/domain';
import { assignTechnician, rescheduleOrder, transitionOrder } from './api';

interface PanelProps {
  order: JobRow;
  onDone: () => void;
  onCancel: () => void;
}

function useRun(onDone: () => void) {
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  async function run(fn: () => Promise<unknown>, successTitle: string) {
    setBusy(true);
    try {
      await fn();
      toast.success(successTitle);
      onDone();
    } catch (e) {
      const ae = toAppError(e);
      toast.error(ae.title, ae.message);
    } finally {
      setBusy(false);
    }
  }
  return { busy, run };
}

const panel = 'mt-3 rounded-lg border border-slate-200 bg-slate-50 p-4';

export function AssignPanel({ order, onDone, onCancel }: PanelProps) {
  const actor = useActor();
  const ref = useReferenceData();
  const { busy, run } = useRun(onDone);
  const [techId, setTechId] = useState('');
  const [allBranches, setAllBranches] = useState(false);
  const [when, setWhen] = useState('');
  const [error, setError] = useState<string>();
  const isReassign = order.status === 'assigned';

  const options = ref.technicians.filter(
    (t) => t.active && t.id !== order.technician_id && (allBranches || t.branch_id === order.branch_id),
  );

  function submit(e: FormEvent) {
    e.preventDefault();
    if (!techId) {
      setError('Choose a technician');
      return;
    }
    const name = ref.technicianName(techId);
    void run(
      () => assignTechnician(order.order_id, techId, actor, when ? fromMytInputValue(when) : null),
      isReassign ? `Reassigned to ${name}` : `Assigned to ${name}`,
    );
  }

  return (
    <form onSubmit={submit} className={panel} aria-label={isReassign ? 'Reassign technician' : 'Assign technician'}>
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="assign-tech" label={isReassign ? 'New technician' : 'Technician'} required error={error}>
          <select {...fieldAria('assign-tech', error)} className={inputClass} value={techId}
            onChange={(e) => { setTechId(e.target.value); setError(undefined); }}>
            <option value="">Choose…</option>
            {options.map((t) => (
              <option key={t.id} value={t.id}>{t.name}{allBranches ? ` · ${ref.branchName(t.branch_id)}` : ''}</option>
            ))}
          </select>
          <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
            <input type="checkbox" className="h-4 w-4" checked={allBranches} onChange={(e) => setAllBranches(e.target.checked)} />
            Show technicians from all branches
          </label>
        </Field>
        <Field id="assign-when" label="Scheduled date & time (MYT)" hint="Optional. Leave empty to keep the current schedule.">
          <input {...fieldAria('assign-when', undefined, true)} type="datetime-local" className={inputClass} value={when}
            onChange={(e) => setWhen(e.target.value)} />
        </Field>
      </div>
      <div className="mt-4 flex gap-2">
        <Button type="submit" busy={busy}>{isReassign ? 'Reassign' : 'Assign'}</Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

export function ReschedulePanel({ order, onDone, onCancel }: PanelProps) {
  const actor = useActor();
  const { busy, run } = useRun(onDone);
  const [when, setWhen] = useState('');
  const [reason, setReason] = useState('');
  const [errors, setErrors] = useState<{ when?: string; reason?: string }>({});

  function submit(e: FormEvent) {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!when) errs.when = 'Choose the new date and time';
    if (reason.trim().length < 3) errs.reason = 'Give a short reason';
    setErrors(errs);
    if (errs.when || errs.reason) return;
    void run(() => rescheduleOrder(order.order_id, fromMytInputValue(when), reason.trim(), actor), 'Order rescheduled');
  }

  return (
    <form onSubmit={submit} className={panel} aria-label="Reschedule order">
      <div className="grid gap-4 md:grid-cols-2">
        <Field id="resched-when" label="New date & time (MYT)" required error={errors.when}>
          <input {...fieldAria('resched-when', errors.when)} type="datetime-local" className={inputClass} value={when}
            onChange={(e) => setWhen(e.target.value)} />
        </Field>
        <Field id="resched-reason" label="Reason" required error={errors.reason}>
          <input {...fieldAria('resched-reason', errors.reason)} className={inputClass} value={reason}
            placeholder="e.g. Customer not home" onChange={(e) => setReason(e.target.value)} />
        </Field>
      </div>
      <div className="mt-4 flex gap-2">
        <Button type="submit" busy={busy}>Reschedule</Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

export function ReviewPanel({ order, onDone, onCancel, suggestedNote }: PanelProps & {
  /** Supervisor alert text the manager can copy into the note when flagging. */
  suggestedNote?: string;
}) {
  const actor = useActor();
  const { busy, run } = useRun(onDone);
  const [flagged, setFlagged] = useState(false);
  const [note, setNote] = useState('');
  const [error, setError] = useState<string>();

  function submit(e: FormEvent) {
    e.preventDefault();
    if (flagged && note.trim() === '') {
      setError('Add a note explaining the issue');
      return;
    }
    void run(
      () => transitionOrder(order.order_id, 'reviewed', actor, { flagged, note: note.trim() }),
      flagged ? 'Marked reviewed (flagged)' : 'Marked reviewed',
    );
  }

  return (
    <form onSubmit={submit} className={panel} aria-label="Review job">
      <label className="flex items-center gap-2 text-sm text-slate-800">
        <input type="checkbox" className="h-4 w-4" checked={flagged} onChange={(e) => setFlagged(e.target.checked)} />
        Flag an issue with this job
      </label>
      {suggestedNote && (
        <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-slate-700">
          <span>The supervisor raised alerts on this job.</span>
          <button type="button" className="font-medium text-brand-700 underline hover:text-brand-800"
            onClick={() => { setFlagged(true); setNote(suggestedNote); setError(undefined); }}>
            Flag and use alerts as note
          </button>
        </div>
      )}
      <div className="mt-3">
        <Field id="review-note" label="Review note" required={flagged} error={error} hint="Optional unless flagged.">
          <textarea {...fieldAria('review-note', error, true)} rows={2} className={inputClass} value={note}
            onChange={(e) => { setNote(e.target.value); setError(undefined); }} />
        </Field>
      </div>
      <div className="mt-4 flex gap-2">
        <Button type="submit" busy={busy}>Mark reviewed</Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </form>
  );
}

export function ClosePanel({ order, onDone, onCancel }: PanelProps) {
  const actor = useActor();
  const { busy, run } = useRun(onDone);
  return (
    <div className={panel} role="group" aria-label="Close order">
      <p className="text-sm text-slate-800">Close {order.order_no}? Closed orders are final.</p>
      <div className="mt-3 flex gap-2">
        <Button busy={busy} onClick={() => void run(() => transitionOrder(order.order_id, 'closed', actor), 'Order closed')}>
          Close order
        </Button>
        <Button variant="ghost" onClick={onCancel} disabled={busy}>Cancel</Button>
      </div>
    </div>
  );
}
