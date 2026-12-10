// Route elements for the technician portal (Module 2).
import { RequireRole } from '../../app/RequireRole';
import { JobDetailPage } from './JobDetailPage';
import { MyJobsPage } from './MyJobsPage';

export const TechJobsRoute = () => <RequireRole roles={['technician']}><MyJobsPage /></RequireRole>;
export const TechJobRoute = () => <RequireRole roles={['technician']}><JobDetailPage /></RequireRole>;
