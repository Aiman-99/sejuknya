// Operations Query Window: managers ask questions about job data in plain
// language. Answers come from /api/ai/query (whitelisted read-only tools).
import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react';
import { Button, PageHeader, Spinner, inputClass } from '../../app/ui';
import { askAi } from './api';
import { AnswerText } from './AnswerText';
import { EXAMPLE_QUESTIONS, MAX_QUESTION_CHARS, type AiErrorResponse, type AiHistoryTurn, type AiQueryResponse } from './contract';

interface Exchange {
  id: number;
  question: string;
  state: 'loading' | 'done' | 'error';
  response?: AiQueryResponse;
  error?: AiErrorResponse & { status: number };
}

const TOOL_LABEL: Record<string, string> = {
  list_jobs: 'List jobs',
  count_jobs: 'Count jobs',
  technician_leaderboard: 'Technician leaderboard',
  workload_stats: 'Workload vs team average',
  get_order: 'Order detail',
  list_technicians: 'List technicians',
};

const formatArgs = (args: Record<string, unknown>): string =>
  Object.entries(args)
    .filter(([, v]) => v !== undefined && v !== null)
    .map(([k, v]) => `${k}: ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    .join(' · ');

function HowIGotThis({ r }: { r: AiQueryResponse }) {
  return (
    <details className="group mt-3 rounded-md border border-slate-200 bg-slate-50 text-sm">
      <summary className="cursor-pointer list-none px-3 py-2 font-medium touch:py-3 text-slate-700 select-none hover:text-slate-900">
        <span className="mr-1 inline-block transition-transform group-open:rotate-90" aria-hidden>›</span>
        How I got this
      </summary>
      <div className="space-y-2 border-t border-slate-200 px-3 py-2 text-slate-700">
        {r.toolCalls.length === 0 ? (
          <p>{r.refused ? 'No data was read: the question is outside what this assistant may do.' : 'No data tools were needed.'}</p>
        ) : (
          <ol className="space-y-1.5">
            {r.toolCalls.map((t, i) => (
              <li key={i}>
                <span className="font-medium text-slate-900">{TOOL_LABEL[t.name] ?? t.name}</span>{' '}
                <span className="text-slate-500">({t.name})</span>
                {' → '}
                {t.error ? <span className="text-red-700">{t.error}</span> : <span>{t.rowCount} row{t.rowCount === 1 ? '' : 's'}</span>}
                {formatArgs(t.args) && <div className="font-mono text-xs break-words text-slate-500">{formatArgs(t.args)}</div>}
                {t.note && <div className="text-xs text-amber-800">{t.note}</div>}
              </li>
            ))}
          </ol>
        )}
        {r.range && (
          <p className="text-xs text-slate-500">
            Date range (Malaysia time): {r.range.description}
          </p>
        )}
        <p className="text-xs text-slate-500">
          Model: {r.model} · {(r.latencyMs / 1000).toFixed(1)} s{r.cached ? ' · cached' : ''}. Read-only queries; the AI never writes SQL.
        </p>
      </div>
    </details>
  );
}

function BusyNotice({ seconds, onRetry }: { seconds: number; onRetry: () => void }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) return;
    const t = setTimeout(() => setLeft((s) => s - 1), 1000);
    return () => clearTimeout(t);
  }, [left]);
  return (
    <div role="status" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-900">
      <p className="font-medium">AI is busy, try again in a minute.</p>
      <p className="mt-0.5 text-amber-800">The free AI tier has a per-minute limit.</p>
      <Button variant="secondary" className="mt-2" onClick={onRetry} disabled={left > 0}>
        {left > 0 ? `Try again in ${left}s` : 'Try again'}
      </Button>
    </div>
  );
}

export function AskPage() {
  const [items, setItems] = useState<Exchange[]>([]);
  const [draft, setDraft] = useState('');
  const nextId = useRef(1);
  const endRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const busy = items.some((i) => i.state === 'loading');

  useEffect(() => {
    endRef.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' });
  }, [items]);

  const historyFrom = (list: Exchange[]): AiHistoryTurn[] =>
    list
      .filter((i) => i.state === 'done' && i.response && !i.response.refused)
      .slice(-3)
      .flatMap((i) => [
        { role: 'user' as const, text: i.question },
        { role: 'assistant' as const, text: i.response!.answer },
      ]);

  async function run(question: string, replaceId?: number) {
    const q = question.trim();
    if (!q || busy) return;
    const id = replaceId ?? nextId.current++;
    const prior = items.filter((i) => i.id !== id);
    const history = historyFrom(prior.filter((i) => i.id < id));
    setItems((list) =>
      replaceId ? list.map((i) => (i.id === id ? { id, question: q, state: 'loading' } : i)) : [...list, { id, question: q, state: 'loading' }],
    );
    setDraft('');
    const res = await askAi(q, history);
    setItems((list) =>
      list.map((i) =>
        i.id !== id ? i : res.ok ? { ...i, state: 'done', response: res.data } : { ...i, state: 'error', error: { ...res.error, status: res.status } },
      ),
    );
    inputRef.current?.focus();
  }

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    void run(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      void run(draft);
    }
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Ask AI"
        subtitle="Ask about jobs, technicians and orders. Answers come only from the job records (read-only)."
        actions={
          items.length > 0 && (
            <Button variant="ghost" onClick={() => setItems([])} disabled={busy}>
              Clear
            </Button>
          )
        }
      />

      <div className="mb-4">
        <p className="mb-2 text-xs font-medium tracking-wide text-slate-500 uppercase">Try asking</p>
        <div className="flex flex-wrap gap-2">
          {EXAMPLE_QUESTIONS.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void run(q)}
              disabled={busy}
              className="rounded-full border border-slate-300 bg-white px-3 py-1.5 text-left text-sm text-slate-700 hover:border-brand-500 hover:text-brand-700 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {q}
            </button>
          ))}
        </div>
      </div>

      <div className="space-y-4" aria-live="polite">
        {items.length === 0 && (
          <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-8 text-center text-sm text-slate-500">
            Pick a question above or type your own. Dates like “today”, “this week” and “last week” use Malaysia time (Mon–Sun weeks).
          </div>
        )}
        {items.map((it) => (
          <div key={it.id} className="space-y-2">
            <div className="flex justify-end">
              <p className="max-w-[85%] rounded-lg bg-brand-600 px-3.5 py-2 text-sm whitespace-pre-wrap text-white">{it.question}</p>
            </div>
            <div className="max-w-[95%] rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
              {it.state === 'loading' && <Spinner small label="Checking the job records…" />}
              {it.state === 'done' && it.response && (
                <>
                  <AnswerText text={it.response.answer} />
                  <HowIGotThis r={it.response} />
                </>
              )}
              {it.state === 'error' && it.error && (
                it.error.status === 429 || it.error.error === 'busy' ? (
                  <BusyNotice seconds={Math.min(it.error.retryAfterSec ?? 30, 60)} onRetry={() => void run(it.question, it.id)} />
                ) : (
                  <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-900">
                    <p className="font-medium">{it.error.error === 'bad_request' ? 'Please check your question' : 'Could not get an answer'}</p>
                    <p className="mt-0.5">{it.error.message}</p>
                    {it.error.error !== 'bad_request' && (
                      <Button variant="secondary" className="mt-2" onClick={() => void run(it.question, it.id)} disabled={busy}>
                        Try again
                      </Button>
                    )}
                  </div>
                )
              )}
            </div>
          </div>
        ))}
        <div ref={endRef} />
      </div>

      <form onSubmit={onSubmit} className="sticky bottom-0 mt-6 border-t border-slate-200 bg-slate-50/95 pt-3 pb-4 backdrop-blur">
        <label htmlFor="ai-question" className="sr-only">
          Your question
        </label>
        <div className="flex items-end gap-2">
          <textarea
            id="ai-question"
            ref={inputRef}
            rows={2}
            value={draft}
            maxLength={MAX_QUESTION_CHARS}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
            placeholder="e.g. How many repair jobs did John complete this month?"
            className={`${inputClass} resize-none`}
            aria-describedby="ai-question-hint"
          />
          <Button type="submit" busy={busy} disabled={!draft.trim()}>
            Ask
          </Button>
        </div>
        <p id="ai-question-hint" className="mt-1 flex justify-between text-xs text-slate-500">
          <span>Enter to send, Shift+Enter for a new line. Read-only: the assistant cannot change orders.</span>
          <span>
            {draft.length}/{MAX_QUESTION_CHARS}
          </span>
        </p>
      </form>
    </div>
  );
}
