// Browser client for POST /api/ai/extract (Document Understanding).
import { compressImage } from '../technician/uploadClient';
import { resolveMime } from '../technician/uploads';
import {
  EXTRACT_MIME_TYPES,
  MAX_UPLOAD_BYTES,
  type ExtractErrorResponse,
  type ExtractMime,
  type ExtractResponse,
} from './extractContract';

export type ExtractResult =
  | { ok: true; data: ExtractResponse }
  | { ok: false; status: number; error: ExtractErrorResponse };

export const ACCEPT_JOB_SHEET = 'image/jpeg,image/png,image/webp,application/pdf';

export const JOB_SHEET_SAMPLES = [
  { file: 'job-sheet-clean.pdf', label: 'Printed PDF', mime: 'application/pdf' },
  { file: 'job-sheet-photo.png', label: 'Photo of a form', mime: 'image/png' },
  { file: 'job-sheet-handwritten.png', label: 'Handwritten, no phone', mime: 'image/png' },
] as const;

const isExtractMime = (m: string): m is ExtractMime => (EXTRACT_MIME_TYPES as readonly string[]).includes(m);

/** Compress photos (same helper as technician uploads), then check type and size. */
export async function prepareJobSheet(file: File): Promise<{ ok: true; file: File; mime: ExtractMime } | { ok: false; message: string }> {
  const mime = resolveMime(file);
  if (!isExtractMime(mime)) {
    return { ok: false, message: `"${file.name}" is not a JPG, PNG, WebP photo or a PDF.` };
  }
  const prepared = mime.startsWith('image/') ? await compressImage(file) : file;
  const finalMime = resolveMime(prepared);
  if (!isExtractMime(finalMime)) return { ok: false, message: `"${file.name}" could not be prepared for upload.` };
  if (prepared.size > MAX_UPLOAD_BYTES) {
    return {
      ok: false,
      message: mime === 'application/pdf' ? 'This PDF is larger than 3 MB. Send only the job sheet page, or take a photo of it.' : 'This photo is too large even after compression. Try a smaller photo.',
    };
  }
  return { ok: true, file: prepared, mime: finalMime };
}

export function fileToBase64(file: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onerror = () => reject(r.error ?? new Error('Could not read the file'));
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.readAsDataURL(file);
  });
}

export async function extractJobSheet(file: File, mime: ExtractMime, signal?: AbortSignal): Promise<ExtractResult> {
  let res: Response;
  try {
    const fileBase64 = await fileToBase64(file);
    res = await fetch('/api/ai/extract', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ fileBase64, mime, fileName: file.name }),
      signal,
    });
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e;
    return { ok: false, status: 0, error: { error: 'upstream', message: 'Could not reach the server. Check your connection and try again.' } };
  }
  const body = (await res.json().catch(() => null)) as ExtractResponse | ExtractErrorResponse | null;
  if (res.ok && body && 'fields' in body) return { ok: true, data: body };
  const err: ExtractErrorResponse =
    body && 'error' in body
      ? body
      : res.status === 413
        ? { error: 'too_large', message: 'The file is too large to send. Try a smaller photo or PDF.' }
        : res.status === 429
          ? { error: 'busy', message: 'AI is busy, try again in a minute.' }
          : { error: 'upstream', message: `Unexpected response (HTTP ${res.status}).` };
  if (res.status === 429 && !err.retryAfterSec) {
    const ra = Number(res.headers.get('retry-after'));
    if (ra > 0) err.retryAfterSec = ra;
  }
  return { ok: false, status: res.status, error: err };
}

/** Fetch one of the bundled fictional samples as a File. */
export async function loadSample(file: string, mime: string): Promise<File> {
  const res = await fetch(`/samples/${file}`);
  if (!res.ok) throw new Error(`Sample not found (HTTP ${res.status})`);
  return new File([await res.blob()], file, { type: mime });
}
