// Production wiring for handle(): PostgREST calls with the ANON key only
// (read RPCs are SECURITY INVOKER; anon can read but not write), the AI
// provider from env, and best-effort logging to ai_logs via log_ai_request().
// Takes an env object instead of reading process.env so it runs in Vercel,
// the Vite dev server and tests alike.
import type { AiLogEntry, HandlerDeps } from './handler.js';
import { AnswerCache, RateLimiter } from './handler.js';
import type { ExtractDeps } from './extract.js';
import { createProvider } from './provider.js';
import type { DataSource, ReadRpc, TechnicianInfo } from './tools.js';

export type Env = Record<string, string | undefined>;

const RPC_TIMEOUT_MS = 8_000;
const LOG_TIMEOUT_MS = 1_500;

export function createSupabaseReader(url: string, anonKey: string, fetchImpl: typeof fetch = fetch): DataSource {
  const base = url.replace(/\/+$/, '');
  const headers = { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' };
  let techCache: { at: number; rows: TechnicianInfo[] } | null = null;

  async function rpc(name: ReadRpc, args: Record<string, unknown>): Promise<unknown> {
    const res = await fetchImpl(`${base}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers,
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => ({}))) as { message?: string };
      throw new Error(`rpc ${name} failed (${res.status}): ${body.message ?? ''}`.trim());
    }
    return res.json();
  }

  async function technicians(): Promise<TechnicianInfo[]> {
    if (techCache && Date.now() - techCache.at < 60_000) return techCache.rows;
    const res = await fetchImpl(`${base}/rest/v1/technicians?select=name,active,branches(name)&order=name`, {
      headers,
      signal: AbortSignal.timeout(RPC_TIMEOUT_MS),
    });
    if (!res.ok) throw new Error(`technicians read failed (${res.status})`);
    const rows = (await res.json()) as { name: string; active: boolean; branches: { name: string } | null }[];
    const out = rows.map((r) => ({ name: r.name, active: r.active, branch: r.branches?.name ?? '' }));
    techCache = { at: Date.now(), rows: out };
    return out;
  }

  return { rpc, technicians };
}

/** Insert into ai_logs through the SECURITY DEFINER RPC. Silently ignores failures (e.g. table not created yet). */
export function createLogger(url: string, anonKey: string, fetchImpl: typeof fetch = fetch) {
  const base = url.replace(/\/+$/, '');
  return async (e: AiLogEntry): Promise<void> => {
    try {
      await fetchImpl(`${base}/rest/v1/rpc/log_ai_request`, {
        method: 'POST',
        headers: { apikey: anonKey, Authorization: `Bearer ${anonKey}`, 'content-type': 'application/json' },
        body: JSON.stringify({
          p_question: e.question,
          p_answer: e.answer,
          p_status: e.status,
          p_model: e.model,
          p_tool_calls: e.toolCalls,
          p_input_tokens: e.inputTokens,
          p_output_tokens: e.outputTokens,
          p_latency_ms: e.latencyMs,
          p_error: e.error ?? null,
        }),
        signal: AbortSignal.timeout(LOG_TIMEOUT_MS),
      });
    } catch {
      /* ignored */
    }
  };
}

// Module-level so they survive across requests on a warm instance.
const cache = new AnswerCache();
const limiter = new RateLimiter(12);

export function createDeps(env: Env, fetchImpl: typeof fetch = fetch): HandlerDeps | null {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  if (!url || !anonKey) return null;
  return {
    provider: createProvider(env, fetchImpl),
    data: createSupabaseReader(url, anonKey, fetchImpl),
    log: createLogger(url, anonKey, fetchImpl),
    cache,
    limiter,
  };
}

// Document Understanding (/api/ai/extract): the provider plus optional logging.
// Supabase is not needed to read a document, so it works without it (no log).
const extractLimiter = new RateLimiter(6);

export function createExtractDeps(env: Env, fetchImpl: typeof fetch = fetch): ExtractDeps {
  const url = env.SUPABASE_URL ?? env.VITE_SUPABASE_URL;
  const anonKey = env.SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
  return {
    provider: createProvider(env, fetchImpl),
    log: url && anonKey ? createLogger(url, anonKey, fetchImpl) : undefined,
    limiter: extractLimiter,
  };
}
