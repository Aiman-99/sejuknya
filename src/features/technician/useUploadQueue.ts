// Upload queue: compress -> upload with progress -> done | error (retry/remove).
// Files upload as soon as they are picked so slow 4G overlaps with typing.
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Uuid } from '../../types/domain';
import { compressImage, uploadWithProgress } from './uploadClient';
import {
  attachmentKindFor,
  buildStoragePath,
  isDone,
  resolveMime,
  type DoneUpload,
  type UploadItem,
} from './uploads';

const fromDone = (d: DoneUpload): UploadItem => ({ ...d, status: 'done', progress: 1, error: null });

export interface UploadQueue {
  items: UploadItem[];
  done: DoneUpload[];
  busy: boolean;
  failed: boolean;
  /** Start uploading files that already passed selectFiles()/checkFile(). */
  add: (files: File[]) => void;
  retry: (id: string) => void;
  remove: (id: string) => void;
}

export function useUploadQueue(orderId: Uuid, initial: readonly DoneUpload[], receipt = false): UploadQueue {
  const [items, setItems] = useState<UploadItem[]>(() => initial.map(fromDone));
  const files = useRef(new Map<string, File>());
  const aborters = useRef(new Map<string, AbortController>());

  useEffect(() => {
    const map = aborters.current;
    return () => map.forEach((a) => a.abort());
  }, []);

  const patch = useCallback((id: string, p: Partial<UploadItem>) => {
    setItems((xs) => xs.map((x) => (x.id === id ? { ...x, ...p } : x)));
  }, []);

  const run = useCallback(
    async (id: string) => {
      const original = files.current.get(id);
      if (!original) return;
      const abort = new AbortController();
      aborters.current.set(id, abort);
      try {
        patch(id, { status: 'compressing', progress: 0, error: null });
        const file = await compressImage(original);
        const mime = resolveMime(file);
        const path = buildStoragePath(orderId, mime);
        patch(id, { status: 'uploading', mime, size: file.size });
        await uploadWithProgress(path, file, mime, (progress) => patch(id, { progress }), abort.signal);
        patch(id, { status: 'done', progress: 1, path });
        files.current.delete(id);
      } catch (e) {
        if (abort.signal.aborted) return;
        patch(id, { status: 'error', error: e instanceof Error ? e.message : 'Upload failed. Tap Retry.' });
      } finally {
        aborters.current.delete(id);
      }
    },
    [orderId, patch],
  );

  const add = useCallback(
    (picked: File[]) => {
      const fresh: UploadItem[] = picked.map((f) => {
        const id = crypto.randomUUID();
        files.current.set(id, f);
        const mime = resolveMime(f);
        return {
          id,
          name: f.name || 'file',
          kind: receipt ? 'receipt' : (attachmentKindFor(mime) ?? 'photo'),
          mime,
          size: f.size,
          status: 'compressing',
          progress: 0,
          path: null,
          error: null,
        };
      });
      setItems((xs) => [...xs, ...fresh]);
      for (const it of fresh) void run(it.id);
    },
    [receipt, run],
  );

  const retry = useCallback((id: string) => void run(id), [run]);

  const remove = useCallback((id: string) => {
    aborters.current.get(id)?.abort();
    files.current.delete(id);
    setItems((xs) => xs.filter((x) => x.id !== id));
  }, []);

  const done = items.filter(isDone).map(({ id, name, kind, mime, size, path }) => ({ id, name, kind, mime, size, path }));
  return {
    items,
    done,
    busy: items.some((x) => x.status === 'compressing' || x.status === 'uploading'),
    failed: items.some((x) => x.status === 'error'),
    add,
    retry,
    remove,
  };
}
