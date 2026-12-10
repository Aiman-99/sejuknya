import { Link, Navigate } from 'react-router';
import { ROLE_HOME, useActor } from './actor';
import { EmptyState } from './ui';

/** "/" sends each role to its home screen. */
export function RoleHome() {
  const { role } = useActor();
  return <Navigate to={ROLE_HOME[role]} replace />;
}

export function NotFound() {
  const { role } = useActor();
  return (
    <EmptyState title="Page not found">
      <Link to={ROLE_HOME[role]} className="tap inline-flex items-center font-medium text-brand-700 hover:underline">Go to your home page</Link>
    </EmptyState>
  );
}
