import { Link } from 'react-router';
import { StatusBadge } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { SERVICE_TYPE_LABEL, type JobRow } from '../../types/domain';
import { areaOf } from './jobs';

export function JobCard({ job }: { job: JobRow }) {
  return (
    <Link
      to={`/tech/jobs/${encodeURIComponent(job.order_no)}`}
      className="block rounded-xl border border-slate-200 bg-white p-4 shadow-sm active:bg-slate-50 hover:border-brand-300"
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-xs text-slate-500">{job.order_no}</p>
          <p className="mt-0.5 truncate text-base font-semibold text-slate-900">{job.customer_name}</p>
        </div>
        <StatusBadge status={job.status} />
      </div>
      <dl className="mt-2 grid grid-cols-1 gap-1 text-sm text-slate-700">
        <div className="flex gap-2">
          <dt className="sr-only">Service</dt>
          <dd className="font-medium">{SERVICE_TYPE_LABEL[job.service_type]}</dd>
          <span aria-hidden className="text-slate-300">·</span>
          <dt className="sr-only">Area</dt>
          <dd className="min-w-0 truncate">{areaOf(job.address)}</dd>
        </div>
        <div>
          <dt className="sr-only">{job.completed_at ? 'Completed' : 'Scheduled'}</dt>
          <dd className="text-slate-600">
            {job.completed_at
              ? `Completed ${formatMyt(job.completed_at)}`
              : job.scheduled_at
                ? formatMyt(job.scheduled_at)
                : 'Not scheduled yet'}
          </dd>
        </div>
      </dl>
    </Link>
  );
}
