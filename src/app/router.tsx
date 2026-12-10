import { createBrowserRouter, type RouteObject } from 'react-router';
import { NotFound, RoleHome } from './RoleHome';
import { Layout } from './Layout';
import { lazyNamed } from './lazy';

// Each feature is its own chunk, loaded on first visit (Layout wraps the
// Outlet in Suspense + an error boundary). Technicians on 4G only download
// the shell + technician chunk.
const admin = () => import('../features/admin/routes');
const AdminOrdersRoute = lazyNamed(admin, 'AdminOrdersRoute');
const AdminCreateRoute = lazyNamed(admin, 'AdminCreateRoute');
const AdminDetailRoute = lazyNamed(admin, 'AdminDetailRoute');
const AdminSummaryRoute = lazyNamed(admin, 'AdminSummaryRoute');
const ManagerQueueRoute = lazyNamed(admin, 'ManagerQueueRoute');
const ManagerOrdersRoute = lazyNamed(admin, 'ManagerOrdersRoute');
const ManagerDetailRoute = lazyNamed(admin, 'ManagerDetailRoute');

const tech = () => import('../features/technician/routes');
const TechJobsRoute = lazyNamed(tech, 'TechJobsRoute');
const TechJobRoute = lazyNamed(tech, 'TechJobRoute');

// Owned by sejuk-dashboard and sejuk-ai-ops.
const DashboardRoute = lazyNamed(() => import('../features/dashboard/routes'), 'DashboardRoute');
const AskAiRoute = lazyNamed(() => import('../features/ai/routes'), 'AskAiRoute');

export const routes: RouteObject[] = [
  {
    element: <Layout />,
    children: [
      { index: true, element: <RoleHome /> },
      { path: 'admin', element: <AdminOrdersRoute /> },
      { path: 'admin/orders/new', element: <AdminCreateRoute /> },
      { path: 'admin/orders/:orderNo', element: <AdminDetailRoute /> },
      { path: 'admin/orders/:orderNo/summary', element: <AdminSummaryRoute /> },
      // Technician portal: owned by sejuk-technician-portal.
      { path: 'tech', element: <TechJobsRoute /> },
      { path: 'tech/jobs/:orderNo', element: <TechJobRoute /> },
      { path: 'manager', element: <ManagerQueueRoute /> },
      { path: 'manager/orders', element: <ManagerOrdersRoute /> },
      { path: 'manager/orders/:orderNo', element: <ManagerDetailRoute /> },
      { path: 'manager/dashboard', element: <DashboardRoute /> },
      { path: 'manager/ask', element: <AskAiRoute /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
