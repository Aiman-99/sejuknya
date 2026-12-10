// Technician-friendly wording for RPC errors (SJ00x) on a small screen.
import { toAppError } from '../../lib/errors';

const FRIENDLY: Record<string, { title: string; message: string }> = {
  SJ001: { title: 'Job status has changed', message: 'This job was already started, completed or changed. Go back to My jobs to see the latest.' },
  SJ002: { title: 'Not allowed for your role', message: 'Switch to the technician assigned to this job.' },
  SJ003: { title: 'Not your job', message: 'Only the assigned technician can do this. Ask the admin to reassign it.' },
  SJ004: { title: 'Please check the form', message: '' },
  SJ005: { title: 'Too many files', message: 'A job can have at most 6 photos, videos or PDFs. Remove one and try again.' },
  SJ404: { title: 'Job not found', message: 'It may have been removed. Go back to My jobs.' },
};

export function friendlyError(err: unknown): { title: string; message: string } {
  const app = toAppError(err);
  const f = app.code ? FRIENDLY[app.code] : undefined;
  if (!f) return { title: app.title, message: app.message };
  // SJ004 messages come from the DB and name the field, so keep them.
  return { title: f.title, message: f.message || app.message };
}
