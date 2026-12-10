// Turn Supabase/PostgREST errors (incl. SJ00x codes from our RPCs) into
// user-facing text. The DB message is kept because it is written for humans.
import { isRpcErrorCode, type RpcErrorCode } from '../types/domain';

const TITLE: Record<RpcErrorCode, string> = {
  SJ001: 'That status change is not allowed',
  SJ002: 'Your role cannot do this',
  SJ003: 'Only the assigned technician can do this',
  SJ004: 'Please check the details',
  SJ005: 'Attachment limit reached',
  SJ404: 'Not found',
};

export interface AppError {
  code: string | null;
  title: string;
  message: string;
}

function readField(err: unknown, key: string): string | null {
  if (err && typeof err === 'object' && key in err) {
    const v = (err as Record<string, unknown>)[key];
    return typeof v === 'string' && v !== '' ? v : null;
  }
  return null;
}

export function toAppError(err: unknown): AppError {
  const code = readField(err, 'code');
  const message = readField(err, 'message') ?? (err instanceof Error ? err.message : 'Something went wrong.');
  if (isRpcErrorCode(code)) return { code, title: TITLE[code], message };
  if (/failed to fetch|network/i.test(message)) {
    return { code, title: 'Cannot reach the server', message: 'Check your connection and try again.' };
  }
  return { code, title: 'Something went wrong', message };
}
