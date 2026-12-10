import { useMemo } from 'react';
import { formatMyt } from '../../lib/dates';
import type { Attachment } from '../../types/domain';
import { signAttachmentUrls } from './api';
import { useAsync } from './useAsync';

const KIND_LABEL: Record<Attachment['kind'], string> = { photo: 'Photo', video: 'Video', pdf: 'PDF', receipt: 'Receipt' };

function fileName(path: string): string {
  return path.split('/').pop() ?? path;
}

function sizeLabel(bytes: number | null): string {
  if (!bytes) return '';
  return bytes >= 1_048_576 ? `${(bytes / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}

export function AttachmentsList({ attachments }: { attachments: readonly Attachment[] }) {
  const paths = useMemo(() => attachments.map((a) => a.storage_path), [attachments]);
  const urls = useAsync(() => signAttachmentUrls(paths), [paths.join('|')]);

  if (attachments.length === 0) return <p className="text-sm text-slate-500">No attachments.</p>;
  return (
    <ul className="divide-y divide-slate-100">
      {attachments.map((a) => {
        const url = urls.data?.[a.storage_path] ?? null;
        return (
          <li key={a.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
            <div className="min-w-0">
              <p className="truncate text-sm text-slate-900">
                <span className="mr-2 rounded bg-slate-100 px-1.5 py-0.5 text-xs text-slate-700">{KIND_LABEL[a.kind]}</span>
                {fileName(a.storage_path)}
              </p>
              <p className="text-xs text-slate-500">
                {[sizeLabel(a.size_bytes), a.created_by, formatMyt(a.created_at)].filter(Boolean).join(' · ')}
              </p>
            </div>
            {urls.status === 'loading' ? (
              <span className="text-xs text-slate-400">Checking…</span>
            ) : url ? (
              <a href={url} target="_blank" rel="noopener noreferrer" className="tap inline-flex items-center justify-center text-sm font-medium text-brand-700 hover:underline">
                Open<span className="sr-only"> {fileName(a.storage_path)}</span>
              </a>
            ) : (
              <span className="text-xs text-slate-500" title="The file is not in storage (demo seed data uses placeholder paths).">
                File not available
              </span>
            )}
          </li>
        );
      })}
    </ul>
  );
}
