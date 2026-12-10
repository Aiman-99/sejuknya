// Browser client for POST /api/ai/query.
import type { AiErrorResponse, AiHistoryTurn, AiQueryResponse } from './contract';

export type AskResult =
  | { ok: true; data: AiQueryResponse }
  | { ok: false; status: number; error: AiErrorResponse };

export async function askAi(question: string, history: AiHistoryTurn[] = [], signal?: AbortSignal): Promise<AskResult> {
  let res: Response;
  try {
    res = await fetch('/api/ai/query', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ question, history }),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return { ok: false, status: 0, error: { error: 'upstream', message: 'Could not reach the server. Check your connection and try again.' } };
  }
  const body = (await res.json().catch(() => null)) as AiQueryResponse | AiErrorResponse | null;
  if (res.ok && body && 'answer' in body) return { ok: true, data: body };
  const err: AiErrorResponse =
    body && 'error' in body
      ? body
      : { error: res.status === 429 ? 'busy' : 'upstream', message: res.status === 429 ? 'AI is busy, try again in a minute.' : `Unexpected response (HTTP ${res.status}).` };
  if (res.status === 429 && !err.retryAfterSec) {
    const ra = Number(res.headers.get('retry-after'));
    if (ra > 0) err.retryAfterSec = ra;
  }
  return { ok: false, status: res.status, error: err };
}
