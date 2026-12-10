// Service completion form (Module 2). Submits everything in one atomic
// complete_job call; keeps a localStorage draft until that call succeeds.
import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { useActor } from '../../app/actor';
import { useToast } from '../../app/toast';
import { Button, Field, inputClass } from '../../app/ui';
import { formatRM, toSen } from '../../lib/money';
import {
  MAX_ATTACHMENTS,
  PAYMENT_METHODS,
  PAYMENT_METHOD_LABEL,
  type Order,
  type OrderDetail,
  type PaymentMethod,
} from '../../types/domain';
import { completeJob } from './api';
import {
  buildCompleteArgs,
  clearDraft,
  draftHasContent,
  effectivePaymentAmount,
  emptyDraft,
  liveFinalSen,
  loadDraft,
  saveDraft,
  validateCompletion,
  type CompletionDraft,
  type CompletionErrors,
} from './completion';
import { friendlyError } from './errors';
import { FilePickers, UploadRow } from './UploadList';
import { ACCEPT_ATTACHMENTS, ACCEPT_RECEIPT, checkFile, remainingSlots, selectFiles } from './uploads';
import { useUploadQueue } from './useUploadQueue';

export function CompletionForm({ detail, onCompleted }: { detail: OrderDetail; onCompleted: (o: Order) => void }) {
  const actor = useActor();
  const toast = useToast();
  const job = detail.order;
  const orderId = job.order_id;
  const quotedSen = toSen(job.quoted_price);
  const existingOnOrder = detail.attachments.filter((a) => a.kind !== 'receipt').length;

  const [initial] = useState(() => loadDraft(orderId));
  const [draft, setDraft] = useState<CompletionDraft>(() => initial ?? emptyDraft(orderId));
  const restored = initial !== null && draftHasContent(initial);
  const files = useUploadQueue(orderId, initial?.uploads ?? []);
  const receipt = useUploadQueue(orderId, initial?.receipt ? [initial.receipt] : [], true);
  const [rejections, setRejections] = useState<string[]>([]);
  const [errors, setErrors] = useState<CompletionErrors>({});
  const [submitting, setSubmitting] = useState(false);

  const finalSen = liveFinalSen(quotedSen, draft.extraCharges);
  const slots = remainingSlots(existingOnOrder, files.items.length);
  const used = existingOnOrder + files.items.length;

  // Persist the draft (text + finished uploads) on every change.
  const doneKey = JSON.stringify([files.done, receipt.done]);
  const toSave = useMemo<CompletionDraft>(
    () => ({ ...draft, uploads: files.done, receipt: receipt.done[0] ?? null }),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [draft, doneKey],
  );
  useEffect(() => {
    if (draftHasContent(toSave)) saveDraft(toSave);
  }, [toSave]);

  const set = <K extends keyof CompletionDraft>(k: K, v: CompletionDraft[K]) => {
    setDraft((d) => ({ ...d, [k]: v }));
    if (k in errors) setErrors((e) => ({ ...e, [k]: undefined }));
  };

  function onPickAttachments(picked: File[]) {
    const { accepted, rejected } = selectFiles(picked, slots);
    setRejections(rejected);
    if (rejected.length > 0) toast.error(rejected.length === 1 ? 'File not added' : `${rejected.length} files not added`, rejected[0]);
    if (accepted.length > 0) files.add(accepted);
  }

  function onPickReceipt(picked: File[]) {
    const f = picked[0];
    const c = checkFile(f, true);
    if (!c.ok) {
      toast.error('Receipt not added', c.reason);
      return;
    }
    receipt.items.forEach((r) => receipt.remove(r.id)); // one receipt only: replace
    receipt.add([f]);
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    const errs = validateCompletion(toSave, {
      uploadsBusy: files.busy || receipt.busy,
      uploadsFailed: files.failed || receipt.failed,
      finalSen,
    });
    setErrors(errs);
    const first = Object.values(errs).find(Boolean);
    if (first) {
      toast.error('Please check the form', first);
      return;
    }
    setSubmitting(true);
    try {
      const order = await completeJob(buildCompleteArgs(toSave, actor.name, finalSen));
      clearDraft(orderId);
      onCompleted(order);
    } catch (err) {
      const f = friendlyError(err);
      toast.error(f.title, f.message);
    } finally {
      setSubmitting(false);
    }
  }

  const paymentValue = effectivePaymentAmount(draft, finalSen);
  const errId = (k: keyof CompletionErrors) => (errors[k] ? `${k}-error` : undefined);

  return (
    <form onSubmit={onSubmit} noValidate className="space-y-5" aria-labelledby="complete-heading">
      <h2 id="complete-heading" className="text-lg font-semibold text-slate-900">Complete job</h2>
      {restored && (
        <p className="rounded-lg bg-sky-50 px-3 py-2 text-sm text-sky-900" role="status">
          Draft restored from this phone. It is cleared after you submit.
        </p>
      )}

      <dl className="grid grid-cols-2 gap-3 rounded-lg bg-slate-50 p-3 text-sm">
        <div className="col-span-2 min-w-0">
          <dt className="text-xs font-medium text-slate-500 uppercase">Order ID</dt>
          <dd className="font-mono break-all text-slate-900">{job.order_no}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium text-slate-500 uppercase">Technician</dt>
          <dd className="truncate text-slate-900">{actor.name}</dd>
        </div>
        <div className="min-w-0">
          <dt className="text-xs font-medium text-slate-500 uppercase">Timestamp</dt>
          <dd className="text-slate-900">Set by server on submit</dd>
        </div>
      </dl>

      <Field id="workDone" label="Work done" required error={errors.workDone}>
        <textarea
          id="workDone"
          rows={4}
          value={draft.workDone}
          onChange={(e) => set('workDone', e.target.value)}
          aria-invalid={Boolean(errors.workDone)}
          aria-describedby={errId('workDone')}
          placeholder="e.g. Cleaned filters and coil, topped up gas, tested cooling."
          className={`${inputClass} text-base`}
        />
      </Field>

      <div className="grid grid-cols-2 gap-3">
        <Field id="extraCharges" label="Extra charges (RM)" error={errors.extraCharges} hint="Leave empty if none">
          <input
            id="extraCharges"
            inputMode="decimal"
            autoComplete="off"
            value={draft.extraCharges}
            onChange={(e) => set('extraCharges', e.target.value)}
            aria-invalid={Boolean(errors.extraCharges)}
            aria-describedby={errId('extraCharges') ?? 'extraCharges-hint'}
            placeholder="0.00"
            className={`${inputClass} min-h-11 text-base`}
          />
        </Field>
        <div>
          <p className="mb-1 text-sm font-medium text-slate-800" id="final-label">Final amount</p>
          <p
            aria-labelledby="final-label"
            aria-live="polite"
            data-testid="final-amount"
            className="flex min-h-11 items-center rounded-md bg-emerald-50 px-3 text-lg font-semibold text-emerald-900"
          >
            {formatRM(finalSen)}
          </p>
          <p className="mt-1 text-xs text-slate-500">Quoted {formatRM(quotedSen)} + extra</p>
        </div>
      </div>

      <Field id="remarks" label="Remarks">
        <textarea
          id="remarks"
          rows={2}
          value={draft.remarks}
          onChange={(e) => set('remarks', e.target.value)}
          placeholder="Anything the office should know (optional)"
          className={`${inputClass} text-base`}
        />
      </Field>

      <section aria-labelledby="files-heading" className="space-y-2">
        <div className="flex items-baseline justify-between">
          <h3 id="files-heading" className="text-sm font-medium text-slate-800">Photos, videos, PDFs</h3>
          <span className={`text-sm font-medium ${slots === 0 ? 'text-amber-700' : 'text-slate-500'}`} data-testid="file-count">
            {used} / {MAX_ATTACHMENTS}
          </span>
        </div>
        {existingOnOrder > 0 && (
          <p className="text-xs text-slate-500">{existingOnOrder} already on this job (count toward the limit).</p>
        )}
        <FilePickers accept={ACCEPT_ATTACHMENTS} multiple disabled={slots === 0} onFiles={onPickAttachments} />
        {slots === 0 && <p className="text-xs font-medium text-amber-800">Limit reached: remove a file to add another.</p>}
        {rejections.length > 0 && (
          <div role="alert" className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm text-red-900">
            <p className="font-semibold">Not added:</p>
            <ul className="mt-1 list-disc pl-5">
              {rejections.map((r) => <li key={r}>{r}</li>)}
            </ul>
          </div>
        )}
        {files.items.length > 0 && (
          <ul className="space-y-2">
            {files.items.map((u) => (
              <UploadRow key={u.id} item={u} onRetry={() => files.retry(u.id)} onRemove={() => { files.remove(u.id); setRejections([]); }} />
            ))}
          </ul>
        )}
        {errors.uploads && <p className="text-xs font-medium text-red-700">{errors.uploads}</p>}
      </section>

      <section aria-labelledby="pay-heading" className="space-y-3 rounded-lg border border-slate-200 p-3">
        <label className="flex min-h-11 items-center gap-3">
          <input
            type="checkbox"
            checked={draft.paymentEnabled}
            onChange={(e) => set('paymentEnabled', e.target.checked)}
            className="h-5 w-5 accent-brand-600"
          />
          <span id="pay-heading" className="text-sm font-medium text-slate-800">Customer paid now (optional)</span>
        </label>
        {draft.paymentEnabled && (
          <>
            <Field id="paymentAmount" label="Amount received (RM)" required error={errors.paymentAmount}>
              <input
                id="paymentAmount"
                inputMode="decimal"
                autoComplete="off"
                value={paymentValue}
                onChange={(e) => setDraft((d) => ({ ...d, paymentAmount: e.target.value, paymentAmountTouched: true }))}
                aria-invalid={Boolean(errors.paymentAmount)}
                aria-describedby={errId('paymentAmount')}
                className={`${inputClass} min-h-11 text-base`}
              />
            </Field>
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-slate-800">
                Method<span className="text-red-600" aria-hidden> *</span>
              </legend>
              <div className="grid grid-cols-2 gap-2">
                {PAYMENT_METHODS.map((m: PaymentMethod) => (
                  <label
                    key={m}
                    className={`flex min-h-11 items-center gap-2 rounded-md border px-3 text-sm ${
                      draft.paymentMethod === m ? 'border-brand-500 bg-brand-50 font-semibold text-brand-800' : 'border-slate-300'
                    }`}
                  >
                    <input type="radio" name="paymentMethod" value={m} checked={draft.paymentMethod === m}
                      onChange={() => set('paymentMethod', m)} className="accent-brand-600" />
                    {PAYMENT_METHOD_LABEL[m]}
                  </label>
                ))}
              </div>
              {errors.paymentMethod && <p className="mt-1 text-xs font-medium text-red-700">{errors.paymentMethod}</p>}
            </fieldset>
            <div className="space-y-2">
              <p className="text-sm font-medium text-slate-800">Receipt photo (optional, not counted in the 6)</p>
              <FilePickers accept={ACCEPT_RECEIPT} multiple={false} onFiles={onPickReceipt}
                cameraLabel="Snap receipt" pickLabel={receipt.items.length ? 'Replace' : 'Choose'} />
              {receipt.items.length > 0 && (
                <ul>
                  {receipt.items.map((u) => (
                    <UploadRow key={u.id} item={u} onRetry={() => receipt.retry(u.id)} onRemove={() => receipt.remove(u.id)} />
                  ))}
                </ul>
              )}
            </div>
          </>
        )}
      </section>

      <p className="text-xs text-slate-500">Final amount is recalculated by the server.</p>

      <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:mx-0 sm:rounded-b-lg">
        <Button type="submit" busy={submitting} disabled={files.busy || receipt.busy} className="min-h-12 w-full text-base">
          {files.busy || receipt.busy ? 'Waiting for uploads…' : `Complete job · ${formatRM(finalSen)}`}
        </Button>
      </div>
    </form>
  );
}
