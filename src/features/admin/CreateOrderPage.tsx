import { useMemo, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, useNavigate } from 'react-router';
import { useActor } from '../../app/actor';
import { useReferenceData } from '../../app/referenceData';
import { useToast } from '../../app/toast';
import { fieldAria } from '../../app/fieldAria';
import { Button, Card, ErrorState, Field, inputClass, LoadingState, PageHeader } from '../../app/ui';
import { toAppError } from '../../lib/errors';
import { formatRM, parseRMInput } from '../../lib/money';
import { normalizeMyPhone } from '../../lib/phone';
import { SERVICE_TYPE_LABEL, SERVICE_TYPES, type ServiceType } from '../../types/domain';
import { AiBadge, JobSheetUpload } from '../ai/JobSheetUpload';
import { aiInputClass, type AiMarks } from '../ai/prefill';
import { createOrder } from './api';
import {
  EMPTY_ORDER_FORM,
  toCreateOrderArgs,
  validateOrderForm,
  type OrderFormErrors,
  type OrderFormField,
  type OrderFormValues,
} from './orderForm';

const FIELD_ORDER: OrderFormField[] = [
  'customerName', 'customerPhone', 'address', 'serviceType', 'problemDescription',
  'quotedPrice', 'branchId', 'technicianId', 'scheduledAt', 'adminNotes',
];

export function CreateOrderPage() {
  const actor = useActor();
  const ref = useReferenceData();
  const toast = useToast();
  const navigate = useNavigate();
  const formRef = useRef<HTMLFormElement>(null);

  const [values, setValues] = useState<OrderFormValues>(EMPTY_ORDER_FORM);
  const [errors, setErrors] = useState<OrderFormErrors>({});
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [allBranches, setAllBranches] = useState(false);
  /** Fields filled from an uploaded job sheet (AI) that the admin has not edited yet. */
  const [aiMarks, setAiMarks] = useState<AiMarks>({});

  const techOptions = useMemo(
    () =>
      ref.technicians.filter((t) => t.active && (allBranches || !values.branchId || t.branch_id === values.branchId)),
    [ref.technicians, allBranches, values.branchId],
  );

  function set<K extends OrderFormField>(key: K, value: OrderFormValues[K]) {
    const next = { ...values, [key]: value };
    // Picking a technician fills an empty branch; changing branch clears a tech from another branch.
    if (key === 'technicianId' && value && !next.branchId) {
      next.branchId = ref.technicians.find((t) => t.id === value)?.branch_id ?? '';
    }
    if (key === 'branchId' && !allBranches && next.technicianId) {
      const t = ref.technicians.find((x) => x.id === next.technicianId);
      if (t && t.branch_id !== value) next.technicianId = '';
    }
    setValues(next);
    if (aiMarks[key]) setAiMarks(({ [key]: _edited, ...rest }) => rest);
    if (submitted) {
      const r = validateOrderForm(next);
      setErrors(r.ok ? {} : r.errors);
    }
  }

  /** From the job-sheet upload: merge AI values (functional, so typing during the read is kept). */
  function applyPrefill(patch: Partial<OrderFormValues>, marks: AiMarks) {
    setValues((v) => ({ ...v, ...patch }));
    setAiMarks((m) => ({ ...m, ...marks }));
    // Re-validated on submit; drop stale errors for the fields just filled.
    setErrors((e) => Object.fromEntries(Object.entries(e).filter(([k]) => !(k in patch))));
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setSubmitted(true);
    const r = validateOrderForm(values);
    if (!r.ok) {
      setErrors(r.errors);
      const first = FIELD_ORDER.find((f) => r.errors[f]);
      if (first) formRef.current?.querySelector<HTMLElement>(`#f-${first}`)?.focus();
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const order = await createOrder(toCreateOrderArgs(r.data), actor);
      toast.success(`Order ${order.order_no} created`, order.status === 'assigned' ? 'Technician assigned.' : undefined);
      navigate(`/admin/orders/${encodeURIComponent(order.order_no)}/summary`);
    } catch (err) {
      const ae = toAppError(err);
      toast.error(ae.title, ae.message);
      setBusy(false);
    }
  }

  if (ref.status === 'loading' && ref.branches.length === 0) return <LoadingState label="Loading branches and technicians…" />;
  if (ref.status === 'error') return <ErrorState message={ref.error} onRetry={ref.reload} />;

  const priceSen = parseRMInput(values.quotedPrice);
  const phoneNorm = values.customerPhone ? normalizeMyPhone(values.customerPhone) : null;
  const inp = (id: OrderFormField, hint = false) => {
    const a = fieldAria(`f-${id}`, errors[id], hint);
    if (!aiMarks[id]) return a;
    return { ...a, 'aria-describedby': [a['aria-describedby'], `f-${id}-ai`].filter(Boolean).join(' ') };
  };
  const cls = (id: OrderFormField, extra = '') => `${inputClass} ${aiInputClass(aiMarks[id])} ${extra}`.trim();
  /** Wraps a Field and shows the "AI · check" / "AI · please verify" badge on its label row. */
  const ai = (id: OrderFormField, field: ReactNode) => (
    <div className="relative">
      {aiMarks[id] && (
        <span className="absolute top-0 right-0">
          <AiBadge confidence={aiMarks[id]} id={`f-${id}-ai`} />
        </span>
      )}
      {field}
    </div>
  );

  return (
    <div className="mx-auto max-w-4xl">
      <PageHeader
        title="New service order"
        subtitle="Order No is generated automatically when you save."
        actions={<Link to="/admin" className="tap inline-flex items-center text-sm font-medium text-brand-700 hover:underline">Back to orders</Link>}
      />
      <JobSheetUpload values={values} onApply={applyPrefill} />
      <form ref={formRef} noValidate onSubmit={onSubmit} className="space-y-5" aria-label="Create order">
        {submitted && Object.keys(errors).length > 0 && (
          <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-900">
            Please fix {Object.keys(errors).length} field{Object.keys(errors).length > 1 ? 's' : ''} below.
          </div>
        )}

        <Card title="Customer">
          <div className="grid gap-4 md:grid-cols-2">
            {ai('customerName', <Field id="f-customerName" label="Customer name" required error={errors.customerName}>
              <input {...inp('customerName')} className={cls('customerName')} autoComplete="off" value={values.customerName}
                onChange={(e) => set('customerName', e.target.value)} />
            </Field>)}
            {ai('customerPhone', <Field id="f-customerPhone" label="Phone (WhatsApp)" required error={errors.customerPhone}
              hint={phoneNorm ? `Saved as ${phoneNorm}` : 'Malaysian mobile, e.g. 012-345 6789'}>
              <input {...inp('customerPhone', true)} type="tel" inputMode="tel" className={cls('customerPhone')} autoComplete="off"
                value={values.customerPhone} onChange={(e) => set('customerPhone', e.target.value)} />
            </Field>)}
            <div className="md:col-span-2">
              {ai('address', <Field id="f-address" label="Service address" required error={errors.address}>
                <textarea {...inp('address')} rows={2} className={cls('address')} value={values.address}
                  onChange={(e) => set('address', e.target.value)} />
              </Field>)}
            </div>
          </div>
        </Card>

        <Card title="Job">
          <div className="grid gap-4 md:grid-cols-2">
            {ai('serviceType', <Field id="f-serviceType" label="Service type" required error={errors.serviceType}>
              <select {...inp('serviceType')} className={cls('serviceType')} value={values.serviceType}
                onChange={(e) => set('serviceType', e.target.value as ServiceType | '')}>
                <option value="">Choose…</option>
                {SERVICE_TYPES.map((s) => <option key={s} value={s}>{SERVICE_TYPE_LABEL[s]}</option>)}
              </select>
            </Field>)}
            {ai('quotedPrice', <Field id="f-quotedPrice" label="Quoted price (RM)" required error={errors.quotedPrice}
              hint={priceSen !== null ? formatRM(priceSen) : 'e.g. 150 or 150.50'}>
              <div className="relative">
                <span aria-hidden className="pointer-events-none absolute inset-y-0 left-3 flex items-center text-sm text-slate-500">RM</span>
                <input {...inp('quotedPrice', true)} inputMode="decimal" className={cls('quotedPrice', 'pl-10')} autoComplete="off"
                  value={values.quotedPrice} onChange={(e) => set('quotedPrice', e.target.value)} />
              </div>
            </Field>)}
            <div className="md:col-span-2">
              {ai('problemDescription', <Field id="f-problemDescription" label="Problem description" required error={errors.problemDescription}>
                <textarea {...inp('problemDescription')} rows={3} className={cls('problemDescription')} value={values.problemDescription}
                  onChange={(e) => set('problemDescription', e.target.value)} />
              </Field>)}
            </div>
          </div>
        </Card>

        <Card title="Assignment">
          <div className="grid gap-4 md:grid-cols-2">
            <Field id="f-branchId" label="Branch" required error={errors.branchId}>
              <select {...inp('branchId')} className={inputClass} value={values.branchId}
                onChange={(e) => set('branchId', e.target.value)}>
                <option value="">Choose…</option>
                {ref.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
            </Field>
            <Field id="f-technicianId" label="Assigned technician" error={errors.technicianId}
              hint="Optional. Leave empty to assign later.">
              <select {...inp('technicianId', true)} className={inputClass} value={values.technicianId}
                onChange={(e) => set('technicianId', e.target.value)}>
                <option value="">Assign later</option>
                {techOptions.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}{allBranches || !values.branchId ? ` · ${ref.branchName(t.branch_id)}` : ''}
                  </option>
                ))}
              </select>
              <label className="mt-2 flex items-center gap-2 text-xs text-slate-600">
                <input type="checkbox" checked={allBranches} onChange={(e) => setAllBranches(e.target.checked)}
                  className="h-4 w-4 rounded border-slate-300" />
                Show technicians from all branches
              </label>
            </Field>
            {ai('scheduledAt', <Field id="f-scheduledAt" label="Scheduled date & time (MYT)" error={errors.scheduledAt} hint="Optional.">
              <input {...inp('scheduledAt', true)} type="datetime-local" className={cls('scheduledAt')} value={values.scheduledAt}
                onChange={(e) => set('scheduledAt', e.target.value)} />
            </Field>)}
            <div className="md:col-span-2">
              <Field id="f-adminNotes" label="Admin notes" error={errors.adminNotes} hint="Shared with the technician.">
                <textarea {...inp('adminNotes', true)} rows={2} className={inputClass} value={values.adminNotes}
                  onChange={(e) => set('adminNotes', e.target.value)} />
              </Field>
            </div>
          </div>
        </Card>

        <div className="flex flex-wrap items-center justify-end gap-3">
          <Link to="/admin" className="tap inline-flex items-center rounded-md px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">Cancel</Link>
          <Button type="submit" busy={busy}>
            {values.technicianId ? 'Create & assign' : 'Create order'}
          </Button>
        </div>
      </form>
    </div>
  );
}
