import { lazy, Suspense } from 'react';
import { RequireRole } from '../../app/RequireRole';
import { LoadingState } from '../../app/ui';

// Recharts is large: load the dashboard (and its charts) only when opened.
const DashboardPage = lazy(() => import('./DashboardPage').then((m) => ({ default: m.DashboardPage })));

export const DashboardRoute = () => (
  <RequireRole roles={['manager']}>
    <Suspense fallback={<LoadingState label="Loading dashboard…" />}>
      <DashboardPage />
    </Suspense>
  </RequireRole>
);
