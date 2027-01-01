'use client';

import { Cake, Download, Mail, MessageCircle, Trash2, Users } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useMemo, useState } from 'react';

import { Button, Card, cn, ConfirmDialog, EmptyState, ErrorNote, IconButton, PageHeader, Pill, Segmented, SkeletonList, Table, Td } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { formatDay } from '@/core/i18n/dates';
import { useRegion, useToday } from '@/core/region/client';
import { useCsv } from './shared';
import { waNumber } from './suppliers';

type Guest = Json<StaffOutput<'offers.list'>>['guests'][number];
type Filter = 'all' | 'birthdays' | 'unused' | 'used';

/** Days from today to the next birthday (0 = today), ignoring the year. */
function daysToBirthday(birthday: string, today: string): number {
  const [y] = today.split('-').map(Number);
  const md = birthday.slice(5);
  let next = Date.parse(`${y}-${md}T00:00:00Z`);
  const now = Date.parse(`${today}T00:00:00Z`);
  if (Number.isNaN(next)) next = Date.parse(`${y}-03-01T00:00:00Z`); // 29 February in a short year
  if (next < now) next = Date.parse(`${y + 1}-${md}T00:00:00Z`);
  return Math.round((next - now) / 86_400_000);
}

/**
 * Guests who signed up for the sign-up offer (D-79), for the restaurant's own follow-ups: a WhatsApp message or
 * an email in one tap, birthdays coming up, and who has not used their code yet. Only people who agreed are here.
 */
export function Guests() {
  const t = useTranslations('office.guests');
  const locale = useLocale();
  const errText = useErrorText();
  const api = useStaffApi();
  const today = useToday();
  const { country } = useRegion();
  const csv = useCsv();
  const q = useStaffQuery('offers.list', undefined, { staleTime: 30_000 });
  const forget = useStaffCommand('offers.forget', { invalidate: ['offers.list'] });
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const [filter, setFilter] = useState<Filter>('all');
  const [gone, setGone] = useState<Guest | null>(null);
  const guests = useMemo(() => (q.data?.guests ?? []).filter((g) => !g.phone.startsWith('removed:')), [q.data]);
  const list = guests.filter((g) =>
    filter === 'birthdays'
      ? daysToBirthday(g.birthday, today) <= 14
      : filter === 'unused'
        ? !g.redeemedAt && g.validTo >= today
        : filter === 'used'
          ? Boolean(g.redeemedAt)
          : true,
  );
  if (filter === 'birthdays') list.sort((a, b) => daysToBirthday(a.birthday, today) - daysToBirthday(b.birthday, today));
  const restaurant = me.data?.org.name ?? '';
  const message = (g: Guest) =>
    filter === 'birthdays' || daysToBirthday(g.birthday, today) <= 7
      ? t('waBirthday', { name: g.name.split(' ')[0], restaurant })
      : !g.redeemedAt && g.validTo >= today
        ? t('waReminder', { name: g.name.split(' ')[0], restaurant, code: g.code, to: formatDay(g.validTo, locale) })
        : t('waHello', { name: g.name.split(' ')[0], restaurant });
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')}>
        <Button variant="secondary" icon={Download} disabled={!guests.length} onClick={() => void csv('offers.export', {}, `guests-${today}.csv`)}>
          {t('export')}
        </Button>
      </PageHeader>
      {q.isPending ? (
        <SkeletonList />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !guests.length ? (
        <EmptyState icon={Users} title={t('empty')} hint={t('emptyHint')}>
          <Link href={`/app/${api.org}/${api.branch}/admin/settings`} className="font-semibold underline">
            {t('openSettings')}
          </Link>
        </EmptyState>
      ) : (
        <>
          <Card className="mb-5 flex flex-wrap gap-x-10 gap-y-3 p-4">
            <Stat label={t('total')} value={guests.length} />
            <Stat label={t('used')} value={guests.filter((g) => g.redeemedAt).length} />
            <Stat label={t('birthdaysSoon')} value={guests.filter((g) => daysToBirthday(g.birthday, today) <= 14).length} />
          </Card>
          <Segmented
            label={t('show')}
            value={filter}
            onChange={setFilter}
            className="mb-4 max-w-xl"
            options={[
              { value: 'all', label: t('all') },
              { value: 'birthdays', label: t('birthdays') },
              { value: 'unused', label: t('unused') },
              { value: 'used', label: t('usedFilter') },
            ]}
          />
          <Table head={[t('name'), t('contact'), t('birthday'), t('code'), '']}>
            {list.map((g) => {
              const wa = waNumber(g.phone, country);
              const days = daysToBirthday(g.birthday, today);
              return (
                <tr key={g.id}>
                  <Td>
                    <span className="font-medium">{g.name}</span>
                    <span className="block text-sm text-muted">{t('since', { date: formatDay(g.createdAt.slice(0, 10), locale) })}</span>
                  </Td>
                  <Td>
                    <span className="block tnum" dir="ltr">
                      {g.phone}
                    </span>
                    <span className="block text-sm text-muted break-all" dir="ltr">
                      {g.email}
                    </span>
                  </Td>
                  <Td>
                    <span className="tnum">{formatDay(g.birthday, locale)}</span>
                    {days <= 14 ? (
                      <Pill tone="ready" icon={Cake} className="ms-2">
                        {days === 0 ? t('today') : t('inDays', { n: days })}
                      </Pill>
                    ) : null}
                  </Td>
                  <Td>
                    <span className="font-mono font-bold" dir="ltr">
                      {g.code}
                    </span>
                    <span className={cn('block text-sm', g.redeemedAt ? 'text-s-ready' : g.validTo < today ? 'text-muted' : '')}>
                      {g.redeemedAt
                        ? t('usedOn', { date: formatDay(g.redeemedAt.slice(0, 10), locale) })
                        : g.validTo < today
                          ? t('expired')
                          : t('validTo', { date: formatDay(g.validTo, locale) })}
                    </span>
                  </Td>
                  <Td>
                    <span className="flex justify-end gap-1">
                      {wa ? (
                        <a
                          href={`https://wa.me/${wa}?text=${encodeURIComponent(message(g))}`}
                          target="_blank"
                          rel="noopener noreferrer"
                          aria-label={t('whatsapp', { name: g.name })}
                          className="press grid size-11 place-items-center rounded-lg text-s-ready hover:bg-sunk"
                        >
                          <MessageCircle className="size-5" aria-hidden />
                        </a>
                      ) : null}
                      {g.email ? (
                        <a
                          href={`mailto:${g.email}?subject=${encodeURIComponent(restaurant)}&body=${encodeURIComponent(message(g))}`}
                          aria-label={t('email', { name: g.name })}
                          className="press grid size-11 place-items-center rounded-lg hover:bg-sunk"
                        >
                          <Mail className="size-5" aria-hidden />
                        </a>
                      ) : null}
                      <IconButton label={t('forget', { name: g.name })} icon={Trash2} onClick={() => setGone(g)} />
                    </span>
                  </Td>
                </tr>
              );
            })}
          </Table>
          <p className="mt-3 text-sm text-muted">{t('privacy')}</p>
        </>
      )}
      <ConfirmDialog
        open={gone !== null}
        onOpenChange={(v) => !v && setGone(null)}
        title={gone ? t('forgetAsk', { name: gone.name }) : ''}
        body={t('forgetBody')}
        confirmLabel={t('forgetYes')}
        danger
        busy={forget.isPending}
        onConfirm={() => {
          if (gone)
            forget.mutate(
              { id: gone.id },
              { onSuccess: () => (toast(t('forgotten')), setGone(null)), onError: (e) => toast(errText(e), 'error') },
            );
        }}
      />
    </>
  );
}

function Stat({ label, value }: { label: string; value: number }) {
  return (
    <div>
      <p className="text-sm text-muted">{label}</p>
      <p className="font-display text-3xl font-extrabold tnum">{value}</p>
    </div>
  );
}
