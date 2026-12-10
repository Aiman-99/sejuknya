import { Link, useParams } from 'react-router';
import { Card, Detail, EmptyState, ErrorState, LoadingState, StatusBadge } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { formatDbMoney } from '../../lib/money';
import { formatMyPhone } from '../../lib/phone';
import { SERVICE_TYPE_LABEL } from '../../types/domain';
import { getOrderDetail } from './api';
import { useAsync } from './useAsync';
import { WhatsAppPanel } from '../notifications/WhatsAppPanel';

/** Shown right after an order is created. */
export function OrderSummaryPage() {
  const { orderNo = '' } = useParams();
  const state = useAsync(() => getOrderDetail(orderNo), [orderNo]);

  if (state.status === 'loading') return <LoadingState label="Loading order summary…" />;
  if (state.status === 'error') return <ErrorState message={state.error.message} onRetry={state.reload} />;
  if (!state.data) return <EmptyState title={`Order ${orderNo} not found`} />;

  const d = state.data;
  const o = d.order;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <div role="status" className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
        Order saved{o.technician_name ? ` and assigned to ${o.technician_name}` : ''}.
      </div>
      <Card>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">Order No</p>
            <p className="font-mono text-2xl font-semibold text-slate-900">{o.order_no}</p>
          </div>
          <StatusBadge status={o.status} />
        </div>
        <dl className="mt-5 grid gap-4 sm:grid-cols-2">
          <Detail label="Customer">{o.customer_name}</Detail>
          <Detail label="Phone">{formatMyPhone(o.customer_phone)}</Detail>
          <div className="sm:col-span-2"><Detail label="Address">{o.address}</Detail></div>
          <Detail label="Service type">{SERVICE_TYPE_LABEL[o.service_type]}</Detail>
          <Detail label="Quoted price">{formatDbMoney(o.quoted_price)}</Detail>
          <div className="sm:col-span-2"><Detail label="Problem description">{o.problem_description || '—'}</Detail></div>
          <Detail label="Branch">{o.branch_name}</Detail>
          <Detail label="Assigned technician">{o.technician_name ?? 'Not assigned yet'}</Detail>
          <Detail label="Scheduled">{formatMyt(o.scheduled_at)}</Detail>
          <Detail label="Created">{formatMyt(o.created_at)} by {d.created_by}</Detail>
          <div className="sm:col-span-2"><Detail label="Admin notes">{d.admin_notes ?? '—'}</Detail></div>
        </dl>
        <div className="mt-6 border-t border-slate-100 pt-4">
          <h2 className="mb-2 text-sm font-semibold text-slate-900">WhatsApp to technician</h2>
          {o.technician_id ? (
            <WhatsAppPanel orderId={o.order_id} audiences={['technician']} />
          ) : (
            <p className="text-sm text-slate-500">Assign a technician to prepare their WhatsApp message.</p>
          )}
        </div>
      </Card>
      <div className="flex flex-wrap gap-3">
        <Link to={`/admin/orders/${encodeURIComponent(o.order_no)}`}
          className="tap inline-flex items-center rounded-md border border-slate-300 bg-white px-3.5 py-2 text-sm font-medium text-slate-800 hover:bg-slate-50">
          View order details
        </Link>
        <Link to="/admin/orders/new" className="tap inline-flex items-center rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
          Create another order
        </Link>
        <Link to="/admin" className="tap inline-flex items-center rounded-md px-3.5 py-2 text-sm font-medium text-slate-700 hover:bg-slate-100">
          Back to orders
        </Link>
      </div>
    </div>
  );
}
