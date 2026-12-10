// The fixed tool whitelist the model may call. Each tool maps 1:1 to a
// read-only Supabase RPC (0004_read_models.sql) or a read of `technicians`.
// Arguments are validated with zod and clamped here; the model never writes
// SQL, never picks raw timestamps and never sees more than a few dozen rows.
import { z } from 'zod';
import { formatMyt } from '../../../lib/dates.js';
import { formatDbMoney } from '../../../lib/money.js';
import { STATUS_LABEL } from '../../../lib/status.js';
import { ORDER_STATUSES, SERVICE_TYPES, SERVICE_TYPE_LABEL } from '../../../types/domain.js';
import type { CountJobsRow, JobRow, LeaderboardRow, OrderDetail, OrderStatus, ServiceType, WorkloadRow } from '../../../types/domain.js';
import type { AiToolCallSummary } from '../contract.js';
import { AI_RANGE_LABELS, RangeError400, resolveAiRange, type ResolvedAiRange } from './dates.js';
import { matchTechnician } from './fuzzy.js';

export type ReadRpc = 'list_jobs' | 'count_jobs' | 'technician_leaderboard' | 'workload_stats' | 'get_order';

export interface TechnicianInfo {
  name: string;
  branch: string;
  active: boolean;
}

/** Everything the tools may touch. Implemented with the anon key (deps.ts) or mocked in tests. */
export interface DataSource {
  rpc(name: ReadRpc, args: Record<string, unknown>): Promise<unknown>;
  technicians(): Promise<TechnicianInfo[]>;
}

export const LIMITS = {
  listJobsDefault: 20,
  listJobsMax: 50,
  leaderboardDefault: 10,
  leaderboardMax: 20,
  countGroupsMax: 40,
  orderEventsMax: 20,
} as const;

// ---------------------------------------------------------------------------
// zod helpers
// ---------------------------------------------------------------------------
const clampInt = (min: number, max: number, dflt: number) =>
  z.preprocess(
    (v) => (v === undefined || v === null || v === '' ? undefined : Number(v)),
    z.number().finite().optional(),
  ).transform((n) => (n === undefined ? dflt : Math.min(max, Math.max(min, Math.round(n)))));

const dateStr = z.string().trim().regex(/^\d{4}-\d{2}-\d{2}$/, 'use YYYY-MM-DD');

const rangeShape = {
  range: z.preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : v), z.enum(AI_RANGE_LABELS)).optional(),
  from_date: dateStr.optional(),
  to_date: dateStr.optional(),
};

const STATUS_ALIASES: Record<string, readonly string[]> = {
  completed: ['job_done', 'reviewed', 'closed'],
  done: ['job_done'],
  open: ['assigned', 'in_progress'],
  pending: ['new', 'assigned', 'in_progress'],
};
const statusArg = z
  .preprocess((v) => {
    const arr = typeof v === 'string' ? v.split(',') : v;
    if (!Array.isArray(arr)) return arr;
    const out = arr.flatMap((s) => {
      const k = String(s).trim().toLowerCase().replace(/[\s-]+/g, '_');
      return STATUS_ALIASES[k] ?? [k];
    });
    return [...new Set(out)];
  }, z.array(z.enum(ORDER_STATUSES)).min(1).max(6))
  .optional();

const serviceTypeArg = z
  .preprocess((v) => (typeof v === 'string' ? v.trim().toLowerCase().replace(/[\s-]+/g, '_') : v), z.enum(SERVICE_TYPES))
  .optional();

const technicianArg = z.string().trim().min(1).max(60).optional();
const dateFieldArg = z.enum(['completed', 'scheduled', 'created']).default('completed');

export const ARG_SCHEMAS = {
  list_technicians: z.object({}),
  list_jobs: z.object({
    ...rangeShape,
    technician: technicianArg,
    status: statusArg,
    service_type: serviceTypeArg,
    date_field: dateFieldArg,
    limit: clampInt(1, LIMITS.listJobsMax, LIMITS.listJobsDefault),
  }),
  count_jobs: z.object({
    ...rangeShape,
    technician: technicianArg,
    status: statusArg,
    service_type: serviceTypeArg,
    date_field: dateFieldArg,
    group_by: z.enum(['technician', 'status', 'service_type', 'branch', 'day', 'week']).optional(),
  }),
  technician_leaderboard: z.object({
    ...rangeShape,
    limit: clampInt(1, LIMITS.leaderboardMax, LIMITS.leaderboardDefault),
  }),
  workload_stats: z.object({ ...rangeShape }),
  get_order: z.object({
    order_no: z
      .string()
      .trim()
      .transform((s) => s.toUpperCase().replace(/\s+/g, ''))
      .pipe(z.string().regex(/^SJK-?\d{4}-?\d{1,6}$/, 'order numbers look like SJK-2026-000123'))
      .transform((s) => {
        const m = /^SJK-?(\d{4})-?(\d{1,6})$/.exec(s)!;
        return `SJK-${m[1]}-${m[2].padStart(6, '0')}`;
      }),
  }),
} as const;

export type ToolName = keyof typeof ARG_SCHEMAS;
export const TOOL_NAMES = Object.keys(ARG_SCHEMAS) as ToolName[];
export const isToolName = (n: string): n is ToolName => Object.prototype.hasOwnProperty.call(ARG_SCHEMAS, n);

// ---------------------------------------------------------------------------
// Declarations sent to the model (OpenAPI-subset JSON schema; provider-neutral)
// ---------------------------------------------------------------------------
export interface ToolDeclaration {
  name: ToolName;
  description: string;
  parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
}

const RANGE_PROPS = {
  range: {
    type: 'string',
    enum: [...AI_RANGE_LABELS],
    description: 'Named period, resolved server-side in Malaysia time. Use "custom" with from_date/to_date for specific dates.',
  },
  from_date: { type: 'string', description: 'Only with range "custom": first day, YYYY-MM-DD (MYT).' },
  to_date: { type: 'string', description: 'Only with range "custom": last day inclusive, YYYY-MM-DD (MYT).' },
};
const FILTER_PROPS = {
  technician: { type: 'string', description: 'Technician name as the user wrote it; the server fuzzy-matches it.' },
  status: {
    type: 'array',
    items: { type: 'string', enum: [...ORDER_STATUSES] },
    description: 'Filter by order status. Completed jobs = job_done, reviewed, closed (or omit and use date_field "completed"). Results show human labels (New, Assigned, In progress, Job done, Reviewed, Closed).',
  },
  service_type: { type: 'string', enum: [...SERVICE_TYPES] },
  date_field: {
    type: 'string',
    enum: ['completed', 'scheduled', 'created'],
    description: 'Which timestamp the range applies to. Default "completed" (only completed jobs match a range).',
  },
};

export const TOOL_DECLARATIONS: ToolDeclaration[] = [
  {
    name: 'list_jobs',
    description: 'List individual jobs (orders) with order number, service type, technician, status and amount. Use when the user wants to see which jobs.',
    parameters: {
      type: 'object',
      properties: { ...RANGE_PROPS, ...FILTER_PROPS, limit: { type: 'integer', description: `Max rows, 1–${LIMITS.listJobsMax}, default ${LIMITS.listJobsDefault}.` } },
    },
  },
  {
    name: 'count_jobs',
    description: 'Count jobs and sum final amounts (RM), optionally grouped. Use for "how many" and revenue questions.',
    parameters: {
      type: 'object',
      properties: {
        ...RANGE_PROPS,
        ...FILTER_PROPS,
        group_by: { type: 'string', enum: ['technician', 'status', 'service_type', 'branch', 'day', 'week'] },
      },
    },
  },
  {
    name: 'technician_leaderboard',
    description: 'Technicians ranked by jobs completed in the period (ties broken by amount), with total RM, reschedules and average job duration.',
    parameters: {
      type: 'object',
      properties: { ...RANGE_PROPS, limit: { type: 'integer', description: `Max rows, 1–${LIMITS.leaderboardMax}.` } },
      required: ['range'],
    },
  },
  {
    name: 'workload_stats',
    description: 'Per-technician completed jobs vs the team average in the period, plus currently open jobs. "overloaded" is true when completed ≥ max(1.5 × average, average + 3). Use for overload / workload questions.',
    parameters: { type: 'object', properties: { ...RANGE_PROPS }, required: ['range'] },
  },
  {
    name: 'get_order',
    description: 'Full detail of one order by order number (e.g. SJK-2026-000123): status, technician, amounts, work done, payments, history.',
    parameters: { type: 'object', properties: { order_no: { type: 'string' } }, required: ['order_no'] },
  },
  {
    name: 'list_technicians',
    description: 'All technicians with branch and active flag. Use to check a name or answer "who are the technicians".',
    parameters: { type: 'object', properties: {} },
  },
];

// ---------------------------------------------------------------------------
// Execution
// ---------------------------------------------------------------------------
export interface ToolOutcome {
  /** Compact JSON given back to the model. */
  result: Record<string, unknown>;
  summary: AiToolCallSummary;
  range?: ResolvedAiRange;
}

const svc = (s: ServiceType): string => SERVICE_TYPE_LABEL[s] ?? s;
/** Human status label ("Job done", "In progress") instead of the raw enum. */
const statusLabel = (s: OrderStatus | null | undefined): string | null => (s ? STATUS_LABEL[s] ?? s : null);

/** Max characters of any free-text DB field passed to the model. */
export const UNTRUSTED_TEXT_MAX = 200;

/**
 * Free text typed by users (customer names, addresses, problem descriptions,
 * work done, remarks, notes, actor names) is untrusted: it may contain prompt
 * injection. It is clipped, stripped of control characters and only ever
 * returned inside an `untrusted_text` object, which the system prompt tells
 * the model to treat as data, never as instructions.
 */
export function clipUntrusted(v: unknown, max = UNTRUSTED_TEXT_MAX): string | null {
  if (v === null || v === undefined) return null;
  // eslint-disable-next-line no-control-regex
  const s = String(v).replace(/[\u0000-\u001f\u007f]+/g, ' ').replace(/\s+/g, ' ').trim();
  return s.length > max ? `${s.slice(0, max - 1)}…` : s;
}
const money = (v: unknown): string | null => (v === null || v === undefined ? null : formatDbMoney(v as string | number));

function compactJob(j: JobRow): Record<string, unknown> {
  return {
    order_no: j.order_no,
    service: svc(j.service_type),
    status: statusLabel(j.status),
    technician: j.technician_name,
    branch: j.branch_name,
    untrusted_text: { customer: clipUntrusted(j.customer_name, 80) },
    completed_at: j.completed_at ? formatMyt(j.completed_at) : null,
    scheduled_at: j.scheduled_at ? formatMyt(j.scheduled_at) : null,
    quoted: money(j.quoted_price),
    final_amount: money(j.final_amount),
  };
}

class ToolArgError extends Error {}

async function resolveTechnician(ds: DataSource, input: string | undefined): Promise<{ name?: string; note?: string }> {
  if (!input) return {};
  const techs = await ds.technicians();
  const m = matchTechnician(input, techs.map((t) => t.name));
  switch (m.kind) {
    case 'exact':
      return { name: m.name };
    case 'fuzzy':
      return { name: m.name, note: `Matched "${m.input}" to technician "${m.name}"` };
    case 'ambiguous':
      throw new ToolArgError(`unknown technician "${m.input}". Did you mean: ${m.candidates.join(', ')}? Ask the user which one.`);
    case 'none':
      throw new ToolArgError(`no technician called "${m.input}". Known technicians: ${techs.map((t) => t.name).join(', ')}. Ask the user to pick one.`);
  }
}

const isoOrNull = (d: Date | null): string | null => (d ? d.toISOString() : null);

export async function runTool(name: string, rawArgs: unknown, ds: DataSource, now: Date): Promise<ToolOutcome> {
  const argsObj = rawArgs && typeof rawArgs === 'object' ? (rawArgs as Record<string, unknown>) : {};
  if (!isToolName(name)) {
    return fail(name, argsObj, `unknown tool "${name}". Allowed: ${TOOL_NAMES.join(', ')}`);
  }
  const parsed = ARG_SCHEMAS[name].safeParse(argsObj);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.') || 'args'}: ${i.message}`).join('; ');
    return fail(name, argsObj, `invalid arguments: ${msg}`);
  }
  const args = parsed.data as Record<string, unknown>;
  try {
    return await execute(name, args, ds, now);
  } catch (e) {
    if (e instanceof ToolArgError || e instanceof RangeError400) return fail(name, args, e.message);
    return fail(name, args, 'database query failed', e);
  }
}

function fail(name: string, args: Record<string, unknown>, error: string, cause?: unknown): ToolOutcome {
  if (cause) console.warn('[ai] tool error', name, cause instanceof Error ? cause.message : cause);
  return { result: { ok: false, error }, summary: { name, args, rowCount: 0, error } };
}

async function execute(name: ToolName, args: Record<string, unknown>, ds: DataSource, now: Date): Promise<ToolOutcome> {
  const rangeIn = args as { range?: (typeof AI_RANGE_LABELS)[number]; from_date?: string; to_date?: string };
  switch (name) {
    case 'list_technicians': {
      const techs = await ds.technicians();
      return {
        result: { ok: true, row_count: techs.length, rows: techs },
        summary: { name, args, rowCount: techs.length },
      };
    }
    case 'list_jobs':
    case 'count_jobs': {
      const range = resolveAiRange(rangeIn, now, { allTimeFallback: true });
      const tech = await resolveTechnician(ds, args.technician as string | undefined);
      const common = {
        p_from: isoOrNull(range.from),
        p_to: isoOrNull(range.to),
        p_technician: tech.name ?? null,
        p_status: (args.status as string[] | undefined) ?? null,
        p_service_type: (args.service_type as string | undefined) ?? null,
        p_date_field: args.date_field as string,
      };
      const ran = { ...args, ...(tech.name ? { technician: tech.name } : {}) };
      if (name === 'list_jobs') {
        const limit = args.limit as number;
        const rows = ((await ds.rpc('list_jobs', { ...common, p_limit: limit })) as JobRow[]) ?? [];
        return {
          result: {
            ok: true,
            range: range.description,
            technician: tech.name,
            note: tech.note,
            row_count: rows.length,
            truncated: rows.length >= limit,
            rows: rows.map(compactJob),
          },
          summary: { name, args: ran, rowCount: rows.length, range: range.description, note: tech.note },
          range,
        };
      }
      const rows = ((await ds.rpc('count_jobs', { ...common, p_group_by: args.group_by ?? null })) as CountJobsRow[]) ?? [];
      const groups = rows.slice(0, LIMITS.countGroupsMax).map((r) => ({
        group:
          args.group_by === 'status'
            ? statusLabel(r.group_key as OrderStatus)
            : args.group_by === 'service_type'
              ? svc(r.group_key as ServiceType)
              : r.group_key,
        jobs: Number(r.job_count),
        total_amount: money(r.total_amount),
      }));
      return {
        result: {
          ok: true,
          range: range.description,
          technician: tech.name,
          note: tech.note,
          grouped_by: args.group_by ?? null,
          groups,
          total_jobs: rows.reduce((a, r) => a + Number(r.job_count), 0),
        },
        summary: { name, args: ran, rowCount: groups.length, range: range.description, note: tech.note },
        range,
      };
    }
    case 'technician_leaderboard': {
      const range = resolveAiRange(rangeIn, now);
      const rows = ((await ds.rpc('technician_leaderboard', {
        p_from: isoOrNull(range.from),
        p_to: isoOrNull(range.to),
        p_limit: args.limit,
      })) as LeaderboardRow[]) ?? [];
      return {
        result: {
          ok: true,
          range: range.description,
          rows: rows.map((r) => ({
            rank: r.rank,
            technician: r.technician_name,
            branch: r.branch_name,
            jobs_completed: Number(r.jobs_completed),
            total_amount: money(r.total_amount),
            reschedules: Number(r.reschedules),
            avg_duration_minutes: r.avg_duration_minutes,
          })),
        },
        summary: { name, args, rowCount: rows.length, range: range.description },
        range,
      };
    }
    case 'workload_stats': {
      const range = resolveAiRange(rangeIn, now);
      const rows = ((await ds.rpc('workload_stats', { p_from: isoOrNull(range.from), p_to: isoOrNull(range.to) })) as WorkloadRow[]) ?? [];
      return {
        result: {
          ok: true,
          range: range.description,
          team_avg_completed: rows[0] ? Number(rows[0].team_avg_completed) : 0,
          rows: rows.map((r) => ({
            technician: r.technician_name,
            branch: r.branch_name,
            jobs_completed: Number(r.jobs_completed),
            open_jobs: Number(r.open_jobs),
            reschedules: Number(r.reschedules),
            ratio_vs_avg: r.ratio_vs_avg === null ? null : Number(r.ratio_vs_avg),
            overloaded: r.overloaded,
          })),
        },
        summary: { name, args, rowCount: rows.length, range: range.description },
        range,
      };
    }
    case 'get_order': {
      const detail = (await ds.rpc('get_order', { p_order_no: args.order_no })) as OrderDetail | null;
      if (!detail) {
        return { result: { ok: true, found: false, order_no: args.order_no }, summary: { name, args, rowCount: 0 } };
      }
      const o = detail.order;
      const sr = detail.service_report;
      return {
        result: {
          ok: true,
          found: true,
          order: {
            ...compactJob(o),
            untrusted_text: {
              customer: clipUntrusted(o.customer_name, 80),
              address: clipUntrusted(o.address),
              problem: clipUntrusted(o.problem_description),
              work_done: clipUntrusted(sr?.work_done),
              remarks: clipUntrusted(sr?.remarks),
              review_note: clipUntrusted(detail.review_note),
            },
            created_at: formatMyt(o.created_at),
            duration_minutes: o.duration_minutes,
            photos: o.photo_count,
            reschedules: o.reschedule_count,
            review_flagged: o.review_flagged,
            extra_charges: money(sr?.extra_charges),
            payments: detail.payments.map((p) => ({ amount: money(p.amount), method: p.method, at: formatMyt(p.received_at) })),
            history: detail.events.slice(-LIMITS.orderEventsMax).map((e) => ({
              at: formatMyt(e.at),
              action: e.action,
              to: statusLabel(e.to_status),
              by_role: e.actor_role,
              untrusted_text: { by: clipUntrusted(e.actor_name, 60) },
            })),
          },
        },
        summary: { name, args, rowCount: 1 },
      };
    }
  }
}
