// "Upload job sheet (AI)" panel for the Admin Create Order page.
// Reads a photo/PDF through /api/ai/extract and hands the values to the form.
// Nothing is saved here: the admin checks the fields and clicks Create.
import { useEffect, useRef, useState, type ChangeEvent } from 'react';
import { Button, Spinner } from '../../app/ui';
import type { OrderFormValues } from '../admin/orderForm';
import { ACCEPT_JOB_SHEET, extractJobSheet, JOB_SHEET_SAMPLES, loadSample, prepareJobSheet } from './extractApi';
import type { Confidence } from './extractContract';
import { planPrefill, PREFILL_LABEL, type AiMarks, type PrefillConflict } from './prefill';

type State =
  | { kind: 'idle' }
  | { kind: 'reading'; fileName: string }
  | { kind: 'error'; title: string; message: string; retry: File | null }
  | { kind: 'done'; fileName: string; filled: number; notes: string[]; conflicts: PrefillConflict[]; pending: Partial<OrderFormValues>; pendingMarks: AiMarks };

export function JobSheetUpload({ values, onApply }: {
  values: OrderFormValues;
  /** Merge these values into the form and mark them as AI-filled. */
  onApply: (patch: Partial<OrderFormValues>, marks: AiMarks) => void;
}) {
  const [state, setState] = useState<State>({ kind: 'idle' });
  const inputRef = useRef<HTMLInputElement>(null);
  // Latest form values: the admin may keep typing while the sheet is being read.
  const valuesRef = useRef(values);
  useEffect(() => {
    valuesRef.current = values;
  }, [values]);
  const busy = state.kind === 'reading';

  async function read(file: File) {
    setState({ kind: 'reading', fileName: file.name });
    const prep = await prepareJobSheet(file);
    if (!prep.ok) return setState({ kind: 'error', title: 'Cannot use this file', message: prep.message, retry: null });
    const res = await extractJobSheet(prep.file, prep.mime);
    if (!res.ok) {
      const e = res.error;
      const title =
        e.error === 'busy' ? 'AI is busy' : e.error === 'unreadable' ? "Couldn't read the job sheet" : e.error === 'too_large' ? 'File too large' : 'Could not read the job sheet';
      const wait = e.error === 'busy' && e.retryAfterSec ? ` (about ${e.retryAfterSec} s)` : '';
      return setState({ kind: 'error', title, message: `${e.message}${wait} You can still fill in the form by hand.`, retry: e.error === 'busy' || e.error === 'upstream' || e.error === 'timeout' ? file : null });
    }
    const plan = planPrefill(valuesRef.current, res.data);
    const marks: AiMarks = {};
    for (const k of Object.keys(plan.apply) as (keyof OrderFormValues)[]) {
      const conf = plan.confidence[k];
      if (conf) marks[k] = conf;
    }
    onApply(plan.apply, marks);
    const pending: Partial<OrderFormValues> = {};
    const pendingMarks: AiMarks = {};
    for (const c of plan.conflicts) {
      (pending as Record<string, string>)[c.field] = c.proposed;
      pendingMarks[c.field] = plan.confidence[c.field] ?? 'low';
    }
    setState({
      kind: 'done',
      fileName: file.name,
      filled: Object.keys(plan.apply).length,
      notes: plan.notes,
      conflicts: plan.conflicts,
      pending,
      pendingMarks,
    });
  }

  function onPick(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (file) void read(file);
  }

  async function trySample(file: string, mime: string) {
    try {
      await read(await loadSample(file, mime));
    } catch (e) {
      setState({ kind: 'error', title: 'Could not load the sample', message: e instanceof Error ? e.message : String(e), retry: null });
    }
  }

  function resolveConflicts(overwrite: boolean) {
    if (state.kind !== 'done') return;
    if (overwrite) onApply(state.pending, state.pendingMarks);
    setState({ ...state, filled: state.filled + (overwrite ? state.conflicts.length : 0), conflicts: [], pending: {}, pendingMarks: {} });
  }

  return (
    <section aria-labelledby="jobsheet-title" className="mb-5 rounded-lg border border-dashed border-brand-300 bg-brand-50/60 px-4 py-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <h2 id="jobsheet-title" className="text-sm font-semibold text-slate-900">Upload job sheet (AI)</h2>
          <p className="mt-0.5 text-xs text-slate-600">
            Photo or PDF of a job sheet. AI fills in the form below; you check it and click Create. Nothing is saved until then. Demo runs on a free AI tier: use fictional documents only.
          </p>
        </div>
        <Button variant="secondary" disabled={busy} onClick={() => inputRef.current?.click()}>
          {state.kind === 'done' ? 'Upload another' : 'Upload job sheet'}
        </Button>
        <input
          ref={inputRef}
          type="file"
          accept={ACCEPT_JOB_SHEET}
          capture="environment"
          className="sr-only"
          tabIndex={-1}
          aria-label="Job sheet photo or PDF"
          onChange={onPick}
        />
      </div>

      <div aria-live="polite" className="mt-3 empty:hidden">
        {state.kind === 'reading' && <Spinner label={`Reading job sheet… (${state.fileName})`} />}

        {state.kind === 'error' && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
            <p className="font-medium">{state.title}</p>
            <p className="mt-0.5">{state.message}</p>
            {state.retry && (
              <Button variant="secondary" className="mt-2" onClick={() => state.retry && void read(state.retry)}>
                Try again
              </Button>
            )}
          </div>
        )}

        {state.kind === 'done' && (
          <div className="space-y-2 text-sm">
            <p className="text-slate-800">
              <span className="font-medium">Prefilled from {state.fileName}</span>
              {' · '}
              {state.filled} field{state.filled === 1 ? '' : 's'} filled. Check the fields marked <AiBadge confidence="high" /> before you create the order.
            </p>
            {state.notes.length > 0 && (
              <div className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                <p className="font-medium">AI notes</p>
                <ul className="mt-0.5 list-disc pl-5">
                  {state.notes.map((n, i) => <li key={i}>{n}</li>)}
                </ul>
              </div>
            )}
            {state.conflicts.length > 0 && (
              <div role="group" aria-label="Fields you already filled" className="rounded-md border border-slate-300 bg-white px-3 py-2">
                <p className="font-medium text-slate-900">The job sheet differs from {state.conflicts.length} field{state.conflicts.length === 1 ? '' : 's'} you already filled:</p>
                <ul className="mt-1 space-y-0.5 text-slate-700">
                  {state.conflicts.map((c) => (
                    <li key={c.field}>
                      <span className="font-medium">{PREFILL_LABEL[c.field] ?? c.field}:</span> “{c.current}” → “{c.proposed}”
                    </li>
                  ))}
                </ul>
                <div className="mt-2 flex flex-wrap gap-2">
                  <Button onClick={() => resolveConflicts(true)}>Use job sheet values</Button>
                  <Button variant="secondary" onClick={() => resolveConflicts(false)}>Keep mine</Button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-600">
        <span>Try a sample job sheet (fictional):</span>
        {JOB_SHEET_SAMPLES.map((s) => (
          <span key={s.file} className="inline-flex items-center gap-1">
            <button
              type="button"
              disabled={busy}
              onClick={() => void trySample(s.file, s.mime)}
              className="tap inline-flex items-center rounded px-1 font-medium text-brand-700 hover:underline disabled:text-slate-400"
            >
              {s.label}
            </button>
            <a href={`/samples/${s.file}`} download className="tap inline-flex items-center px-1 text-slate-500 hover:underline" aria-label={`Download ${s.label} sample`}>
              ↓
            </a>
          </span>
        ))}
      </div>
    </section>
  );
}

/** "AI · check" (high) or amber "AI · please verify" (low). */
export function AiBadge({ confidence, id }: { confidence: Confidence; id?: string }) {
  return confidence === 'high' ? (
    <span id={id} className="inline-flex items-center rounded-full bg-brand-100 px-2 py-0.5 text-[11px] font-medium text-brand-800 ring-1 ring-brand-300 ring-inset">
      AI · check
    </span>
  ) : (
    <span id={id} className="inline-flex items-center rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 ring-1 ring-amber-400 ring-inset">
      AI · please verify
    </span>
  );
}
