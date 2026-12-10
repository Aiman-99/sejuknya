import { PageHeader } from './ui';

/** Stub page for routes owned by other agents. */
export function Placeholder({ title, owner, children }: { title: string; owner: string; children?: React.ReactNode }) {
  return (
    <div>
      <PageHeader title={title} />
      <div className="rounded-lg border border-dashed border-slate-300 bg-white px-6 py-12 text-center">
        <p className="font-medium text-slate-800">Coming soon</p>
        <p className="mt-1 text-sm text-slate-500">This screen is being built by {owner}.</p>
        {children}
      </div>
    </div>
  );
}
