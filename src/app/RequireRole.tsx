import type { ReactNode } from 'react';
import type { ActorRole } from '../types/domain';
import { ADMIN_ACTOR, MANAGER_ACTOR, ROLE_LABEL, useActor } from './actor';
import { Button } from './ui';

/** Shows a friendly notice when the current mock role may not use a page. */
export function RequireRole({ roles, children }: { roles: readonly ActorRole[]; children: ReactNode }) {
  const actor = useActor();
  if (roles.includes(actor.role)) return <>{children}</>;
  const target = roles[0];
  return (
    <div className="mx-auto max-w-md rounded-lg border border-slate-200 bg-white p-6 text-center shadow-sm">
      <p className="font-medium text-slate-900">This page is for {roles.map((r) => ROLE_LABEL[r]).join(' / ')}</p>
      <p className="mt-1 text-sm text-slate-500">
        You are acting as {ROLE_LABEL[actor.role]} ({actor.name}). Switch role in the header to continue.
      </p>
      {target !== 'technician' && (
        <Button
          className="mt-4"
          onClick={() => actor.setActor(target === 'admin' ? ADMIN_ACTOR : MANAGER_ACTOR)}
        >
          Switch to {ROLE_LABEL[target]}
        </Button>
      )}
    </div>
  );
}
