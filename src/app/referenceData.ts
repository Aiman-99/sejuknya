// Branches + technicians, loaded once and shared by the shell and features.
import { createContext, useContext } from 'react';
import { supabase } from '../lib/supabase';
import type { Branch, Technician } from '../types/domain';

export interface ReferenceData {
  status: 'loading' | 'ready' | 'error';
  error: string | null;
  branches: Branch[];
  technicians: Technician[];
  branchName: (id: string | null | undefined) => string;
  technicianName: (id: string | null | undefined) => string;
  reload: () => void;
}

export async function fetchReferenceData(): Promise<{ branches: Branch[]; technicians: Technician[] }> {
  const [b, t] = await Promise.all([
    supabase.from('branches').select('*').order('name'),
    supabase.from('technicians').select('*').order('name'),
  ]);
  if (b.error) throw b.error;
  if (t.error) throw t.error;
  return { branches: (b.data ?? []) as Branch[], technicians: (t.data ?? []) as Technician[] };
}

export const ReferenceDataContext = createContext<ReferenceData | null>(null);

export function useReferenceData(): ReferenceData {
  const ctx = useContext(ReferenceDataContext);
  if (!ctx) throw new Error('useReferenceData must be used inside <ReferenceDataProvider>');
  return ctx;
}
