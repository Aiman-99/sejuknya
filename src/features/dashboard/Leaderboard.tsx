import { useState } from 'react';
import { Link } from 'react-router';
import { formatRM } from '../../lib/money';
import {
  ABOVE_AVERAGE_FACTOR,
  ABOVE_AVERAGE_MIN_EXTRA,
  defaultSortDir,
  formatCount,
  sortLeaderRows,
  teamAverage,
  type LeaderRow,
  type Reconciliation,
  type SortDir,
  type SortKey,
} from './metrics';

const RANK_STYLE: Record<number, string> = {
  1: 'bg-amber-100 text-amber-900 ring-amber-400',
  2: 'bg-slate-100 text-slate-800 ring-slate-400',
  3: 'bg-orange-100 text-orange-900 ring-orange-400',
};
const ORDINAL: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd' };

function RankBadge({ rank, jobs }: { rank: number; jobs: number }) {
  if (rank <= 3 && jobs > 0) {
    return (
      <span className={`inline-flex min-w-9 justify-center rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${RANK_STYLE[rank]}`}>
        {ORDINAL[rank]}
      </span>
    );
  }
  return <span className="inline-block min-w-9 text-center text-sm text-slate-500 tabular-nums">{rank}</span>;
}

const COLUMNS: { key: SortKey; label: string; numeric?: boolean }[] = [
  { key: 'rank', label: 'Rank' },
  { key: 'name', label: 'Technician' },
  { key: 'jobs', label: 'Jobs completed', numeric: true },
  { key: 'amount', label: 'Total amount', numeric: true },
  { key: 'reschedules', label: 'Postpone / Reschedule', numeric: true },
];

export function Leaderboard({ rows, reconciliation, unassignedReschedules, showBranch }: {
  rows: readonly LeaderRow[];
  reconciliation: Reconciliation | null;
  unassignedReschedules: number;
  showBranch: boolean;
}) {
  const [sort, setSort] = useState<{ key: SortKey; dir: SortDir }>({ key: 'rank', dir: 'asc' });
  const sorted = sortLeaderRows(rows, sort.key, sort.dir);
  const avg = teamAverage(rows);
  const totalJobs = rows.reduce((a, r) => a + r.jobs, 0);
  const totalSen = rows.reduce((a, r) => a + r.amountSen, 0);
  const totalRs = rows.reduce((a, r) => a + r.reschedules, 0);

  const onSort = (key: SortKey) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: defaultSortDir(key) }));

  return (
    <div>
      <div className="-mx-4 overflow-x-auto">
        <table className="w-full min-w-[560px] text-left text-sm">
          <caption className="sr-only">
            Technician leaderboard. Click a column header to sort. Team average {avg.toFixed(1)} jobs.
          </caption>
          <thead className="border-b border-slate-200 text-xs text-slate-500 uppercase">
            <tr>
              {COLUMNS.map((c) => {
                const active = sort.key === c.key;
                return (
                  <th
                    key={c.key}
                    scope="col"
                    aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
                    className={`px-4 py-2 font-medium ${c.numeric ? 'text-right' : ''}`}
                  >
                    <button
                      type="button"
                      onClick={() => onSort(c.key)}
                      className={`inline-flex items-center gap-1 rounded uppercase hover:text-slate-900 ${active ? 'text-slate-900' : ''}`}
                    >
                      {c.label}
                      <span aria-hidden="true" className="w-3 text-center">{active ? (sort.dir === 'asc' ? '↑' : '↓') : '↕'}</span>
                    </button>
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {sorted.map((r) => (
              <tr key={r.technicianId} className="hover:bg-slate-50">
                <td className="px-4 py-2"><RankBadge rank={r.rank} jobs={r.jobs} /></td>
                <td className="px-4 py-2">
                  <Link
                    to={`/manager/orders?tech=${encodeURIComponent(r.technicianId)}`}
                    className="tap inline-flex items-center font-medium text-brand-700 hover:underline"
                    title={`Open ${r.name}'s orders`}
                  >
                    {r.name}
                  </Link>
                  {showBranch && <span className="ml-2 text-xs text-slate-500">{r.branch}</span>}
                  {r.aboveAverage && (
                    <span
                      title={`At least ${ABOVE_AVERAGE_FACTOR}× and ${ABOVE_AVERAGE_MIN_EXTRA} jobs above the team average (same rule as Ask AI's overload check)`}
                      className="ml-2 inline-flex items-center rounded-full bg-violet-50 px-2 py-0.5 text-xs font-medium text-violet-800 ring-1 ring-violet-300 ring-inset"
                    >
                      ▲ Above {ABOVE_AVERAGE_FACTOR}× team avg
                    </span>
                  )}
                </td>
                <td className="px-4 py-2 text-right tabular-nums">{formatCount(r.jobs)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatRM(r.amountSen)}</td>
                <td className="px-4 py-2 text-right tabular-nums">{formatCount(r.reschedules)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot className="border-t border-slate-200 bg-slate-50 font-medium">
            <tr>
              <td className="px-4 py-2" />
              <th scope="row" className="px-4 py-2 text-left">Team total ({rows.length})</th>
              <td className="px-4 py-2 text-right tabular-nums">{formatCount(totalJobs)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatRM(totalSen)}</td>
              <td className="px-4 py-2 text-right tabular-nums">{formatCount(totalRs)}</td>
            </tr>
          </tfoot>
        </table>
      </div>
      <p className="mt-3 text-xs text-slate-500">
        Team average {avg.toFixed(1)} jobs per technician.
        {unassignedReschedules > 0 && ` ${unassignedReschedules} reschedule(s) were on unassigned orders and are not in any row.`}
        {reconciliation && (reconciliation.ok ? (
          <span className="text-emerald-700"> ✓ Matches the totals above.</span>
        ) : (
          <span className="font-medium text-amber-800">
            {' '}⚠ Rows sum to {formatCount(reconciliation.leaderboardJobs)} jobs / {formatRM(reconciliation.leaderboardSen)},
            totals are {formatCount(reconciliation.totalJobs)} / {formatRM(reconciliation.totalSen)}
            {' '}(branch filter: leaderboard uses the technician’s branch, totals the order’s branch).
          </span>
        ))}
      </p>
    </div>
  );
}
