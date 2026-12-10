// Recharts views. Each chart is one series in one accessible colour (no
// legend needed), carries a one-line text summary, and has a table fallback
// with the exact numbers. The SVG itself is hidden from screen readers.
import type { ReactNode } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { formatRM } from '../../lib/money';
import { formatCount, sumJobs, sumSen, type BreakdownRow, type SeriesPoint } from './metrics';

export const SERIES_COLOUR = '#0369a1'; // sky-700: 5.9:1 on white
const GRID = '#e2e8f0';
const TICK = { fill: '#475569', fontSize: 12 };

interface TipPayload {
  payload?: { label: string; jobs: number | null; amountSen: number | null };
}

function Tip({ active, payload }: { active?: boolean; payload?: readonly TipPayload[] }) {
  const p = payload?.[0]?.payload;
  if (!active || !p) return null;
  return (
    <div className="rounded-md border border-slate-200 bg-white px-3 py-2 text-xs shadow-md">
      <p className="font-medium text-slate-900">{p.label}</p>
      {p.jobs === null ? (
        <p className="text-slate-500">Not yet</p>
      ) : (
        <>
          <p className="text-slate-700">{formatCount(p.jobs)} {p.jobs === 1 ? 'job' : 'jobs'}</p>
          <p className="text-slate-700">{formatRM(p.amountSen ?? 0)}</p>
        </>
      )}
    </div>
  );
}

function ChartFrame({ summary, table, height, children }: { summary: ReactNode; table: ReactNode; height: number; children: ReactNode }) {
  return (
    <figure className="m-0">
      <figcaption className="mb-2 text-sm text-slate-600">{summary}</figcaption>
      <div aria-hidden="true" style={{ height }} className="w-full min-w-0">
        {children}
      </div>
      <details className="mt-2 text-sm">
        <summary className="cursor-pointer text-brand-700 touch:py-3 hover:underline">Show as table</summary>
        <div className="mt-2 overflow-x-auto">{table}</div>
      </details>
    </figure>
  );
}

function SeriesTable({ rows, keyHeader }: { rows: readonly SeriesPoint[]; keyHeader: string }) {
  return (
    <table className="w-full text-left text-sm">
      <thead className="text-xs text-slate-500 uppercase">
        <tr>
          <th scope="col" className="py-1 pr-3 font-medium">{keyHeader}</th>
          <th scope="col" className="py-1 pr-3 text-right font-medium">Jobs</th>
          <th scope="col" className="py-1 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" className="py-1 pr-3 font-normal text-slate-700">{r.label}</th>
            <td className="py-1 pr-3 text-right tabular-nums">{r.jobs === null ? '—' : formatCount(r.jobs)}</td>
            <td className="py-1 text-right tabular-nums">{r.amountSen === null ? '—' : formatRM(r.amountSen)}</td>
          </tr>
        ))}
      </tbody>
      <tfoot className="border-t border-slate-200 font-medium">
        <tr>
          <th scope="row" className="py-1 pr-3 text-left">Total</th>
          <td className="py-1 pr-3 text-right tabular-nums">{formatCount(sumJobs(rows))}</td>
          <td className="py-1 text-right tabular-nums">{formatRM(sumSen(rows))}</td>
        </tr>
      </tfoot>
    </table>
  );
}

/** Jobs completed per MYT day of the selected range. */
export function DailyJobsChart({ points }: { points: readonly SeriesPoint[] }) {
  const past = points.filter((p) => p.jobs !== null);
  const best = past.reduce<SeriesPoint | null>((a, p) => ((p.jobs ?? 0) > (a?.jobs ?? 0) ? p : a), null);
  const summary = `${formatCount(sumJobs(points))} jobs over ${past.length} ${past.length === 1 ? 'day' : 'days'}` +
    (best ? `; busiest ${best.label} (${best.jobs}).` : '.');
  return (
    <ChartFrame summary={summary} height={220} table={<SeriesTable rows={points} keyHeader="Day" />}>
      <ResponsiveContainer width="100%" height="100%">
      <BarChart data={[...points]} margin={{ top: 8, right: 8, bottom: 0, left: -16 }}>
        <CartesianGrid vertical={false} stroke={GRID} />
        <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} interval="preserveStartEnd" minTickGap={8} />
        <YAxis allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} width={40} />
        <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
        <Bar dataKey="jobs" name="Jobs completed" fill={SERIES_COLOUR} radius={[4, 4, 0, 0]} maxBarSize={36} isAnimationActive={false} />
      </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}

/** Six-week trend as two small charts (jobs, amount): one scale each, no dual axis. */
export function WeeklyTrendChart({ points }: { points: readonly SeriesPoint[] }) {
  const first = points[0];
  const last = points[points.length - 1];
  const summary = first && last
    ? `Week of ${last.label}: ${formatCount(last.jobs ?? 0)} jobs, ${formatRM(last.amountSen ?? 0)}. ` +
      `Six weeks: ${formatCount(sumJobs(points))} jobs, ${formatRM(sumSen(points))}.`
    : 'No weeks.';
  const data = [...points];
  return (
    <ChartFrame summary={summary} height={300} table={<SeriesTable rows={points} keyHeader="Week of (Mon)" />}>
      <div className="flex h-full flex-col">
        <p className="text-xs font-medium text-slate-600">Jobs completed per week</p>
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -16 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
              <YAxis allowDecimals={false} tick={TICK} tickLine={false} axisLine={false} width={40} />
              <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
              <Bar dataKey="jobs" fill={SERIES_COLOUR} radius={[4, 4, 0, 0]} maxBarSize={40} isAnimationActive={false} />
            </BarChart>
          </ResponsiveContainer>
        </div>
        <p className="mt-2 text-xs font-medium text-slate-600">Total amount per week (RM)</p>
        <div className="min-h-0 flex-1">
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={data} margin={{ top: 4, right: 8, bottom: 0, left: -4 }}>
              <CartesianGrid vertical={false} stroke={GRID} />
              <XAxis dataKey="label" tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
              <YAxis tick={TICK} tickLine={false} axisLine={false} width={52}
                tickFormatter={(v: number) => (v >= 1000 ? `${Math.round(v / 100) / 10}k` : String(v))} />
              <Tooltip content={<Tip />} />
              <Line dataKey="amountRM" stroke={SERIES_COLOUR} strokeWidth={2} dot={{ r: 4, fill: SERIES_COLOUR }} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>
    </ChartFrame>
  );
}

/** Horizontal bars of jobs per category (service type, branch). */
export function BreakdownChart({ rows, keyHeader, noun, nounPlural }: { rows: readonly BreakdownRow[]; keyHeader: string; noun: string; nounPlural: string }) {
  const top = rows[0];
  const summary = top
    ? `${rows.length} ${rows.length === 1 ? noun : nounPlural}; most jobs: ${top.label} (${top.jobs}, ${formatRM(top.amountSen)}).`
    : `No completed jobs.`;
  const data = rows.map((r) => ({ ...r, jobs: r.jobs as number | null, amountSen: r.amountSen as number | null }));
  const table = (
    <table className="w-full text-left text-sm">
      <thead className="text-xs text-slate-500 uppercase">
        <tr>
          <th scope="col" className="py-1 pr-3 font-medium">{keyHeader}</th>
          <th scope="col" className="py-1 pr-3 text-right font-medium">Jobs</th>
          <th scope="col" className="py-1 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody className="divide-y divide-slate-100">
        {rows.map((r) => (
          <tr key={r.key}>
            <th scope="row" className="py-1 pr-3 font-normal text-slate-700">{r.label}</th>
            <td className="py-1 pr-3 text-right tabular-nums">{formatCount(r.jobs)}</td>
            <td className="py-1 text-right tabular-nums">{formatRM(r.amountSen)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
  return (
    <ChartFrame summary={summary} height={Math.max(120, rows.length * 36 + 24)} table={table}>
      <ResponsiveContainer width="100%" height="100%">
      <BarChart data={data} layout="vertical" margin={{ top: 0, right: 16, bottom: 0, left: 0 }}>
        <CartesianGrid horizontal={false} stroke={GRID} />
        <XAxis type="number" allowDecimals={false} tick={TICK} tickLine={false} axisLine={{ stroke: GRID }} />
        <YAxis type="category" dataKey="label" tick={TICK} tickLine={false} axisLine={false} width={96} />
        <Tooltip content={<Tip />} cursor={{ fill: '#f1f5f9' }} />
        <Bar dataKey="jobs" fill={SERIES_COLOUR} radius={[0, 4, 4, 0]} maxBarSize={24} isAnimationActive={false} />
      </BarChart>
      </ResponsiveContainer>
    </ChartFrame>
  );
}
