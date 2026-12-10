import { useCallback, useEffect, useState } from 'react';
import { toAppError, type AppError } from '../../lib/errors';

export type AsyncState<T> =
  | { status: 'loading'; data: T | null; error: null }
  | { status: 'success'; data: T; error: null }
  | { status: 'error'; data: T | null; error: AppError };

interface Settled<T> {
  key: string;
  data: T | null;
  error: AppError | null;
}

/**
 * Run `fn` whenever `deps` (JSON-serialisable) change. While reloading, the
 * previous data stays available so lists don't flash.
 */
export function useAsync<T>(fn: () => Promise<T>, deps: readonly unknown[]): AsyncState<T> & { reload: () => void } {
  const [nonce, setNonce] = useState(0);
  const key = JSON.stringify([deps, nonce]);
  const [settled, setSettled] = useState<Settled<T> | null>(null);

  useEffect(() => {
    let alive = true;
    fn().then(
      (data) => alive && setSettled({ key, data, error: null }),
      (e: unknown) => alive && setSettled((s) => ({ key, data: s?.data ?? null, error: toAppError(e) })),
    );
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const reload = useCallback(() => setNonce((n) => n + 1), []);
  const data = settled?.data ?? null;

  if (!settled || settled.key !== key) return { status: 'loading', data, error: null, reload };
  if (settled.error) return { status: 'error', data, error: settled.error, reload };
  return { status: 'success', data: settled.data as T, error: null, reload };
}
