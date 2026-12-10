import { useId, useRef } from 'react';
import { formatBytes, type UploadItem } from './uploads';

const KIND_LABEL: Record<UploadItem['kind'], string> = { photo: 'Photo', video: 'Video', pdf: 'PDF', receipt: 'Receipt' };

function statusText(u: UploadItem): string {
  switch (u.status) {
    case 'compressing': return 'Preparing…';
    case 'uploading': return `Uploading ${Math.round(u.progress * 100)}%`;
    case 'done': return `Uploaded · ${formatBytes(u.size)}`;
    case 'error': return u.error ?? 'Upload failed';
  }
}

export function UploadRow({ item, onRetry, onRemove }: { item: UploadItem; onRetry: () => void; onRemove: () => void }) {
  const pct = Math.round(item.progress * 100);
  return (
    <li className={`rounded-lg border px-3 py-2 ${item.status === 'error' ? 'border-red-300 bg-red-50' : 'border-slate-200 bg-white'}`}>
      <div className="flex items-center gap-3">
        <span className="shrink-0 rounded bg-slate-100 px-1.5 py-0.5 text-[11px] font-semibold text-slate-600 uppercase">
          {KIND_LABEL[item.kind]}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-slate-900">{item.name}</p>
          <p
            className={`text-xs ${item.status === 'error' ? 'font-medium text-red-700' : item.status === 'done' ? 'text-emerald-700' : 'text-slate-500'}`}
            aria-live="polite"
          >
            {item.status === 'done' && <span aria-hidden>✓ </span>}
            {statusText(item)}
          </p>
        </div>
        {item.status === 'error' && (
          <button type="button" onClick={onRetry} className="min-h-11 shrink-0 rounded-md px-3 text-sm font-semibold text-brand-700 hover:bg-brand-50">
            Retry
          </button>
        )}
        <button
          type="button"
          onClick={onRemove}
          aria-label={`Remove ${item.name}`}
          className="min-h-11 min-w-11 shrink-0 rounded-md text-lg text-slate-500 hover:bg-slate-100 hover:text-slate-800"
        >
          ×
        </button>
      </div>
      {(item.status === 'uploading' || item.status === 'compressing') && (
        <div
          role="progressbar"
          aria-label={`Upload progress for ${item.name}`}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200"
        >
          <div className="h-full bg-brand-600 transition-[width]" style={{ width: `${Math.max(4, pct)}%` }} />
        </div>
      )}
    </li>
  );
}

/** Two big buttons: camera (capture) and gallery/files. */
export function FilePickers({
  accept,
  multiple,
  disabled,
  onFiles,
  cameraLabel = 'Take photo',
  pickLabel = 'Choose files',
}: {
  accept: string;
  multiple: boolean;
  disabled?: boolean;
  onFiles: (files: File[]) => void;
  cameraLabel?: string;
  pickLabel?: string;
}) {
  const camRef = useRef<HTMLInputElement>(null);
  const pickRef = useRef<HTMLInputElement>(null);
  const id = useId();
  const handle = (input: HTMLInputElement | null) => {
    if (!input?.files) return;
    const list = Array.from(input.files);
    input.value = ''; // allow picking the same file again after removing it
    if (list.length > 0) onFiles(list);
  };
  const btn =
    'flex min-h-12 flex-1 items-center justify-center gap-2 rounded-lg border-2 border-dashed px-3 text-sm font-semibold ' +
    (disabled ? 'border-slate-200 text-slate-400' : 'border-brand-300 text-brand-800 hover:bg-brand-50');
  return (
    <div className="flex gap-2">
      <button type="button" className={btn} disabled={disabled} onClick={() => camRef.current?.click()}>
        <span aria-hidden>📷</span> {cameraLabel}
      </button>
      <button type="button" className={btn} disabled={disabled} onClick={() => pickRef.current?.click()}>
        <span aria-hidden>📎</span> {pickLabel}
      </button>
      <input
        id={`${id}-camera`}
        ref={camRef}
        type="file"
        accept="image/*"
        capture="environment"
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        onChange={(e) => handle(e.currentTarget)}
      />
      <input
        id={`${id}-pick`}
        ref={pickRef}
        type="file"
        accept={accept}
        multiple={multiple}
        className="sr-only"
        tabIndex={-1}
        aria-hidden
        data-testid={multiple ? 'attachment-input' : 'receipt-input'}
        onChange={(e) => handle(e.currentTarget)}
      />
    </div>
  );
}
