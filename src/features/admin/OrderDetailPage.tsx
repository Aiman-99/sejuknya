import { useState } from 'react';
import { Link, useParams } from 'react-router';
import { useActor } from '../../app/actor';
import { useReferenceData } from '../../app/referenceData';
import { Button, Card, Detail, EmptyState, ErrorState, LoadingState, PageHeader, StatusBadge } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { formatDbMoney } from '../../lib/money';
import { formatMyPhone } from '../../lib/phone';
import { PAYMENT_METHOD_LABEL, SERVICE_TYPE_LABEL, type OrderDetail } from '../../types/domain';
import { AssignPanel, ClosePanel, ReschedulePanel, ReviewPanel } from './ActionPanels';
import { getOrderDetail } from './api';
import { AttachmentsList } from './AttachmentsList';
import { orderActions, type OrderAction } from './orderActions';
import { Timeline } from './Timeline';
import { useAsync } from './useAsync';
import { WhatsAppTechLink } from './WhatsAppTechLink';

const ACTION_LABEL: Record<OrderAction, string> = {
  assign: 'Assign technician',
  reassign: 'Reassign',
  reschedule: 'Reschedule',
  review: 'Mark reviewed',
  close: 'Close order',
};

export function OrderDetailPage({ basePath }: { basePath: string }) {
  const { orderNo = '' } = useParams();
  const state = useAsync(() => getOrderDetail(orderNo), [orderNo]);

  const back = <Link to={basePath} className="text-sm font-medium text-brand-700 hover:underline">Back to list</Link>;

  if (state.status === 'loading' && !state.data) return <LoadingState label="Loading order…" />;
  if (state.status === 'error' && !state.data) {
    return (
      <div className="space-y-4">
        {back}
        <ErrorState message={state.error.message} onRetry={state.reload} />
      </div>
    );
  }
  if (!state.data) {
    return (
      <div className="space-y-4">
        {back}
        <EmptyState title={`Order ${orderNo} not found`}>Check the order number and try again.</EmptyState>
      </div>
    );
  }
  return <OrderDetailView detail={state.data} reload={state.reload} back={back} refreshing={state.status === 'loading'} />;
}

function OrderDetailView({ detail, reload, back, refreshing }: {
  detail: OrderDetail;
  reload: () => void;
  back: React.ReactNode;
  refreshing: boolean;
}) {
  const actor = useActor();
  const ref = useReferenceData();
  const [open, setOpen] = useState<OrderAction | null>(null);
  const o = detail.order;
  const actions = orderActions(actor.role, o.status);
  const report = detail.service_report;

  const done = () => {
    setOpen(null);
    reload();
  };
  const panelProps = { order: o, onDone: done, onCancel: () => setOpen(null) };

  return (
    <div className="space-y-5">
      {back}
      <PageHeader
        title={<span className="flex flex-wrap items-center gap-3">{o.order_no} <StatusBadge status={o.status} /></span>}
        subtitle={`${SERVICE_TYPE_LABEL[o.service_type]} · ${o.customer_name} · created ${formatMyt(o.created_at)} by ${detail.created_by}`}
        actions={
          <>
            {refreshing && <span className="self-center text-xs text-slate-500" role="status">Refreshing…</span>}
            {actions.map((a) => (
              <Button key={a} variant={open === a ? 'primary' : 'secondary'} aria-expanded={open === a}
                onClick={() => setOpen(open === a ? null : a)}>
                {ACTION_LABEL[a]}
              </Button>
            ))}
          </>
        }
      />
      {actor.role === 'technician' && (
        <p className="rounded-md bg-slate-100 px-3 py-2 text-sm text-slate-700">Technicians update jobs from My jobs.</p>
      )}
      {open === 'assign' || open === 'reassign' ? <AssignPanel {...panelProps} /> : null}
      {open === 'reschedule' && <ReschedulePanel {...panelProps} />}
      {open === 'review' && <ReviewPanel {...panelProps} />}
      {open === 'close' && <ClosePanel {...panelProps} />}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          <Card title="Customer & job">
            <dl className="grid gap-4 sm:grid-cols-2">
              <Detail label="Customer">{o.customer_name}</Detail>
              <Detail label="Phone">
                <a className="text-brand-700 hover:underline" href={`tel:+${o.customer_phone}`}>{formatMyPhone(o.customer_phone)}</a>
              </Detail>
              <div className="sm:col-span-2"><Detail label="Address">{o.address}</Detail></div>
              <Detail label="Service type">{SERVICE_TYPE_LABEL[o.service_type]}</Detail>
              <Detail label="Quoted price">{formatDbMoney(o.quoted_price)}</Detail>
              <div className="sm:col-span-2">
                <Detail label="Problem description">{o.problem_description || '—'}</Detail>
              </div>
              <div className="sm:col-span-2"><Detail label="Admin notes">{detail.admin_notes ?? '—'}</Detail></div>
            </dl>
          </Card>

          <Card title="Service report">
            {report ? (
              <dl className="grid gap-4 sm:grid-cols-3">
                <div className="sm:col-span-3"><Detail label="Work done">{report.work_done}</Detail></div>
                <Detail label="Quoted">{formatDbMoney(report.quoted_price)}</Detail>
                <Detail label="Extra charges">{formatDbMoney(report.extra_charges)}</Detail>
                <Detail label="Final amount"><strong>{formatDbMoney(report.final_amount)}</strong></Detail>
                <div className="sm:col-span-2"><Detail label="Remarks">{report.remarks ?? '—'}</Detail></div>
                <Detail label="Completed">{formatMyt(report.completed_at)} by {ref.technicianName(report.technician_id)}</Detail>
              </dl>
            ) : (
              <p className="text-sm text-slate-500">Not completed yet.</p>
            )}
            {(o.status === 'reviewed' || o.status === 'closed') && (
              <div className="mt-4 border-t border-slate-100 pt-3">
                <Detail label="Manager review">
                  {o.review_flagged ? <span className="font-medium text-red-700">Flagged. </span> : 'No issues. '}
                  {detail.review_note ?? ''}
                </Detail>
              </div>
            )}
          </Card>

          <Card title={`Attachments (${detail.attachments.length})`}>
            <AttachmentsList attachments={detail.attachments} />
          </Card>

          <Card title="Payments">
            {detail.payments.length === 0 ? (
              <p className="text-sm text-slate-500">No payment recorded.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {detail.payments.map((p) => (
                  <li key={p.id} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                    <span className="font-medium">{formatDbMoney(p.amount)} · {PAYMENT_METHOD_LABEL[p.method]}</span>
                    <span className="text-slate-500">
                      {formatMyt(p.received_at)}{p.received_by ? ` · ${p.received_by}` : ''}{p.receipt_attachment_id ? ' · receipt attached' : ''}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>

        <div className="space-y-5">
          <Card title="Assignment">
            <dl className="space-y-3">
              <Detail label="Branch">{o.branch_name}</Detail>
              <Detail label="Technician">{o.technician_name ?? 'Unassigned'}</Detail>
              <Detail label="Scheduled">{formatMyt(o.scheduled_at)}</Detail>
              {o.reschedule_count > 0 && <Detail label="Reschedules">{o.reschedule_count}</Detail>}
            </dl>
            {actor.role === 'admin' && (o.status === 'assigned' || o.status === 'in_progress') && (
              <div className="mt-4">
                <WhatsAppTechLink notifications={detail.notifications} hasTechnician={Boolean(o.technician_id)} />
              </div>
            )}
          </Card>

          <Card title="Notifications">
            {detail.notifications.length === 0 ? (
              <p className="text-sm text-slate-500">None yet.</p>
            ) : (
              <ul className="space-y-3">
                {detail.notifications.map((n) => (
                  <li key={n.id} className="text-sm">
                    <p className="font-medium text-slate-900">
                      WhatsApp to {n.audience}{n.recipient_name ? ` (${n.recipient_name})` : ''}
                    </p>
                    <p className="text-xs text-slate-500">
                      {n.event === 'job_done' ? 'Job done' : 'Assigned'} · {n.status} · {formatMyt(n.created_at)}
                    </p>
                    {n.deep_link && (
                      <a href={n.deep_link} target="_blank" rel="noopener noreferrer" className="text-xs font-medium text-brand-700 hover:underline">
                        Open WhatsApp link<span className="sr-only"> for {n.audience}</span>
                      </a>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card title="Timeline">
            <Timeline events={detail.events} />
          </Card>
        </div>
      </div>
    </div>
  );
}
