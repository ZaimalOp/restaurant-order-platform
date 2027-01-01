'use client';

import { useTranslations } from 'next-intl';

import { useDates } from '@/core/region/client';

export type Takeaway = { name: string | null; at: string | Date | null } | null | undefined;

/** "Table 5", or for a takeaway visit "Takeaway · Ayesha · 19:30" (D-60). */
export function usePlace(): (table: string, takeaway?: Takeaway) => string {
  const dates = useDates();
  const tc = useTranslations('common');
  return (table, takeaway) => (takeaway ? tc('takeawayFor', { name: takeaway.name || tc('takeawayGuest'), time: takeaway.at ? dates.time(takeaway.at) : tc('asap') }) : tc('table', { label: table }));
}
