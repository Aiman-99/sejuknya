import type { ActorRole } from '../types/domain';

export interface NavItem {
  to: string;
  label: string;
  /** Match the path exactly (NavLink `end`). */
  end?: boolean;
}

export const NAV_BY_ROLE: Record<ActorRole, readonly NavItem[]> = {
  admin: [
    { to: '/admin', label: 'Orders', end: true },
    { to: '/admin/orders/new', label: 'New order' },
  ],
  technician: [{ to: '/tech', label: 'My jobs' }],
  manager: [
    { to: '/manager', label: 'Review queue', end: true },
    { to: '/manager/orders', label: 'All orders' },
    { to: '/manager/dashboard', label: 'Dashboard' },
    { to: '/manager/ask', label: 'Ask AI' },
  ],
};
