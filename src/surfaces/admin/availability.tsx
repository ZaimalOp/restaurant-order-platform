'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Card, ErrorNote, Field, PageHeader, Select, SkeletonList, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { pick } from '@/core/i18n';

/** Sold-out switches: live for guests at once, no publish (§11.6). */
export function AvailabilityAdmin() {
  const t = useTranslations('admin.availability');
  const locale = useLocale();
  const errText = useErrorText();
  const q = useStaffQuery('menu.availability');
  const set = useStaffCommand('menu.setAvailability', { invalidate: ['menu.availability'] });
  const [until, setUntil] = useState('');
  if (q.isPending) return <SkeletonList />;
  if (!q.data) return <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />;
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Field label={t('until')}>
          {(p) => (
            <Select {...p} value={until} onChange={(e) => setUntil(e.target.value)}>
              <option value="">{t('untilManual')}</option>
              <option value="60">{t('until1h')}</option>
              <option value="180">{t('until3h')}</option>
            </Select>
          )}
        </Field>
      </PageHeader>
      <div className="grid gap-4 xl:grid-cols-2">
        {q.data.categories.map((c) => (
          <Card key={c.id} className="p-4">
            <h2 className="mb-1 font-bold">{pick(locale, c.nameEn, c.nameUr)}</h2>
            <div className="divide-y divide-line">
              {q.data.items
                .filter((i) => i.categoryId === c.id)
                .map((i) => (
                  <Toggle
                    key={i.id}
                    label={pick(locale, i.nameEn, i.nameUr)}
                    hint={i.available ? undefined : t('soldOut')}
                    checked={i.available}
                    disabled={set.isPending}
                    onChange={(v) => set.mutate({ itemId: i.id, available: v, untilMinutes: !v && until ? Number(until) : null }, { onError: (e) => toast(errText(e), 'error') })}
                  />
                ))}
            </div>
          </Card>
        ))}
      </div>
    </>
  );
}
