import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useReferenceData } from '../../app/referenceData';
import { Button, EmptyState, ErrorState, inputClass, LoadingState, PageHeader, StatusBadge } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { formatDbMoney } from '../../lib/money';
import { STATUS_LABEL, STATUS_ORDER } from '../../lib/status';
import { ORDER_STATUSES, SERVICE_TYPE_LABEL, type JobRow, type OrderStatus } from '../../types/domain';
import { FLAGGED_SCAN_LIMIT, listFlaggedOrders, listOrders, PAGE_SIZE } from './api';
import { AlertChips } from '../supervisor/AlertChips';
import { alertsForJobRow } from '../supervisor/rules';
import { useAsync } from './useAsync';

const isStatus = (s: string): s is OrderStatus => (ORDER_STATUSES as readonly string[]).includes(s);

export function OrderListPage({ basePath, title, subtitle, defaultStatus, actions, flaggedFilter = false }: {
  basePath: string;
  /** Show the "Flagged only" (supervisor alerts) toggle. */
  flaggedFilter?: boolean;
  title: string;
  subtitle?: string;
  /** Status filter applied when the URL has none (e.g. the manager review queue). */
  defaultStatus?: OrderStatus;
  actions?: React.ReactNode;
}) {
  const ref = useReferenceData();
  const [params, setParams] = useSearchParams();

  const statusParam = params.get('status');
  const statuses: OrderStatus[] =
    statusParam === null
      ? defaultStatus ? [defaultStatus] : []
      : statusParam === 'all' ? [] : statusParam.split(',').filter(isStatus);
  const branchId = params.get('branch');
  const technicianId = params.get('tech');
  const search = params.get('q') ?? '';
  const page = Math.max(0, Number(params.get('page') ?? '0') || 0);
  const flaggedOnly = flaggedFilter && params.get('flagged') === '1';

  const [searchInput, setSearchInput] = useState(search);
  const [syncedSearch, setSyncedSearch] = useState(search);
  if (search !== syncedSearch) {
    // URL changed from outside (back button, clear filters): reflect it in the input.
    setSyncedSearch(search);
    if (searchInput.trim() !== search) setSearchInput(search);
  }

  function update(patch: Record<string, string | null>, resetPage = true) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    if (resetPage) next.delete('page');
    setParams(next, { replace: true });
  }

  // Debounced search.
  useEffect(() => {
    if (searchInput.trim() === search) return;
    const t = window.setTimeout(() => update({ q: searchInput.trim() || null }), 300);
    return () => window.clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput]);

  const statusKey = statuses.join(',');
  const state = useAsync<{ rows: JobRow[]; total: number; scanned?: number; scanTotal?: number }>(
    () => {
      const f = { statuses, branchId, technicianId, search, page };
      return flaggedOnly ? listFlaggedOrders(f) : listOrders(f);
    },
    [statusKey, branchId, technicianId, search, page, flaggedOnly],
  );

  const setStatus = (s: OrderStatus | null) => update({ status: s ?? (defaultStatus ? 'all' : null) });
  const chip = (active: boolean) =>
    `rounded-full border px-3 py-1 text-sm font-medium ${
      active ? 'border-brand-600 bg-brand-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
    }`;

  const total = state.data?.total ?? 0;
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const hasFilters = statuses.length > 0 || branchId || technicianId || search || flaggedOnly;
  const truncated = state.data?.scanTotal !== undefined && state.data.scanTotal > (state.data.scanned ?? 0);

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={actions} />

      <div className="mb-4 space-y-3">
        <div role="group" aria-label="Filter by status" className="flex flex-wrap gap-2">
          <button type="button" className={chip(statuses.length === 0)} aria-pressed={statuses.length === 0}
            onClick={() => setStatus(null)}>
            All
          </button>
          {STATUS_ORDER.map((s) => {
            const active = statuses.length === 1 && statuses[0] === s;
            return (
              <button key={s} type="button" className={chip(active)} aria-pressed={active}
                onClick={() => setStatus(active ? null : s)}>
                {STATUS_LABEL[s]}
              </button>
            );
          })}
          {flaggedFilter && (
            <>
              <span aria-hidden="true" className="mx-1 self-center text-slate-300">|</span>
              <button type="button" className={chip(flaggedOnly)} aria-pressed={flaggedOnly}
                onClick={() => update({ flagged: flaggedOnly ? null : '1' })}>
                <span aria-hidden="true">⚠ </span>Flagged only
              </button>
            </>
          )}
        </div>
        <div className="grid gap-3 sm:grid-cols-3">
          <div>
            <label htmlFor="order-search" className="mb-1 block text-xs font-medium text-slate-600">Search</label>
            <input id="order-search" type="search" className={inputClass} placeholder="Order no or customer"
              value={searchInput} onChange={(e) => setSearchInput(e.target.value)} />
          </div>
          <div>
            <label htmlFor="order-branch" className="mb-1 block text-xs font-medium text-slate-600">Branch</label>
            <select id="order-branch" className={inputClass} value={branchId ?? ''} onChange={(e) => update({ branch: e.target.value })}>
              <option value="">All branches</option>
              {ref.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="order-tech" className="mb-1 block text-xs font-medium text-slate-600">Technician</label>
            <select id="order-tech" className={inputClass} value={technicianId ?? ''} onChange={(e) => update({ tech: e.target.value })}>
              <option value="">All technicians</option>
              {ref.technicians
                .filter((t) => !branchId || t.branch_id === branchId)
                .map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
            </select>
          </div>
        </div>
      </div>

      {state.status === 'error' ? (
        <ErrorState message={state.error.message} onRetry={state.reload} />
      ) : state.status === 'loading' && !state.data ? (
        <LoadingState label="Loading orders…" />
      ) : state.data && state.data.rows.length === 0 ? (
        <EmptyState title="No orders match">
          {hasFilters ? (
            <button type="button" className="font-medium text-brand-700 hover:underline"
              onClick={() => setParams(defaultStatus ? { status: 'all' } : {}, { replace: true })}>
              Clear filters
            </button>
          ) : 'Orders will appear here once created.'}
        </EmptyState>
      ) : state.data ? (
        <div aria-busy={state.status === 'loading'} className={state.status === 'loading' ? 'opacity-60' : ''}>
          <div className="overflow-x-auto rounded-lg border border-slate-200 bg-white shadow-sm">
            <table className="w-full min-w-[720px] md:min-w-[860px] text-left text-sm">
              <caption className="sr-only">Orders, newest first</caption>
              <thead className="border-b border-slate-200 bg-slate-50 text-xs text-slate-600 uppercase">
                <tr>
                  <th scope="col" className="px-4 py-2.5 font-medium">Order No</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Customer</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Service</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Status</th>
                  <th scope="col" className="hidden px-4 py-2.5 font-medium md:table-cell">Alerts</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Technician</th>
                  <th scope="col" className="px-4 py-2.5 font-medium">Scheduled</th>
                  <th scope="col" className="px-4 py-2.5 text-right font-medium">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {state.data.rows.map((r) => {
                  const alerts = alertsForJobRow(r);
                  return (
                  <tr key={r.order_id} className="hover:bg-slate-50">
                    <td className="px-4 py-2.5 whitespace-nowrap">
                      <Link to={`${basePath}/orders/${encodeURIComponent(r.order_no)}`}
                        className="tap inline-flex items-center font-mono font-medium text-brand-700 hover:underline">
                        {r.order_no}
                      </Link>
                      <div className="text-xs text-slate-500">{formatMyt(r.created_at)}</div>
                      {alerts.length > 0 && <div className="mt-1 md:hidden"><AlertChips alerts={alerts} /></div>}
                    </td>
                    <td className="px-4 py-2.5">
                      <div className="text-slate-900">{r.customer_name}</div>
                      <div className="text-xs text-slate-500">{r.branch_name}</div>
                    </td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{SERVICE_TYPE_LABEL[r.service_type]}</td>
                    <td className="px-4 py-2.5">
                      <StatusBadge status={r.status} />
                      {r.review_flagged && <span className="ml-1 text-xs font-medium text-red-700">Flagged by manager</span>}
                    </td>
                    <td className="hidden px-4 py-2.5 md:table-cell"><AlertChips alerts={alerts} /></td>
                    <td className="px-4 py-2.5">{r.technician_name ?? <span className="text-slate-400">Unassigned</span>}</td>
                    <td className="px-4 py-2.5 whitespace-nowrap">{formatMyt(r.scheduled_at)}</td>
                    <td className="px-4 py-2.5 text-right whitespace-nowrap tabular-nums">
                      {formatDbMoney(r.final_amount ?? r.quoted_price)}
                      {r.final_amount === null && <div className="text-xs text-slate-400">quoted</div>}
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-sm text-slate-600">
            <span role="status">
              {total} {flaggedOnly ? 'flagged ' : ''}order{total === 1 ? '' : 's'} · page {page + 1} of {pages}
              {truncated && ` · checked the newest ${FLAGGED_SCAN_LIMIT}`}
            </span>
            <div className="flex gap-2">
              <Button variant="secondary" disabled={page === 0} onClick={() => update({ page: String(page - 1) }, false)}>
                Previous
              </Button>
              <Button variant="secondary" disabled={page + 1 >= pages} onClick={() => update({ page: String(page + 1) }, false)}>
                Next
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
