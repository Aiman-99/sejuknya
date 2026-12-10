import { useMemo } from 'react';
import { useActor } from '../../app/actor';
import { Button, EmptyState, ErrorState, LoadingState } from '../../app/ui';
import { useAsync } from '../admin/useAsync';
import { listMyJobs } from './api';
import { JobCard } from './JobCard';
import { groupJobs } from './jobs';
import type { JobRow } from '../../types/domain';

function Section({ title, jobs, hint }: { title: string; jobs: JobRow[]; hint?: string }) {
  if (jobs.length === 0) return null;
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-sm font-semibold tracking-wide text-slate-600 uppercase">
        {title} <span className="font-normal text-slate-400">({jobs.length})</span>
      </h2>
      {hint && <p className="-mt-2 text-xs text-slate-500">{hint}</p>}
      <ul className="space-y-3">
        {jobs.map((j) => (
          <li key={j.order_id}>
            <JobCard job={j} />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function MyJobsPage() {
  const actor = useActor();
  const techId = actor.technicianId;
  const state = useAsync(() => (techId ? listMyJobs(techId) : Promise.resolve([])), [techId]);
  const groups = useMemo(() => groupJobs(state.data ?? []), [state.data]);
  const openCount = groups.today.length + groups.upcoming.length + groups.other.length;

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-xl font-semibold text-slate-900">My jobs</h1>
          <p className="truncate text-sm text-slate-500">
            {actor.name} · {openCount} open
          </p>
        </div>
        <Button variant="secondary" className="min-h-11" onClick={state.reload} busy={state.status === 'loading' && state.data !== null}>
          Refresh
        </Button>
      </div>

      {state.status === 'loading' && state.data === null && <LoadingState label="Loading your jobs…" />}
      {state.status === 'error' && <ErrorState message={state.error.message} onRetry={state.reload} />}

      {state.data !== null && (
        <>
          {openCount === 0 && <EmptyState title="No open jobs">New jobs appear here when the admin assigns them to you.</EmptyState>}
          <Section title="Today" jobs={groups.today} />
          <Section title="Upcoming" jobs={groups.upcoming} />
          <Section title="Other open jobs" jobs={groups.other} hint="Overdue or not scheduled yet." />
          {groups.completed.length > 0 && (
            <details className="group rounded-xl border border-slate-200 bg-white">
              <summary className="flex min-h-12 cursor-pointer list-none items-center justify-between px-4 text-sm font-semibold text-slate-700">
                <span>Recently completed ({groups.completed.length})</span>
                <span aria-hidden className="text-slate-400 transition-transform group-open:rotate-180">▾</span>
              </summary>
              <ul className="space-y-3 border-t border-slate-100 p-3">
                {groups.completed.map((j) => (
                  <li key={j.order_id}>
                    <JobCard job={j} />
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}
