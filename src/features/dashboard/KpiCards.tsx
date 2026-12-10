import type { KpiCardModel, Tone } from './metrics';

const TONE: Record<Tone, string> = {
  good: 'text-emerald-700',
  bad: 'text-red-700',
  neutral: 'text-slate-600',
};

export function KpiCards({ cards, compareLabel, busy }: { cards: readonly KpiCardModel[]; compareLabel: string; busy?: boolean }) {
  return (
    <ul
      aria-label="Key figures"
      aria-busy={busy || undefined}
      className={`grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-5 ${busy ? 'opacity-60' : ''}`}
    >
      {cards.map((c) => (
        <li key={c.id} className="rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-sm">
          <p className="text-xs font-medium tracking-wide text-slate-500 uppercase">{c.label}</p>
          <p className="mt-1 text-2xl font-semibold text-slate-900 tabular-nums" data-testid={`kpi-${c.id}`}>{c.value}</p>
          <p className="mt-0.5 text-xs text-slate-500">{c.hint}</p>
          <p className={`mt-2 text-xs font-medium ${c.change ? TONE[c.change.tone] : 'text-slate-400'}`}>
            {c.change ? (
              <>
                <span aria-hidden="true">{c.change.text}</span>
                <span className="sr-only">{c.change.spoken}</span>{' '}
                <span className="font-normal text-slate-500">{compareLabel}</span>
              </>
            ) : (
              <span className="font-normal">No comparison</span>
            )}
          </p>
        </li>
      ))}
    </ul>
  );
}
