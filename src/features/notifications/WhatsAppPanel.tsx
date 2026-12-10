// WhatsApp panel (Module 3). Owned by sejuk-notifications.
// Imported by the technician portal and the admin order screens; the props are
// a fixed contract, keep them stable.
//
// Shows the WhatsApp message(s) the DB generated for an order (rows in
// public.notifications) as real <a href="https://wa.me/..."> links with a
// message preview and a copy button, and marks a row "sent" when the link is
// tapped (mark_notification RPC). Works with both the 0002 placeholder text
// and the 0005 templates: the text comes from the DB as-is.

import { useCallback, useEffect, useMemo, useState, type ReactElement } from 'react';
import { Spinner } from '../../app/ui';
import { formatMyt } from '../../lib/dates';
import { toAppError, type AppError } from '../../lib/errors';
import { formatMyPhone } from '../../lib/phone';
import type { Notification, NotificationStatus } from '../../types/domain';
import { listOrderNotifications, markNotification } from './api';
import { AUDIENCE_LABEL, EVENT_LABEL, STATUS_TEXT, linkFor, splitNotifications } from './model';

export type WhatsAppAudience = 'customer' | 'technician' | 'manager';

export interface WhatsAppPanelProps {
  /** orders.id (uuid) */
  orderId: string;
  /** Which audiences to show; default: all rows for the order. */
  audiences?: WhatsAppAudience[];
  /** Compact = one big button per message (technician mobile view). */
  variant?: 'compact' | 'full';
}

interface Loaded {
  key: string;
  rows: Notification[];
  error: AppError | null;
}

export function WhatsAppPanel({ orderId, audiences, variant = 'full' }: WhatsAppPanelProps): ReactElement {
  const audKey = audiences ? [...audiences].sort().join(',') : '';
  const [nonce, setNonce] = useState(0);
  const key = `${orderId}|${audKey}|${nonce}`;
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [overrides, setOverrides] = useState<Record<string, NotificationStatus>>({});

  useEffect(() => {
    let alive = true;
    const auds = audKey ? (audKey.split(',') as WhatsAppAudience[]) : undefined;
    listOrderNotifications(orderId, auds).then(
      (rows) => alive && setLoaded({ key, rows, error: null }),
      (e: unknown) => alive && setLoaded({ key, rows: [], error: toAppError(e) }),
    );
    return () => {
      alive = false;
    };
  }, [key, orderId, audKey]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const compact = variant === 'compact';
  const ready = loaded !== null && loaded.key === key;

  const groups = useMemo(() => {
    const rows = (loaded?.rows ?? []).map((n) => (overrides[n.id] ? { ...n, status: overrides[n.id] } : n));
    return splitNotifications(rows);
  }, [loaded, overrides]);

  const onOpened = useCallback((id: string) => {
    setOverrides((o) => ({ ...o, [id]: 'sent' }));
    markNotification(id, 'sent').then(
      (n) => setOverrides((o) => ({ ...o, [id]: n.status })),
      () => setOverrides((o) => {
        const next = { ...o };
        delete next[id];
        return next;
      }),
    );
  }, []);

  let body: ReactElement;
  const sameOrder = loaded !== null && loaded.key.startsWith(`${orderId}|${audKey}|`);
  if (!ready && (!sameOrder || loaded?.error)) {
    body = (
      <div className="py-3 text-slate-500">
        <Spinner label="Loading WhatsApp messages…" />
      </div>
    );
  } else if (loaded?.error) {
    body = (
      <div role="alert" className="rounded-md border border-red-200 bg-red-50 px-3 py-3 text-sm text-red-900">
        <p className="font-medium">Could not load WhatsApp messages</p>
        <p className="mt-0.5 break-words">{loaded.error.message}</p>
        <button
          type="button"
          onClick={reload}
          className="mt-2 rounded-md border border-red-300 bg-white px-3 py-1.5 text-sm font-medium text-red-900 hover:bg-red-100"
        >
          Try again
        </button>
      </div>
    );
  } else if (groups.current.length === 0) {
    body = (
      <p className="text-sm text-slate-500">
        No WhatsApp messages yet. They are created automatically when a technician is assigned and when the job is
        marked done.
      </p>
    );
  } else {
    body = (
      <>
        <ul className={compact ? 'space-y-4' : 'space-y-5'}>
          {groups.current.map((n) => (
            <li key={n.id}>
              <MessageCard n={n} compact={compact} onOpened={onOpened} />
            </li>
          ))}
        </ul>
        {groups.earlier.length > 0 && (
          <details className="mt-4 text-sm">
            <summary className="cursor-pointer text-slate-600 touch:py-3">Earlier messages ({groups.earlier.length})</summary>
            <ul className="mt-3 space-y-4">
              {groups.earlier.map((n) => (
                <li key={n.id}>
                  <MessageCard n={n} compact={compact} onOpened={onOpened} />
                </li>
              ))}
            </ul>
          </details>
        )}
      </>
    );
  }

  return (
    <section data-testid="whatsapp-panel" data-order-id={orderId} aria-label="WhatsApp messages" aria-busy={!ready || undefined}>
      {body}
    </section>
  );
}

const STATUS_STYLE: Record<NotificationStatus, string> = {
  pending: 'bg-amber-50 text-amber-800 ring-amber-300',
  sent: 'bg-emerald-50 text-emerald-800 ring-emerald-300',
  failed: 'bg-red-50 text-red-800 ring-red-300',
};

function StatusPill({ n }: { n: Notification }) {
  const text = n.status === 'sent' && n.sent_at ? `Opened ${formatMyt(n.sent_at)}` : STATUS_TEXT[n.status];
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATUS_STYLE[n.status]}`}>
      {text}
    </span>
  );
}

function WhatsAppIcon() {
  return (
    <svg aria-hidden viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="currentColor">
      <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.3-.4.3-.4.7-1.4.1-.2 0-.3 0-.4l-.8-1.9c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.7 11.8 11.8 0 0 0 4.5 4c1.7.7 2.3.8 3.2.6.5-.1 1.5-.6 1.8-1.2.2-.6.2-1.1.1-1.2l-.5-.3Z" />
    </svg>
  );
}

function MessageCard({ n, compact, onOpened }: { n: Notification; compact: boolean; onOpened: (id: string) => void }) {
  const [copied, setCopied] = useState<'idle' | 'ok' | 'fail'>('idle');
  const href = linkFor(n);
  const who = n.recipient_name ?? AUDIENCE_LABEL[n.audience];
  const previewId = `wa-preview-${n.id}`;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(n.message);
      setCopied('ok');
    } catch {
      setCopied('fail');
    }
    window.setTimeout(() => setCopied('idle'), 2500);
  };

  const btnSize = compact ? 'min-h-12 w-full px-4 py-3 text-base' : 'tap px-3.5 py-2 text-sm';
  const preview = (
    <pre
      id={previewId}
      className="mt-2 max-h-72 overflow-auto rounded-md bg-slate-50 p-3 font-sans text-sm whitespace-pre-wrap break-words text-slate-800 ring-1 ring-slate-200 ring-inset"
    >
      {n.message}
    </pre>
  );

  return (
    <article className="rounded-lg border border-slate-200 p-3" aria-label={`WhatsApp to ${AUDIENCE_LABEL[n.audience]}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-semibold text-slate-900">
            To {AUDIENCE_LABEL[n.audience].toLowerCase()}: {who}
          </p>
          <p className="text-xs text-slate-500">
            {EVENT_LABEL[n.event] ?? n.event} · {formatMyt(n.created_at)}
            {n.recipient_phone ? ` · ${formatMyPhone(n.recipient_phone)}` : ''}
          </p>
        </div>
        <StatusPill n={n} />
      </div>

      {compact ? (
        <details className="mt-2 text-sm">
          <summary className="cursor-pointer py-1 text-slate-600 touch:py-3">Preview message</summary>
          {preview}
        </details>
      ) : (
        preview
      )}

      <div className={`mt-3 flex gap-2 ${compact ? 'flex-col' : 'flex-wrap items-center'}`}>
        {href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => onOpened(n.id)}
            className={`inline-flex items-center justify-center gap-2 rounded-md bg-emerald-600 font-semibold text-white hover:bg-emerald-700 ${btnSize}`}
          >
            <WhatsAppIcon />
            {n.status === 'sent' ? 'Open WhatsApp again' : `Send WhatsApp to ${who}`}
            <span className="sr-only"> (opens WhatsApp)</span>
          </a>
        ) : (
          <span className={`inline-flex items-center justify-center rounded-md bg-slate-200 font-medium text-slate-600 ${btnSize}`}>
            No phone number for {who}
          </span>
        )}
        <button
          type="button"
          onClick={() => void copy()}
          className={`inline-flex items-center justify-center rounded-md border border-slate-300 bg-white font-medium text-slate-800 hover:bg-slate-50 ${btnSize}`}
        >
          Copy message
        </button>
        <span role="status" className="text-xs text-slate-600">
          {copied === 'ok' ? 'Copied to clipboard.' : copied === 'fail' ? 'Copy failed: select the text and copy it manually.' : ''}
        </span>
      </div>
    </article>
  );
}
