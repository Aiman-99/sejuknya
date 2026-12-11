import type { SupervisorAlert } from './rules';

const chipClass = (high: boolean) =>
  `inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium whitespace-nowrap ring-1 ring-inset ${
    high ? 'bg-red-50 text-red-800 ring-red-200' : 'bg-amber-50 text-amber-900 ring-amber-200'
  }`;

/** Compact supervisor alert chips for list rows. Text label + icon, never colour alone. */
export function AlertChips({ alerts }: { alerts: readonly SupervisorAlert[] }) {
  if (alerts.length === 0) return null;
  return (
    <ul className="flex flex-wrap gap-1" aria-label="Supervisor alerts">
      {alerts.map((a) => (
        <li key={a.code} className={chipClass(a.severity === 'high')} title={a.detail}>
          <span aria-hidden="true">⚠</span>
          {a.title}
          <span className="sr-only">{`: ${a.detail}`}</span>
        </li>
      ))}
    </ul>
  );
}
