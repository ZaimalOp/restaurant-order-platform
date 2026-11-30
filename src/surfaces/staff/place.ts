'use client';

import { useLocale, useTranslations } from 'next-intl';

import { formatTime } from '@/core/i18n/dates';

export type Takeaway = { name: string | null; at: string | Date | null } | null | undefined;

/** "Table 5", or for a takeaway visit "Takeaway · Ayesha · 19:30" (D-60). */
export function usePlace(): (table: string, takeaway?: Takeaway) => string {
  const tc = useTranslations('common');
  const locale = useLocale();
  return (table, takeaway) => (takeaway ? tc('takeawayFor', { name: takeaway.name || tc('takeawayGuest'), time: takeaway.at ? formatTime(takeaway.at, locale) : tc('asap') }) : tc('table', { label: table }));
}
