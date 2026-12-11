// Manager notification bell (header). Owned by sejuk-notifications.
// Count = job_done notifications for the manager audience that are still
// pending. The dropdown lists them and links to the order; opening an item
// marks it read (mark_notification -> 'sent', i.e. acknowledged in-app).
// Renders nothing for other roles, so Layout can include it unconditionally.

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type CSSProperties } from 'react';
import { createPortal } from 'react-dom';
import { Link, useLocation } from 'react-router';
import { useActor } from '../../app/actor';
import { formatMyt } from '../../lib/dates';
import { listManagerInbox, markNotification, type ManagerInboxItem } from './api';
import { panelPosition } from './model';
import { flagTitlesFromMessage } from '../supervisor/rules';

const POLL_MS = 60_000;
export function NotificationBell() {
  const actor = useActor();
  if (actor.role !== 'manager') return null;
  return <ManagerBell />;
}

type Inbox = { items: ManagerInboxItem[]; total: number; error: string | null };

function ManagerBell() {
  const [inbox, setInbox] = useState<Inbox | null>(null);
  const [open, setOpen] = useState(false);
  const [nonce, setNonce] = useState(0);
  const location = useLocation();
  const wrapRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties | null>(null);
  const menuId = useId();

  const refresh = useCallback(() => setNonce((n) => n + 1), []);

  useEffect(() => {
    let alive = true;
    listManagerInbox().then(
      (r) => alive && setInbox({ ...r, error: null }),
      (e: unknown) =>
        alive &&
        setInbox((prev) => ({
          items: prev?.items ?? [],
          total: prev?.total ?? 0,
          error: e instanceof Error ? e.message : 'Could not load notifications',
        })),
    );
    return () => {
      alive = false;
    };
  }, [nonce, location.pathname]);

  useEffect(() => {
    const t = window.setInterval(refresh, POLL_MS);
    window.addEventListener('focus', refresh);
    return () => {
      window.clearInterval(t);
      window.removeEventListener('focus', refresh);
    };
  }, [refresh]);

  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const btn = wrapRef.current;
      if (!btn) return;
      const header = btn.closest('header');
      const r = btn.getBoundingClientRect();
      setPos(panelPosition(r, header ? header.getBoundingClientRect().bottom : r.bottom, window.innerWidth));
    };
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (wrapRef.current?.contains(t) || panelRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('pointerdown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('pointerdown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  const markRead = (ids: string[]) => {
    setInbox((prev) =>
      prev
        ? { ...prev, items: prev.items.filter((i) => !ids.includes(i.id)), total: Math.max(0, prev.total - ids.length) }
        : prev,
    );
    void Promise.allSettled(ids.map((id) => markNotification(id, 'sent'))).then(refresh);
  };

  const count = inbox?.total ?? 0;
  const label = count === 0 ? 'Notifications, none unread' : `Notifications, ${count} unread`;

  return (
    <div ref={wrapRef} className="relative">
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((o) => !o)}
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-md text-slate-600 hover:bg-slate-100 hover:text-slate-900"
      >
        <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9" />
          <path d="M10.3 21a1.94 1.94 0 0 0 3.4 0" />
        </svg>
        {count > 0 && (
          <span aria-hidden className="absolute -top-0.5 -right-0.5 min-w-5 rounded-full bg-red-600 px-1 text-center text-[11px] leading-5 font-semibold text-white">
            {count > 99 ? '99+' : count}
          </span>
        )}
      </button>

      {open &&
        pos &&
        createPortal(
          <div
            ref={panelRef}
            id={menuId}
            role="region"
            aria-label="Jobs completed, awaiting review"
            style={pos}
            className="fixed z-50 flex max-h-[70vh] flex-col overflow-hidden rounded-lg border border-slate-200 bg-white shadow-xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-3 py-2">
              <p className="text-sm font-semibold text-slate-900">Jobs completed{count > 0 ? ` (${count})` : ''}</p>
              {inbox && inbox.items.length > 0 && (
                <button
                  type="button"
                  onClick={() => markRead(inbox.items.map((i) => i.id))}
                  className="rounded px-2 py-1.5 text-xs font-medium text-brand-700 hover:bg-brand-50"
                >
                  Mark all read
                </button>
              )}
            </div>
            <div className="min-h-0 flex-1 overflow-x-hidden overflow-y-auto overscroll-contain">
              {inbox === null ? (
                <p className="px-3 py-4 text-sm text-slate-500">Loading…</p>
              ) : inbox.error && inbox.items.length === 0 ? (
                <div role="alert" className="px-3 py-4 text-sm text-red-800">
                  Could not load notifications.{' '}
                  <button type="button" onClick={refresh} className="font-medium underline">
                    Retry
                  </button>
                </div>
              ) : inbox.items.length === 0 ? (
                <p className="px-3 py-4 text-sm text-slate-500">No new completed jobs.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {inbox.items.map((i) => {
                    const flags = flagTitlesFromMessage(i.message);
                    return (
                      <li key={i.id}>
                        <Link
                          to={i.order_no ? `/manager/orders/${encodeURIComponent(i.order_no)}` : '/manager'}
                          onClick={() => {
                            markRead([i.id]);
                            setOpen(false);
                          }}
                          className="block min-w-0 px-3 py-3 break-words hover:bg-slate-50"
                        >
                          <span className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                            <span className="font-mono text-sm font-semibold text-slate-900">{i.order_no ?? 'Order'}</span>
                            {flags.map((f) => (
                              <span key={f} className="rounded-full bg-red-50 px-2 py-0.5 text-[11px] font-medium text-red-800 ring-1 ring-red-200 ring-inset">
                                <span aria-hidden="true">⚠ </span>{f}
                              </span>
                            ))}
                          </span>
                          {i.customer_name && <span className="block text-sm text-slate-800">{i.customer_name}</span>}
                          <span className="block text-xs text-slate-500">
                            {i.technician_name ? `Technician ${i.technician_name} · ` : ''}
                            {formatMyt(i.created_at)}
                          </span>
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
            {inbox && inbox.total > inbox.items.length && (
              <p className="border-t border-slate-100 px-3 py-2 text-xs text-slate-500">
                Showing {inbox.items.length} of {inbox.total}.
              </p>
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
