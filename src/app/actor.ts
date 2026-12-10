// Mock login: the chosen role + actor name is stored in localStorage and
// passed as p_actor_role / p_actor_name to every RPC (see AGENTS.md §5).
import { createContext, useContext } from 'react';
import { ACTOR_ROLES, type ActorRole, type Uuid } from '../types/domain';

export interface Actor {
  role: ActorRole;
  /** Written to order_events.actor_name. For technicians: the unique technician name. */
  name: string;
  /** Set only when role === 'technician'. */
  technicianId: Uuid | null;
}

/** Same names the seed uses, so demo history reads consistently. */
export const ADMIN_ACTOR: Actor = { role: 'admin', name: 'Aisyah (Admin)', technicianId: null };
export const MANAGER_ACTOR: Actor = { role: 'manager', name: 'Mr. Tan (Manager)', technicianId: null };

export const ACTOR_STORAGE_KEY = 'sejuk.actor';

export const ROLE_LABEL: Record<ActorRole, string> = {
  admin: 'Admin',
  technician: 'Technician',
  manager: 'Manager',
};

export const ROLE_HOME: Record<ActorRole, string> = {
  admin: '/admin',
  technician: '/tech',
  manager: '/manager',
};

export const technicianActor = (t: { id: Uuid; name: string }): Actor => ({
  role: 'technician',
  name: t.name,
  technicianId: t.id,
});

export function parseActor(raw: string | null): Actor | null {
  if (!raw) return null;
  try {
    const v: unknown = JSON.parse(raw);
    if (!v || typeof v !== 'object') return null;
    const o = v as Record<string, unknown>;
    const role = o.role;
    if (typeof role !== 'string' || !(ACTOR_ROLES as readonly string[]).includes(role)) return null;
    if (typeof o.name !== 'string' || o.name.trim() === '') return null;
    const technicianId = typeof o.technicianId === 'string' ? o.technicianId : null;
    if (role === 'technician' && !technicianId) return null;
    return { role: role as ActorRole, name: o.name, technicianId: role === 'technician' ? technicianId : null };
  } catch {
    return null;
  }
}

export function loadActor(): Actor {
  try {
    return parseActor(localStorage.getItem(ACTOR_STORAGE_KEY)) ?? ADMIN_ACTOR;
  } catch {
    return ADMIN_ACTOR;
  }
}

export function saveActor(actor: Actor): void {
  try {
    localStorage.setItem(ACTOR_STORAGE_KEY, JSON.stringify(actor));
  } catch {
    /* storage unavailable (private mode): keep in memory only */
  }
}

/** RPC args for the current actor. */
export const actorArgs = (a: Actor): { p_actor_role: ActorRole; p_actor_name: string } => ({
  p_actor_role: a.role,
  p_actor_name: a.name,
});

export interface ActorContextValue {
  actor: Actor;
  setActor: (a: Actor) => void;
}

export const ActorContext = createContext<ActorContextValue | null>(null);

/** Current mock-login actor: { role, name, technicianId } plus setActor. */
export function useActor(): Actor & { setActor: (a: Actor) => void } {
  const ctx = useContext(ActorContext);
  if (!ctx) throw new Error('useActor must be used inside <ActorProvider>');
  return { ...ctx.actor, setActor: ctx.setActor };
}
