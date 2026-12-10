// Browser-only upload helpers: image compression (canvas) and an XHR upload to
// Supabase Storage so we can show per-file progress (supabase-js has no
// progress callback). Uses the public anon key only, exactly like supabase-js.
import { STORAGE_BUCKET } from '../../types/domain';

const MAX_EDGE = 1600;
const JPEG_QUALITY = 0.8;
/** Below this size we skip compression: not worth the CPU on a cheap phone. */
const COMPRESS_MIN_BYTES = 400 * 1024;

/**
 * Downscale large photos to max 1600px and re-encode as JPEG. Returns the
 * original file when the browser cannot decode it (e.g. HEIC on Chrome) or when
 * compression would not help.
 */
export async function compressImage(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.size < COMPRESS_MIN_BYTES) return file;
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const w = Math.max(1, Math.round(bitmap.width * scale));
    const h = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bitmap, 0, 0, w, h);
    bitmap.close();
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', JPEG_QUALITY));
    if (!blob || blob.size >= file.size) return file;
    const name = file.name.replace(/\.[^.]+$/, '') + '.jpg';
    return new File([blob], name, { type: 'image/jpeg', lastModified: file.lastModified });
  } catch {
    return file;
  }
}

export class UploadError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
    this.name = 'UploadError';
  }
}

function friendlyUploadError(status: number, body: string): string {
  if (status === 0) return 'No connection. Tap Retry when you have signal.';
  if (status === 413 || /too large|maximum allowed size/i.test(body)) return 'File is larger than 25 MB.';
  if (status === 415 || /mime type/i.test(body)) return 'This file type is not allowed.';
  if (status === 409) return 'A file with this name already exists. Tap Retry.';
  return `Upload failed (${status}). Tap Retry.`;
}

/** Upload one file to job-attachments/<path>, reporting progress 0..1. */
export function uploadWithProgress(
  path: string,
  file: Blob,
  contentType: string,
  onProgress: (fraction: number) => void,
  signal?: AbortSignal,
): Promise<void> {
  const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
  const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;
  if (!url || !key) return Promise.reject(new UploadError('Supabase is not configured.', 0));
  const encoded = path.split('/').map(encodeURIComponent).join('/');
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('POST', `${url.replace(/\/$/, '')}/storage/v1/object/${STORAGE_BUCKET}/${encoded}`);
    xhr.setRequestHeader('apikey', key);
    xhr.setRequestHeader('Authorization', `Bearer ${key}`);
    xhr.setRequestHeader('x-upsert', 'false');
    xhr.setRequestHeader('cache-control', 'max-age=3600');
    xhr.setRequestHeader('Content-Type', contentType);
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && e.total > 0) onProgress(Math.min(0.99, e.loaded / e.total));
    };
    xhr.onload = () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        onProgress(1);
        resolve();
      } else {
        reject(new UploadError(friendlyUploadError(xhr.status, xhr.responseText ?? ''), xhr.status));
      }
    };
    xhr.onerror = () => reject(new UploadError(friendlyUploadError(0, ''), 0));
    xhr.onabort = () => reject(new UploadError('Upload cancelled.', 0));
    signal?.addEventListener('abort', () => xhr.abort());
    xhr.send(file);
  });
}
