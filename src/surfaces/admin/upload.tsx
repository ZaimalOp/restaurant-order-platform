'use client';

import { Upload } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useRef, useState } from 'react';

import { Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { ApiError, useErrorText, useStaffCommand } from '@/core/client/api';
import type { StaffInput } from '@/core/client/types';

type Start = StaffInput<'upload.start'>;
const MAX_BYTES = 8 * 1024 * 1024;

/** Sends a file straight to storage; the server only hands out a short-lived target (D-18). */
export function useUpload(purpose: Start['purpose']) {
  const start = useStaffCommand('upload.start');
  return async (file: File): Promise<string> => {
    if (file.size > MAX_BYTES) throw new ApiError('UPLOAD_REJECTED', 413);
    const target = await start.mutateAsync({ contentType: file.type as Start['contentType'], purpose });
    const res = await fetch(target.url, { method: target.method, headers: target.headers, body: file });
    if (!res.ok) throw new ApiError('UPLOAD_REJECTED', res.status);
    return target.path;
  };
}

export function UploadButton({ purpose, label, accept = 'image/jpeg,image/png,image/webp,image/heic,image/avif', onUploaded, multiple }: { purpose: Start['purpose']; label: string; accept?: string; multiple?: boolean; onUploaded: (paths: string[], files: File[]) => void | Promise<void> }) {
  const t = useTranslations('common');
  const errText = useErrorText();
  const ref = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const upload = useUpload(purpose);
  return (
    <>
      <input
        ref={ref}
        type="file"
        className="sr-only"
        tabIndex={-1}
        aria-label={label}
        accept={accept}
        multiple={multiple}
        onChange={async (e) => {
          const files = [...(e.target.files ?? [])].slice(0, 10);
          e.target.value = '';
          if (!files.length) return;
          setBusy(true);
          try {
            const paths: string[] = [];
            for (const f of files) paths.push(await upload(f));
            await onUploaded(paths, files);
          } catch (err) {
            toast(errText(err), 'error');
          }
          setBusy(false);
        }}
      />
      <Button variant="secondary" icon={Upload} busy={busy} onClick={() => ref.current?.click()}>
        {busy ? t('uploading') : label}
      </Button>
    </>
  );
}
