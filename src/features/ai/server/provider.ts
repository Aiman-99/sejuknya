// Provider adapter: one interface ("chat with tools → tool calls or final
// text"), selected by AI_PROVIDER + AI_MODEL. Gemini (free tier) is
// implemented with plain fetch; an OpenAI-compatible provider such as Groq
// would implement the same interface (see docs/ai.md).
import type { ToolDeclaration } from './tools.js';

export interface ToolCall {
  id: string;
  name: string;
  args: Record<string, unknown>;
}

export type ChatMessage =
  | { role: 'user'; text: string }
  /** `raw` keeps the provider's own turn (Gemini thought signatures must be sent back verbatim). */
  | { role: 'assistant'; text?: string; toolCalls?: ToolCall[]; raw?: unknown }
  | { role: 'tool'; results: { id: string; name: string; result: Record<string, unknown> }[] };

export interface ChatRequest {
  system: string;
  messages: ChatMessage[];
  tools: ToolDeclaration[];
  /** false = the model must answer in text now (last round). */
  allowTools: boolean;
  signal?: AbortSignal;
}

export interface ChatResponse {
  text: string;
  toolCalls: ToolCall[];
  raw: unknown;
  model: string;
  usage: { inputTokens: number; outputTokens: number };
}

export interface ChatProvider {
  readonly name: string;
  chat(req: ChatRequest): Promise<ChatResponse>;
}

export type ProviderErrorKind = 'rate_limited' | 'unavailable' | 'bad_model' | 'auth' | 'timeout' | 'other';

export class ProviderError extends Error {
  readonly kind: ProviderErrorKind;
  readonly status?: number;
  readonly retryAfterSec?: number;
  constructor(kind: ProviderErrorKind, message: string, opts: { status?: number; retryAfterSec?: number } = {}) {
    super(message);
    this.kind = kind;
    this.status = opts.status;
    this.retryAfterSec = opts.retryAfterSec;
  }
}

// ---------------------------------------------------------------------------
// Gemini (generateContent + functionDeclarations)
// ---------------------------------------------------------------------------
/** Current free-tier Flash models, tried in order after AI_MODEL. */
// Lite first: on the free tier it answers tool calls in ~1–3 s, while
// gemini-3.5-flash was measured at 15–30 s per call (too slow for a 30 s function).
export const GEMINI_FALLBACK_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash'] as const;
/** Per model call; a slow model gives way to the next one in the chain. */
export const GEMINI_CALL_TIMEOUT_MS = 20_000;
const GEMINI_BASE = 'https://generativelanguage.googleapis.com/v1beta/models';
const VALID_MODEL_ID = /^[a-z0-9][a-z0-9.-]*$/;

interface GeminiPart {
  text?: string;
  thought?: boolean;
  functionCall?: { name: string; args?: Record<string, unknown>; id?: string };
  functionResponse?: { name: string; response: Record<string, unknown>; id?: string };
}
interface GeminiContent {
  role: 'user' | 'model';
  parts: GeminiPart[];
}

export function geminiModelChain(configured: string | undefined): string[] {
  const m = (configured ?? '').trim().replace(/^models\//, '');
  const chain = VALID_MODEL_ID.test(m) ? [m, ...GEMINI_FALLBACK_MODELS] : [...GEMINI_FALLBACK_MODELS];
  return [...new Set(chain)];
}

function toGeminiContents(messages: ChatMessage[]): GeminiContent[] {
  return messages.map((m): GeminiContent => {
    if (m.role === 'user') return { role: 'user', parts: [{ text: m.text }] };
    if (m.role === 'assistant') {
      if (m.raw && typeof m.raw === 'object' && 'parts' in (m.raw as object)) return m.raw as GeminiContent;
      const parts: GeminiPart[] = [];
      if (m.text) parts.push({ text: m.text });
      for (const c of m.toolCalls ?? []) parts.push({ functionCall: { name: c.name, args: c.args } });
      return { role: 'model', parts: parts.length ? parts : [{ text: '' }] };
    }
    return {
      role: 'user',
      parts: m.results.map((r) => ({
        functionResponse: { name: r.name, response: r.result, ...(r.id.startsWith('gen_') ? {} : { id: r.id }) },
      })),
    };
  });
}

const retryAfter = (body: unknown): number | undefined => {
  const s = JSON.stringify(body ?? '');
  const m = /"retryDelay":"(\d+)(?:\.\d+)?s"/.exec(s);
  return m ? Number(m[1]) : undefined;
};

/** One part of a document request: text or an inline file (image / PDF). */
export type DocumentPart = { text: string } | { inlineData: { mimeType: string; data: string } };

export interface JsonRequest {
  system: string;
  parts: DocumentPart[];
  /** Gemini OpenAPI-subset schema (responseSchema). */
  responseSchema: Record<string, unknown>;
  signal?: AbortSignal;
  /** Per model call; defaults to the provider's call timeout. */
  callTimeoutMs?: number;
  maxOutputTokens?: number;
}

export interface JsonResponse {
  /** Raw JSON text as returned by the model (parse + validate it yourself). */
  text: string;
  model: string;
  finishReason?: string;
  usage: { inputTokens: number; outputTokens: number };
}

/** Structured output from a document (Document Understanding). */
export interface DocumentProvider {
  readonly name: string;
  generateJson(req: JsonRequest): Promise<JsonResponse>;
}

interface GeminiJson {
  candidates?: { content?: GeminiContent; finishReason?: string }[];
  usageMetadata?: { promptTokenCount?: number; candidatesTokenCount?: number; thoughtsTokenCount?: number };
  error?: { message?: string; status?: string };
}

export function createGeminiProvider(opts: {
  apiKey: string;
  model?: string;
  fetchImpl?: typeof fetch;
  maxOutputTokens?: number;
  callTimeoutMs?: number;
}): ChatProvider & DocumentProvider {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const defaultTimeoutMs = opts.callTimeoutMs ?? GEMINI_CALL_TIMEOUT_MS;
  const chain = geminiModelChain(opts.model);
  /** Index of the first model that has not failed with a hard error (sticky per instance). */
  let start = 0;

  /** POST generateContent and map HTTP / network failures to ProviderError. */
  async function post(model: string, body: unknown, signal: AbortSignal | undefined, timeoutMs: number): Promise<GeminiJson> {
    let res: Response;
    try {
      res = await fetchImpl(`${GEMINI_BASE}/${model}:generateContent`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-goog-api-key': opts.apiKey },
        body: JSON.stringify(body),
        signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]) : AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      if (e instanceof Error && (e.name === 'AbortError' || e.name === 'TimeoutError')) {
        // Overall deadline → stop; per-call timeout → let the next model try.
        throw new ProviderError(signal?.aborted ? 'timeout' : 'unavailable', `${model} timed out`);
      }
      const cause = e instanceof Error ? `${e.name}: ${e.message}${e.cause instanceof Error ? ` (${e.cause.message})` : ''}` : String(e);
      throw new ProviderError('unavailable', `AI provider unreachable: ${cause}`); // server log only; clients get a generic message
    }
    const json = (await res.json().catch(() => ({}))) as GeminiJson;
    if (!res.ok) {
      const msg = json.error?.message?.slice(0, 200) ?? `HTTP ${res.status}`;
      if (res.status === 429) throw new ProviderError('rate_limited', msg, { status: 429, retryAfterSec: retryAfter(json) });
      if (res.status === 404 || (res.status === 400 && /model/i.test(msg))) throw new ProviderError('bad_model', msg, { status: res.status });
      if (res.status === 401 || res.status === 403) throw new ProviderError('auth', 'AI key rejected', { status: res.status });
      if (res.status >= 500) throw new ProviderError('unavailable', msg, { status: res.status });
      throw new ProviderError('other', msg, { status: res.status });
    }
    return json;
  }

  const usageOf = (json: GeminiJson) => {
    const u = json.usageMetadata ?? {};
    return { inputTokens: u.promptTokenCount ?? 0, outputTokens: (u.candidatesTokenCount ?? 0) + (u.thoughtsTokenCount ?? 0) };
  };
  // Gemini 3.x: minimal thinking keeps latency low.
  const thinking = (model: string) => (/^gemini-3/.test(model) ? { thinkingConfig: { thinkingLevel: 'minimal' } } : {});

  /** Try each model in the chain: skip bad ids for good, move on after 429/5xx/timeouts. */
  async function withFallback<T>(run: (model: string) => Promise<T>): Promise<T> {
    let lastErr: ProviderError | undefined;
    for (let i = start; i < chain.length; i++) {
      try {
        return await run(chain[i]);
      } catch (e) {
        if (!(e instanceof ProviderError)) throw e;
        lastErr = e;
        // Bad model id: skip it for the rest of this instance's life.
        if (e.kind === 'bad_model') {
          if (i === start) start = Math.min(i + 1, chain.length - 1);
          continue;
        }
        // Free-tier quotas are per model, and overloads are per model: try the next one.
        if (e.kind === 'rate_limited' || e.kind === 'unavailable') continue;
        throw e;
      }
    }
    throw lastErr ?? new ProviderError('other', 'no model available');
  }

  async function call(model: string, req: ChatRequest): Promise<ChatResponse> {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: toGeminiContents(req.messages),
      tools: [{ functionDeclarations: req.tools }],
      toolConfig: { functionCallingConfig: { mode: req.allowTools ? 'AUTO' : 'NONE' } },
      generationConfig: {
        temperature: 0.1,
        maxOutputTokens: opts.maxOutputTokens ?? 2048,
        ...thinking(model),
      },
    };
    const json = await post(model, body, req.signal, defaultTimeoutMs);
    const content = json.candidates?.[0]?.content ?? { role: 'model' as const, parts: [] };
    const parts = content.parts ?? [];
    const toolCalls: ToolCall[] = parts
      .filter((p) => p.functionCall)
      .map((p, i) => ({ id: p.functionCall!.id ?? `gen_${i}`, name: p.functionCall!.name, args: p.functionCall!.args ?? {} }));
    const text = parts.filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
    return { text, toolCalls, raw: { role: 'model', parts }, model, usage: usageOf(json) };
  }

  async function callJson(model: string, req: JsonRequest): Promise<JsonResponse> {
    const body = {
      systemInstruction: { parts: [{ text: req.system }] },
      contents: [{ role: 'user', parts: req.parts }],
      generationConfig: {
        temperature: 0,
        maxOutputTokens: req.maxOutputTokens ?? opts.maxOutputTokens ?? 2048,
        responseMimeType: 'application/json',
        responseSchema: req.responseSchema,
        ...thinking(model),
      },
    };
    const json = await post(model, body, req.signal, req.callTimeoutMs ?? defaultTimeoutMs);
    const cand = json.candidates?.[0];
    const text = (cand?.content?.parts ?? []).filter((p) => p.text && !p.thought).map((p) => p.text).join('').trim();
    return { text, model, finishReason: cand?.finishReason, usage: usageOf(json) };
  }

  return {
    name: 'gemini',
    chat: (req) => withFallback((model) => call(model, req)),
    generateJson: (req) => withFallback((model) => callJson(model, req)),
  };
}

export function createProvider(
  env: Record<string, string | undefined>,
  fetchImpl?: typeof fetch,
): (ChatProvider & DocumentProvider) | null {
  const provider = (env.AI_PROVIDER ?? 'gemini').trim().toLowerCase();
  const apiKey = env.AI_API_KEY?.trim();
  if (!apiKey) return null;
  if (provider === 'gemini' || provider === 'google' || provider === '') {
    return createGeminiProvider({ apiKey, model: env.AI_MODEL, fetchImpl });
  }
  // Groq (OpenAI-compatible /chat/completions) would slot in here.
  return null;
}
