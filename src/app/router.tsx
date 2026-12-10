import { createBrowserRouter, type RouteObject } from 'react-router';
import {
  AdminCreateRoute,
  AdminDetailRoute,
  AdminOrdersRoute,
  AdminSummaryRoute,
  ManagerDetailRoute,
  ManagerOrdersRoute,
  ManagerQueueRoute,
} from '../features/admin/routes';
import { AskAiRoute } from '../features/ai/routes';
import { TechJobRoute, TechJobsRoute } from '../features/technician/routes';
import { NotFound, RoleHome } from './RoleHome';
import { Layout } from './Layout';
import { Placeholder } from './Placeholder';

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
      // Owned by sejuk-dashboard and sejuk-ai-ops.
      { path: 'manager/dashboard', element: <Placeholder title="KPI dashboard" owner="sejuk-dashboard" /> },
      { path: 'manager/ask', element: <AskAiRoute /> },
      { path: '*', element: <NotFound /> },
    ],
  },
];

export const createAppRouter = () => createBrowserRouter(routes);
