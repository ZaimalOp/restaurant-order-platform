'use client';

import { RotateCcw, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect } from 'react';

import { Button, EmptyState } from '@/components/ui';
import { reportClientError } from '@/core/client/report';

export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useTranslations('common');
  useEffect(() => reportClientError(error), [error]);
  return (
    <main className="grid min-h-dvh place-items-center">
      <EmptyState icon={TriangleAlert} title={t('errorTitle')} hint={t('errorHint')}>
        <Button icon={RotateCcw} onClick={reset}>
          {t('retry')}
        </Button>
      </EmptyState>
    </main>
  );
}
