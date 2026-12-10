import { NavLink, Outlet } from 'react-router';
import { supabaseConfigured } from '../lib/supabase';
import { ROLE_LABEL, useActor } from './actor';
import { NAV_BY_ROLE } from './nav';
import { RoleSwitch } from './RoleSwitch';
import { RouteBoundary } from './RouteBoundary';
import { NotificationBell } from '../features/notifications/NotificationBell';

export function Layout() {
  const actor = useActor();
  const nav = NAV_BY_ROLE[actor.role];
  // Technicians are on phones: one nav item, so drop the nav row on small screens.
  const isTech = actor.role === 'technician';

  return (
    <div className="min-h-dvh">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2"
      >
        Skip to content
      </a>
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 sm:px-6">
          <div className="flex items-baseline gap-2">
            <span className="text-base font-semibold tracking-tight text-slate-900">Sejuknya</span>
            <span className="hidden text-xs text-slate-500 sm:inline">Service Ops</span>
          </div>
          <nav
            aria-label="Main"
            className={`order-3 -mx-1 w-full gap-1 overflow-x-auto md:order-none md:flex md:w-auto ${isTech ? 'hidden' : 'flex'}`}
          >
            {nav.map((item) => (
              <NavLink
                key={item.to}
                to={item.to}
                end={item.end}
                className={({ isActive }) =>
                  `tap inline-flex items-center justify-center rounded-md px-3 py-1.5 text-sm font-medium whitespace-nowrap ${
                    isActive ? 'bg-brand-50 text-brand-800' : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`
                }
              >
                {item.label}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex min-w-0 items-center gap-3">
            <span className="hidden text-xs text-slate-500 lg:inline" title="Written as actor on every action">
              {ROLE_LABEL[actor.role]}: <span className="font-medium text-slate-700">{actor.name}</span>
            </span>
            <NotificationBell />
            <RoleSwitch />
          </div>
        </div>
      </header>
      {!supabaseConfigured && (
        <div role="alert" className="bg-amber-100 px-4 py-2 text-center text-sm text-amber-900">
          Supabase is not configured: set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY in .env.local.
        </div>
      )}
      <main id="main" className={`mx-auto max-w-7xl px-4 sm:px-6 ${isTech ? 'py-4 sm:py-6' : 'py-6'}`}>
        <RouteBoundary>
          <Outlet />
        </RouteBoundary>
      </main>
    </div>
  );
}
