// Upload rules for job attachments: classification, the 6-file cap, paths.
// Pure functions here are unit-tested; compression + XHR live in uploadClient.ts.
import { MAX_ATTACHMENTS, attachmentPath, type AttachmentKind, type Uuid } from '../../types/domain';

/** Mirrors storage.buckets.file_size_limit for job-attachments (25 MB). */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;

/** Same list as the bucket's allowed_mime_types (0003_rls_storage.sql). */
export const ALLOWED_MIME: Readonly<Record<string, Exclude<AttachmentKind, 'receipt'>>> = {
  'image/jpeg': 'photo',
  'image/png': 'photo',
  'image/webp': 'photo',
  'image/heic': 'photo',
  'image/heif': 'photo',
  'video/mp4': 'video',
  'video/quicktime': 'video',
  'video/webm': 'video',
  'application/pdf': 'pdf',
};

export const ACCEPT_ATTACHMENTS = 'image/*,video/*,application/pdf';
export const ACCEPT_RECEIPT = 'image/*,application/pdf';

const EXT_MIME: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', heif: 'image/heif',
  mp4: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', pdf: 'application/pdf',
};
const MIME_EXT: Record<string, string> = {
  'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/heic': 'heic', 'image/heif': 'heif',
  'video/mp4': 'mp4', 'video/quicktime': 'mov', 'video/webm': 'webm', 'application/pdf': 'pdf',
};

export type UploadKind = AttachmentKind; // photo | video | pdf | receipt
export type UploadStatus = 'compressing' | 'uploading' | 'done' | 'error';

export interface UploadItem {
  id: string; // client id
  name: string; // original file name (display)
  kind: UploadKind;
  mime: string;
  size: number; // bytes actually uploaded (after compression)
  status: UploadStatus;
  progress: number; // 0..1
  path: string | null; // storage path once uploaded
  error: string | null;
}

/** What survives in the localStorage draft: only finished uploads. */
export type DoneUpload = Pick<UploadItem, 'id' | 'name' | 'kind' | 'mime' | 'size' | 'path'> & { path: string };

/** Best-effort MIME: some Android pickers leave File.type empty. */
export function resolveMime(file: { name: string; type: string }): string {
  if (file.type) return file.type.toLowerCase();
  const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
  return EXT_MIME[ext] ?? '';
}

export function attachmentKindFor(mime: string): Exclude<AttachmentKind, 'receipt'> | null {
  return ALLOWED_MIME[mime] ?? null;
}

export const extensionFor = (mime: string): string => MIME_EXT[mime] ?? 'bin';

/** Bucket path required by the storage policy: orders/<order_id>/<uuid>.<ext> */
export const buildStoragePath = (orderId: Uuid, mime: string, uuid: string = crypto.randomUUID()): string =>
  attachmentPath(orderId, `${uuid}.${extensionFor(mime)}`);

export interface FileCheck {
  ok: boolean;
  reason?: string;
}

export function checkFile(file: { name: string; type: string; size: number }, receipt = false): FileCheck {
  const mime = resolveMime(file);
  const kind = attachmentKindFor(mime);
  if (!kind || (receipt && kind === 'video')) {
    return { ok: false, reason: `"${file.name}" is not a ${receipt ? 'photo or PDF' : 'photo, video or PDF'}.` };
  }
  // Images are compressed before upload, so only reject huge non-images here.
  if (kind !== 'photo' && file.size > MAX_FILE_BYTES) {
    return { ok: false, reason: `"${file.name}" is larger than 25 MB.` };
  }
  return { ok: true };
}

/** Free slots, given files already on the order (seed/admin) and files in this form. */
export function remainingSlots(existingOnOrder: number, inForm: number, max: number = MAX_ATTACHMENTS): number {
  return Math.max(0, max - existingOnOrder - inForm);
}

export interface SelectionResult<F> {
  accepted: F[];
  /** Human-readable reasons, one per rejected file. */
  rejected: string[];
}

/**
 * Apply the type/size checks and the 6-file cap to a new selection. Files over
 * the cap are rejected by name so the technician sees exactly what was dropped.
 */
export function selectFiles<F extends { name: string; type: string; size: number }>(
  files: readonly F[],
  slots: number,
  max: number = MAX_ATTACHMENTS,
): SelectionResult<F> {
  const accepted: F[] = [];
  const rejected: string[] = [];
  for (const f of files) {
    const c = checkFile(f);
    if (!c.ok) {
      rejected.push(c.reason ?? `"${f.name}" cannot be uploaded.`);
    } else if (accepted.length >= slots) {
      rejected.push(`"${f.name}" not added: maximum ${max} files per job. Remove one to add another.`);
    } else {
      accepted.push(f);
    }
  }
  return { accepted, rejected };
}

export const formatBytes = (n: number): string =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${Math.round(n / 1024)} KB` : `${(n / (1024 * 1024)).toFixed(1)} MB`;

export const isDone = (u: UploadItem): u is UploadItem & { path: string } => u.status === 'done' && u.path !== null;
