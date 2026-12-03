'use client';

import { Camera, Eye, Sparkles, Trash2, X } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Button, cn } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { useUpload } from '../admin/upload';

export type Reading = Json<StaffOutput<'expenses.readReceipt'>>;
export type BillReading = Json<StaffOutput<'purchases.readBill'>>;

/**
 * A photo of the bill (D-69): taken with the phone's camera or picked from the gallery, shown at once from the
 * phone itself, sent straight to private storage. With `onRead`, the AI can fill the form from it.
 */
export function ReceiptField({
  upload,
  onUpload,
  saved,
  onView,
  removed,
  onRemove,
  onRead,
  onReadBill,
}: {
  upload: string | null;
  onUpload: (path: string | null) => void;
  saved?: boolean;
  onView?: () => void;
  removed?: boolean;
  onRemove?: (removed: boolean) => void;
  onRead?: (r: Reading) => void;
  /** Reads a supplier's bill line by line instead (D-74). */
  onReadBill?: (r: BillReading) => void;
}) {
  const t = useTranslations('office');
  const errText = useErrorText();
  const send = useUpload('receipt');
  const read = useStaffCommand('expenses.readReceipt');
  const readBill = useStaffCommand('purchases.readBill');
  const ref = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<string | null>(null);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true);
    setNote(null);
    try {
      const path = await send(file);
      setPreview(URL.createObjectURL(file));
      onUpload(path);
    } catch (e) {
      toast(errText(e), 'error');
    }
    setBusy(false);
  };

  return (
    <div className="rounded-xl border border-dashed border-line-strong p-3">
      <input
        ref={ref}
        type="file"
        accept="image/*"
        className="sr-only"
        tabIndex={-1}
        aria-label={t('receipt.add')}
        onChange={(e) => void pick(e.target.files?.[0]).finally(() => (e.target.value = ''))}
      />
      <div className="flex flex-wrap items-center gap-3">
        {preview ? (
          // A local preview of the photo just taken; it never leaves the phone this way.
          <img
            src={preview}
            alt={t('receipt.preview')}
            className="size-16 rounded-lg border border-line object-cover"
          />
        ) : (
          <span className="grid size-16 place-items-center rounded-lg bg-sunk text-muted">
            <Camera className="size-6" aria-hidden />
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="font-semibold">{t('receipt.title')}</p>
          <p className="text-sm text-muted">
            {upload
              ? t('receipt.ready')
              : saved && !removed
                ? t('receipt.saved')
                : removed
                  ? t('receipt.willRemove')
                  : t('receipt.hint')}
          </p>
        </div>
        <div className="flex basis-full flex-wrap gap-2">
          {saved && !upload && !removed && onView ? (
            <Button size="sm" variant="secondary" icon={Eye} onClick={onView}>
              {t('receipt.view')}
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" icon={Camera} busy={busy} onClick={() => ref.current?.click()}>
            {upload || (saved && !removed) ? t('receipt.replace') : t('receipt.add')}
          </Button>
          {upload ? (
            <Button
              size="sm"
              variant="ghost"
              icon={X}
              onClick={() => {
                setPreview(null);
                setNote(null);
                onUpload(null);
              }}
            >
              {t('receipt.discard')}
            </Button>
          ) : saved && onRemove ? (
            <Button size="sm" variant="ghost" icon={Trash2} onClick={() => onRemove(!removed)}>
              {removed ? t('restore') : t('receipt.remove')}
            </Button>
          ) : null}
        </div>
      </div>
      {upload && (onRead || onReadBill) ? (
        <div className="mt-3 flex flex-wrap items-center gap-3 border-t border-line pt-3">
          <Button
            size="sm"
            icon={Sparkles}
            busy={read.isPending || readBill.isPending}
            onClick={() =>
              onReadBill
                ? readBill.mutate(
                    { path: upload },
                    {
                      onSuccess: (r) => {
                        onReadBill(r);
                        setNote(
                          r.demo
                            ? t('receipt.demoRead')
                            : r.lines.some((l) => !l.stockItemId || l.quantity === null)
                              ? t('receipt.lowRead')
                              : t('receipt.didRead'),
                        );
                      },
                      onError: (e) => toast(errText(e), 'error'),
                    },
                  )
                : read.mutate(
                    { path: upload },
                    {
                      onSuccess: (r) => {
                        onRead?.(r);
                        setNote(
                          r.demo
                            ? t('receipt.demoRead')
                            : r.confidence === 'low'
                              ? t('receipt.lowRead')
                              : t('receipt.didRead'),
                        );
                      },
                      onError: (e) => toast(errText(e), 'error'),
                    },
                  )
            }
          >
            {t('receipt.read')}
          </Button>
          {note ? (
            <p className={cn('text-sm', note === t('receipt.didRead') ? 'text-muted' : 'font-semibold text-s-hold')}>
              {note}
            </p>
          ) : (
            <p className="text-sm text-muted">{t('receipt.readHint')}</p>
          )}
        </div>
      ) : null}
    </div>
  );
}
