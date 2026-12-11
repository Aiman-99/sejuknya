// Route elements for the admin portal and the minimal manager review (T9).
import { Link } from 'react-router';
import { RequireRole } from '../../app/RequireRole';
import { CreateOrderPage } from './CreateOrderPage';
import { OrderDetailPage } from './OrderDetailPage';
import { OrderListPage } from './OrderListPage';
import { OrderSummaryPage } from './OrderSummaryPage';

export const AdminOrdersRoute = () => (
  <RequireRole roles={['admin']}>
    <OrderListPage basePath="/admin" title="Orders" subtitle="Newest first."
      actions={
        <Link to="/admin/orders/new" className="tap inline-flex items-center rounded-md bg-brand-600 px-3.5 py-2 text-sm font-medium text-white hover:bg-brand-700">
          New order
        </Link>
      }
    />
  </RequireRole>
);
export const AdminCreateRoute = () => <RequireRole roles={['admin']}><CreateOrderPage /></RequireRole>;
export const AdminSummaryRoute = () => <RequireRole roles={['admin']}><OrderSummaryPage /></RequireRole>;
export const AdminDetailRoute = () => <RequireRole roles={['admin']}><OrderDetailPage basePath="/admin" /></RequireRole>;

export const ManagerQueueRoute = () => (
  <RequireRole roles={['manager']}>
    <OrderListPage basePath="/manager" title="Review queue" subtitle="Jobs waiting for manager review." defaultStatus="job_done" flaggedFilter />
  </RequireRole>
);
export const ManagerOrdersRoute = () => (
  <RequireRole roles={['manager']}>
    <OrderListPage basePath="/manager" title="All orders" subtitle="Newest first." />
  </RequireRole>
);
export const ManagerDetailRoute = () => (
  <RequireRole roles={['manager']}><OrderDetailPage basePath="/manager" /></RequireRole>
);
