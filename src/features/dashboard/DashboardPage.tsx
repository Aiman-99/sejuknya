// KPI dashboard (bonus module). Filters live in the URL:
//   ?range=this_week|last_week|this_month|last_4_weeks  or  ?week=YYYY-MM-DD
//   &branch=<uuid>
import { useMemo, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useReferenceData } from '../../app/referenceData';
import { Button, Card, EmptyState, ErrorState, inputClass, LoadingState, PageHeader } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { SERVICE_TYPE_LABEL, type ServiceType } from '../../types/domain';
import { useAsync } from '../admin/useAsync';
import { fetchKpis, fetchLeaderboard, fetchSeries } from './api';
import { BreakdownChart, DailyJobsChart, WeeklyTrendChart } from './Charts';
import { KpiCards } from './KpiCards';
import { Leaderboard } from './Leaderboard';
import { buildKpiCards, fillSeries, reconcile, toBreakdown, toLeaderRows } from './metrics';
import {
  dayBuckets,
  previousPeriod,
  PRESET_LABEL,
  RANGE_PRESETS,
  rangeFromParams,
  stepWeekParams,
  trendWindow,
} from './range';

const serviceLabel = (k: string): string => SERVICE_TYPE_LABEL[k as ServiceType] ?? k;

export function DashboardPage() {
  const ref = useReferenceData();
  const [params, setParams] = useSearchParams();
  // One clock per visit so "this week" and the comparison cut-off stay stable between renders.
  const [now, setNow] = useState(() => new Date());

  const range = useMemo(() => rangeFromParams({ range: params.get('range'), week: params.get('week') }, now), [params, now]);
  const prev = useMemo(() => previousPeriod(range, now), [range, now]);
  const trend = useMemo(() => trendWindow(range, now), [range, now]);
  const branchParam = params.get('branch');
  // Ignore an unknown branch id once the branch list has loaded.
  const branchId = branchParam && (ref.status !== 'ready' || ref.branches.some((b) => b.id === branchParam)) ? branchParam : null;
  const branchName = branchId ? ref.branchName(branchId) : null;

  const keyBase = [range.from.toISOString(), range.to.toISOString(), branchId];
  const kpis = useAsync(() => fetchKpis(range, prev, branchId), [...keyBase, prev.to.toISOString()]);
  const leaderboard = useAsync(() => fetchLeaderboard(range, branchId), keyBase);
  const series = useAsync(() => fetchSeries(range, trend, branchId), [...keyBase, trend.from.toISOString()]);

  function update(patch: Record<string, string | null>) {
    const next = new URLSearchParams(params);
    for (const [k, v] of Object.entries(patch)) {
      if (v === null || v === '') next.delete(k);
      else next.set(k, v);
    }
    setParams(next, { replace: true });
  }

  const prevStep = stepWeekParams(range, -1, now);
  const nextStep = stepWeekParams(range, 1, now);
  const leaderRows = useMemo(() => toLeaderRows(leaderboard.data ?? []), [leaderboard.data]);

  const k = kpis.data;
  const openHint = k?.current.openAsOf
    ? (range.to.getTime() > now.getTime() ? 'New, assigned or in progress now' : `New, assigned or in progress at ${formatMyt(k.current.openAsOf)}`)
    : 'New, assigned or in progress';
  const cards = k ? buildKpiCards(k.current, k.previous, openHint) : null;
  const recon = k && leaderboard.data ? reconcile(leaderRows, k.current.jobsCompleted, k.current.totalSen) : null;

  const s = series.data;
  const daily = s ? fillSeries(dayBuckets(range.from, range.to, now), s.daily) : [];
  const weekly = s ? fillSeries(trend.buckets, s.weekly) : [];
  const byService = s ? toBreakdown(s.byService, serviceLabel) : [];
  const byBranch = s ? toBreakdown(s.byBranch) : [];

  const presetActive = (p: string) => range.kind === p;

  return (
    <div>
      <PageHeader
        title="KPI dashboard"
        subtitle={
          <>
            {range.kind === 'week' ? 'Week' : PRESET_LABEL[range.kind]}: <span className="font-medium text-slate-700">{range.description}</span>
            {branchName ? ` · ${branchName}` : ' · All branches'} · Mon–Sun, Malaysia time
          </>
        }
        actions={
          <Button variant="secondary" onClick={() => setNow(new Date())} busy={kpis.status === 'loading' && !!kpis.data}>
            Refresh
          </Button>
        }
      />

      {/* Filters: one row, wraps on narrow screens. */}
      <div className="mb-5 flex flex-wrap items-end gap-x-4 gap-y-3">
        <div role="group" aria-label="Date range" className="inline-flex flex-wrap rounded-md border border-slate-300 bg-white p-0.5">
          {RANGE_PRESETS.map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={presetActive(p)}
              onClick={() => update({ range: p === 'this_week' ? null : p, week: null })}
              className={`rounded px-3 py-1.5 text-sm font-medium ${presetActive(p) ? 'bg-brand-600 text-white' : 'text-slate-700 hover:bg-slate-100'}`}
            >
              {PRESET_LABEL[p]}
            </button>
          ))}
        </div>
        <div role="group" aria-label="Week stepper" className="inline-flex items-center gap-1">
          <Button variant="secondary" disabled={!prevStep} onClick={() => prevStep && update(prevStep)}>
            <span aria-hidden="true">‹</span> Previous week
          </Button>
          <Button variant="secondary" disabled={!nextStep} onClick={() => nextStep && update(nextStep)}>
            Next week <span aria-hidden="true">›</span>
          </Button>
        </div>
        <div className="min-w-48">
          <label htmlFor="dash-branch" className="mb-1 block text-sm font-medium text-slate-800">Branch</label>
          <select id="dash-branch" className={inputClass} value={branchId ?? ''} onChange={(e) => update({ branch: e.target.value || null })}>
            <option value="">All branches</option>
            {ref.branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name}</option>
            ))}
          </select>
        </div>
      </div>

      <section aria-labelledby="kpi-heading" className="mb-5">
        <h2 id="kpi-heading" className="sr-only">Key figures</h2>
        {kpis.status === 'error' && !k ? (
          <ErrorState message={kpis.error.message} onRetry={kpis.reload} />
        ) : !cards ? (
          <LoadingState label="Loading figures…" />
        ) : (
          <>
            <KpiCards cards={cards} busy={kpis.status === 'loading'} compareLabel={`${prev.label} (${prev.description})`} />
            {k?.source === 'fallback' && (
              <p className="mt-2 text-xs text-amber-800">
                Needs DB update: paste <code>0007_dashboard.sql</code> to compare open jobs between periods and count reschedules on unassigned orders.
              </p>
            )}
          </>
        )}
      </section>

      <Card title="Technician leaderboard" className="mb-5">
        {leaderboard.status === 'error' && !leaderboard.data ? (
          <ErrorState message={leaderboard.error.message} onRetry={leaderboard.reload} />
        ) : !leaderboard.data ? (
          <LoadingState label="Loading leaderboard…" />
        ) : leaderRows.length === 0 ? (
          <EmptyState title="No technicians for this filter" />
        ) : (
          <Leaderboard
            rows={leaderRows}
            reconciliation={recon}
            unassignedReschedules={k?.unassignedReschedules ?? 0}
            showBranch={!branchId}
          />
        )}
      </Card>

      {series.status === 'error' && !s ? (
        <ErrorState title="Could not load charts" message={series.error.message} onRetry={series.reload} />
      ) : !s ? (
        <LoadingState label="Loading charts…" />
      ) : (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
          <Card title="Jobs completed per day">
            <DailyJobsChart points={daily} />
          </Card>
          <Card title="Weekly trend (last 6 weeks)">
            <WeeklyTrendChart points={weekly} />
          </Card>
          <Card title="By service type">
            {byService.length === 0 ? <EmptyState title="No completed jobs in this range" /> : <BreakdownChart rows={byService} keyHeader="Service type" noun="service type" nounPlural="service types" />}
          </Card>
          <Card title="By branch">
            {byBranch.length === 0 ? <EmptyState title="No completed jobs in this range" /> : <BreakdownChart rows={byBranch} keyHeader="Branch" noun="branch" nounPlural="branches" />}
          </Card>
        </div>
      )}

      <p className="mt-6 text-xs text-slate-500">
        Jobs completed and amounts count orders whose completion time (job done) falls in the range, using the final amount
        (quoted + extra charges). The same database functions answer the Ask AI questions, so the numbers match.
      </p>
    </div>
  );
}
