// POST /api/ai/extract — Document Understanding (thin Vercel wrapper).
// Body: { fileBase64, mime, fileName }. Returns extracted job-sheet fields for
// the admin to check in the Create Order form; nothing is saved here.
// The pipeline lives in src/features/ai/server/extract.ts.
import { createExtractDeps } from '../../src/features/ai/server/deps.js';
import { handleExtract } from '../../src/features/ai/server/extract.js';

const json = (status: number, body: unknown, headers: Record<string, string> = {}): Response =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

export async function POST(request: Request): Promise<Response> {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'bad_request', message: 'Send JSON: { "fileBase64": "…", "mime": "image/jpeg" }' });
  }
  const clientId = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() || 'anon';
  const result = await handleExtract(body, createExtractDeps(process.env), { clientId });
  const extra: Record<string, string> =
    result.status === 429 && 'retryAfterSec' in result.body && result.body.retryAfterSec
      ? { 'retry-after': String(result.body.retryAfterSec) }
      : {};
  return json(result.status, result.body, extra);
}

export function GET(): Response {
  return json(405, { error: 'method_not_allowed', message: 'Use POST with { fileBase64, mime, fileName }.' }, { allow: 'POST' });
}
