// POST /api/ai/query — Operations Query Window (thin Vercel wrapper).
// The pipeline lives in src/features/ai/server/handler.ts so it can be unit
// tested and reused by the Vite dev middleware. Secrets stay server-side:
// AI_API_KEY for the model, the Supabase ANON key for read-only RPCs.
import { createDeps } from '../../src/features/ai/server/deps.js';
import { handle } from '../../src/features/ai/server/handler.js';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function POST(request: Request): Promise<Response> {
  const deps = createDeps(process.env);
  if (!deps) return json(503, { error: 'not_configured', message: 'Supabase is not configured on the server.' });
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'bad_request', message: 'Send JSON: { "question": "…" }' });
  }
  const clientId = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
  const result = await handle(body, deps, { clientId });
  const extra: Record<string, string> =
    result.status === 429 && 'retryAfterSec' in result.body && result.body.retryAfterSec
      ? { 'retry-after': String(result.body.retryAfterSec) }
      : {};
  return json(result.status, result.body, extra);
}

export function GET(): Response {
  return json(405, { error: 'method_not_allowed', message: 'Use POST with { "question": "…" }.' }, { allow: 'POST' });
}
