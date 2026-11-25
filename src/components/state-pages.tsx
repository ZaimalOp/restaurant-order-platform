'use client';

import { Compass, QrCode } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { EmptyState } from './ui';

/** Whole-page states that server pages can render: an icon component cannot cross from server to client. */
export function NotFoundState() {
  const t = useTranslations('common');
  return (
    <main className="grid min-h-dvh place-items-center">
      <EmptyState icon={Compass} title={t('notFoundTitle')} hint={t('notFoundHint')} />
    </main>
  );
}

export function DeadQrState() {
  const t = useTranslations('guest');
  return (
    <main className="grid min-h-dvh place-items-center">
      <EmptyState icon={QrCode} title={t('qrDeadTitle')} hint={t('qrDeadHint')} />
    </main>
  );
}
