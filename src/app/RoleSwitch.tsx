import { useNavigate } from 'react-router';
import { ADMIN_ACTOR, MANAGER_ACTOR, ROLE_HOME, technicianActor, useActor } from './actor';
import { useReferenceData } from './referenceData';

/** Header control: Admin / Manager / Technician (pick a seeded technician by name). */
export function RoleSwitch() {
  const actor = useActor();
  const { technicians, status } = useReferenceData();
  const navigate = useNavigate();

  const value = actor.role === 'technician' ? `tech:${actor.technicianId ?? ''}` : actor.role;
  const activeTechs = technicians.filter((t) => t.active);
  const missingTech = actor.role === 'technician' && !activeTechs.some((t) => t.id === actor.technicianId);

  function onChange(v: string) {
    let next;
    if (v === 'admin') next = ADMIN_ACTOR;
    else if (v === 'manager') next = MANAGER_ACTOR;
    else {
      const t = technicians.find((x) => `tech:${x.id}` === v);
      if (!t) return;
      next = technicianActor(t);
    }
    actor.setActor(next);
    navigate(ROLE_HOME[next.role]);
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor="role-switch" className="text-xs font-medium whitespace-nowrap text-slate-500 max-sm:sr-only">
        Acting as
      </label>
      <select
        id="role-switch"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="min-h-10 touch:min-h-11 max-w-[14rem] min-w-0 truncate rounded-md border border-slate-300 bg-white py-1.5 pr-8 pl-2.5 text-sm font-medium text-slate-900 focus:border-brand-500 focus:ring-2 focus:ring-brand-200 focus:outline-none"
      >
        <option value="admin">Admin</option>
        <option value="manager">Manager</option>
        <optgroup label={status === 'loading' ? 'Technician (loading…)' : 'Technician'}>
          {missingTech && <option value={value}>{actor.name}</option>}
          {activeTechs.map((t) => (
            <option key={t.id} value={`tech:${t.id}`}>
              Technician · {t.name}
            </option>
          ))}
        </optgroup>
      </select>
    </div>
  );
}
