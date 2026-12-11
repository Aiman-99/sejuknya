// "Supervisor alerts" banner for the order detail page. Rules are local and
// always shown; "Explain with AI" asks /api/ai/query (get_order tool) for prose.
import { useEffect, useRef, useState } from 'react';
import { Button } from '../../app/ui';
import { askAi } from '../ai/api';
import { AnswerText } from '../ai/AnswerText';
import { explainQuestion, type SupervisorAlert } from './rules';

type Explain =
  | { state: 'idle' }
  | { state: 'loading' }
  | { state: 'done'; answer: string }
  | { state: 'error'; message: string };

export function SupervisorBanner({ orderNo, alerts, basePath }: {
  orderNo: string;
  alerts: readonly SupervisorAlert[];
  basePath: string;
}) {
  const [explain, setExplain] = useState<Explain>({ state: 'idle' });
  const abortRef = useRef<AbortController | null>(null);
  useEffect(() => () => abortRef.current?.abort(), []);

  if (alerts.length === 0) return null;
  const high = alerts.some((a) => a.severity === 'high');

  async function run() {
    abortRef.current?.abort();
    const ctrl = new AbortController();
    abortRef.current = ctrl;
    setExplain({ state: 'loading' });
    try {
      const res = await askAi(explainQuestion(orderNo, alerts), [], ctrl.signal);
      if (res.ok) setExplain({ state: 'done', answer: res.data.answer });
      else if (res.status === 429 || res.error.error === 'busy')
        setExplain({ state: 'error', message: 'AI is busy, try again in a minute. The alerts above do not need AI.' });
      else setExplain({ state: 'error', message: res.error.message || 'AI explanation is unavailable right now.' });
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') return;
      setExplain({ state: 'error', message: 'AI explanation is unavailable right now.' });
    }
  }

  return (
    <section
      aria-labelledby="supervisor-alerts-title"
      className={`rounded-lg border p-4 ${high ? 'border-red-200 bg-red-50' : 'border-amber-200 bg-amber-50'}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <h2 id="supervisor-alerts-title" className="flex items-center gap-2 text-sm font-semibold text-slate-900">
            <span aria-hidden="true">⚠</span>
            Supervisor alerts ({alerts.length})
          </h2>
          <p className="text-xs text-slate-600">Automatic checks on the completed job. Review before approving.</p>
        </div>
        <Button variant="secondary" busy={explain.state === 'loading'} onClick={() => void run()}>
          {explain.state === 'done' ? 'Explain again' : 'Explain with AI'}
        </Button>
      </div>
      <ul className="mt-3 space-y-2">
        {alerts.map((a) => (
          <li key={a.code} className="text-sm text-slate-900">
            <span
              className={`mr-2 inline-block rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase ${
                a.severity === 'high' ? 'bg-red-100 text-red-800' : 'bg-amber-100 text-amber-900'
              }`}
            >
              {a.severity}
            </span>
            <strong>{a.title}</strong>: {a.detail}
          </li>
        ))}
      </ul>
      <div aria-live="polite">
        {explain.state === 'loading' && <p className="mt-3 text-sm text-slate-600">Asking AI…</p>}
        {explain.state === 'done' && (
          <div className="mt-3 rounded-md border border-slate-200 bg-white p-3">
            <p className="mb-1 text-xs font-medium text-slate-500">AI explanation</p>
            <AnswerText text={explain.answer} basePath={`${basePath}/orders`} />
          </div>
        )}
        {explain.state === 'error' && (
          <p role="status" className="mt-3 text-sm text-slate-700">{explain.message}</p>
        )}
      </div>
    </section>
  );
}
