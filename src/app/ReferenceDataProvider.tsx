import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { toAppError } from '../lib/errors';
import type { Branch, Technician } from '../types/domain';
import { fetchReferenceData, ReferenceDataContext, type ReferenceData } from './referenceData';

export function ReferenceDataProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<{
    status: ReferenceData['status'];
    error: string | null;
    branches: Branch[];
    technicians: Technician[];
  }>({ status: 'loading', error: null, branches: [], technicians: [] });
  const [nonce, setNonce] = useState(0);

  useEffect(() => {
    let alive = true;
    fetchReferenceData()
      .then((d) => alive && setState({ status: 'ready', error: null, ...d }))
      .catch((e: unknown) => alive && setState((s) => ({ ...s, status: 'error', error: toAppError(e).message })));
    return () => {
      alive = false;
    };
  }, [nonce]);

  const reload = useCallback(() => {
    setState((s) => ({ ...s, status: 'loading', error: null }));
    setNonce((n) => n + 1);
  }, []);

  const value = useMemo<ReferenceData>(() => {
    const b = new Map(state.branches.map((x) => [x.id, x.name]));
    const t = new Map(state.technicians.map((x) => [x.id, x.name]));
    return {
      ...state,
      branchName: (id) => (id ? (b.get(id) ?? 'Unknown branch') : '—'),
      technicianName: (id) => (id ? (t.get(id) ?? 'Unknown technician') : 'Unassigned'),
      reload,
    };
  }, [state, reload]);

  return <ReferenceDataContext.Provider value={value}>{children}</ReferenceDataContext.Provider>;
}
