import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useActor } from '../../app/actor';
import { useToast } from '../../app/toast';
import { Button, ErrorState, LoadingState, StatusBadge } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { formatDbMoney } from '../../lib/money';
import { SERVICE_TYPE_LABEL, type Order, type OrderDetail } from '../../types/domain';
import { WhatsAppPanel } from '../notifications/WhatsAppPanel';
import { useAsync } from '../admin/useAsync';
import { getJob, startJob } from './api';
import { CompletionForm } from './CompletionForm';
import { friendlyError } from './errors';
import { jobMode, mapsLink, telLink } from './jobs';

const BACK = (
  <Link to="/tech" className="inline-flex min-h-11 items-center gap-1 text-sm font-medium text-brand-700">
    <span aria-hidden>←</span> My jobs
  </Link>
);

function JobInfo({ detail }: { detail: OrderDetail }) {
  const j = detail.order;
  return (
    <section className="space-y-4 rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-slate-500">{j.order_no}</p>
          <h1 className="text-xl font-semibold break-words text-slate-900">{j.customer_name}</h1>
          <p className="text-sm text-slate-600">
            {SERVICE_TYPE_LABEL[j.service_type]} · Quoted {formatDbMoney(j.quoted_price)}
          </p>
        </div>
        <StatusBadge status={j.status} />
      </div>
      <p className="text-sm text-slate-700">
        <span className="font-medium">Scheduled:</span> {j.scheduled_at ? formatMyt(j.scheduled_at) : 'Not scheduled'}
      </p>
      <div className="grid grid-cols-1 gap-2">
        <a
          href={mapsLink(j.address)}
          target="_blank"
          rel="noopener noreferrer"
          className="flex min-h-12 items-start gap-3 rounded-lg border border-slate-200 px-3 py-2.5 hover:bg-slate-50"
        >
          <span aria-hidden className="text-lg">📍</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm break-words text-slate-900">{j.address}</span>
            <span className="text-xs font-medium text-brand-700">Open in Google Maps</span>
          </span>
        </a>
        <a href={telLink(j.customer_phone)} className="flex min-h-12 items-center gap-3 rounded-lg border border-slate-200 px-3 py-2.5 hover:bg-slate-50">
          <span aria-hidden className="text-lg">📞</span>
          <span className="min-w-0 flex-1">
            <span className="block text-sm text-slate-900">+{j.customer_phone.replace(/^\+/, '')}</span>
            <span className="text-xs font-medium text-brand-700">Call customer</span>
          </span>
        </a>
      </div>
      <div>
        <h2 className="text-xs font-medium tracking-wide text-slate-500 uppercase">Problem</h2>
        <p className="mt-0.5 text-sm whitespace-pre-line text-slate-900">{j.problem_description || '—'}</p>
      </div>
      {detail.admin_notes && (
        <div className="rounded-lg bg-amber-50 px-3 py-2">
          <h2 className="text-xs font-medium tracking-wide text-amber-800 uppercase">Admin notes</h2>
          <p className="mt-0.5 text-sm whitespace-pre-line text-amber-950">{detail.admin_notes}</p>
        </div>
      )}
    </section>
  );
}

function CompletedScreen({ orderNo, orderId, completedAt }: { orderNo: string; orderId: string; completedAt: string | null }) {
  return (
    <div className="space-y-5">
      <div role="status" className="rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-center">
        <p aria-hidden className="text-4xl">✓</p>
        <h1 className="mt-1 text-xl font-semibold text-emerald-900">Job {orderNo} completed</h1>
        {completedAt && <p className="mt-1 text-sm text-emerald-800">Recorded {formatMyt(completedAt)}</p>}
      </div>
      <section className="space-y-2">
        <h2 className="text-sm font-semibold text-slate-800">Send the customer the feedback message</h2>
        <WhatsAppPanel orderId={orderId} audiences={['customer']} variant="compact" />
      </section>
      <Link to="/tech" className="flex min-h-12 items-center justify-center rounded-md border border-slate-300 bg-white text-base font-medium text-slate-800">
        Back to My jobs
      </Link>
    </div>
  );
}

export function JobDetailPage() {
  const { orderNo = '' } = useParams();
  const actor = useActor();
  const toast = useToast();
  const state = useAsync(() => getJob(orderNo), [orderNo]);
  const [starting, setStarting] = useState(false);
  const [completed, setCompleted] = useState<Order | null>(null);

  if (completed) {
    return (
      <div className="mx-auto max-w-xl">
        <CompletedScreen orderNo={completed.order_no} orderId={completed.id} completedAt={completed.completed_at} />
      </div>
    );
  }
  if (state.status === 'loading' && !state.data) return <LoadingState label="Loading job…" />;
  if (state.status === 'error' && !state.data) {
    return <div className="mx-auto max-w-xl space-y-3">{BACK}<ErrorState message={state.error.message} onRetry={state.reload} /></div>;
  }
  const detail = state.data;
  if (!detail) {
    return <div className="mx-auto max-w-xl space-y-3">{BACK}<ErrorState title="Job not found" message={`No job ${orderNo}.`} /></div>;
  }

  const j = detail.order;
  const mode = jobMode(j.status, j.technician_id !== null && j.technician_id === actor.technicianId);

  async function onStart() {
    setStarting(true);
    try {
      await startJob(j.order_id, actor);
      toast.success('Job started', 'Fill in the form when you finish.');
      state.reload();
    } catch (err) {
      const f = friendlyError(err);
      toast.error(f.title, f.message);
    } finally {
      setStarting(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl space-y-5 pb-4">
      {BACK}
      <JobInfo detail={detail} />

      {mode === 'not_mine' && (
        <p role="note" className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700">
          This job is assigned to {j.technician_name ?? 'another technician'}. Only they can start or complete it.
        </p>
      )}

      {mode === 'start' && (
        <div className="sticky bottom-0 z-20 -mx-4 border-t border-slate-200 bg-white/95 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] backdrop-blur sm:mx-0">
          <Button onClick={onStart} busy={starting} className="min-h-12 w-full text-base">
            Start job
          </Button>
        </div>
      )}

      {mode === 'complete' && (
        <CompletionForm key={j.order_id} detail={detail} onCompleted={setCompleted} />
      )}

      {mode === 'done' && (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="text-sm font-semibold text-slate-900">Completed {formatMyt(j.completed_at)}</h2>
          {detail.service_report && (
            <dl className="space-y-2 text-sm">
              <div><dt className="text-xs text-slate-500 uppercase">Work done</dt><dd className="whitespace-pre-line">{detail.service_report.work_done}</dd></div>
              <div><dt className="text-xs text-slate-500 uppercase">Final amount</dt><dd className="font-semibold">{formatDbMoney(detail.service_report.final_amount)}</dd></div>
              <div><dt className="text-xs text-slate-500 uppercase">Files</dt><dd>{detail.attachments.length} attached</dd></div>
            </dl>
          )}
          {j.status === 'job_done' && j.technician_id === actor.technicianId && (
            <WhatsAppPanel orderId={j.order_id} audiences={['customer']} variant="compact" />
          )}
        </section>
      )}
    </div>
  );
}
