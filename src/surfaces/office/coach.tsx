'use client';

import { ArrowUpRight, ChefHat, TrendingUp, Megaphone, Sparkles, Star, Wrench } from 'lucide-react';
import Link from 'next/link';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Card, cn, EmptyState, ErrorNote, PageHeader, Pill, SkeletonList } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffApi, useStaffCommand, useStaffQuery, type Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { pick } from '@/core/i18n';
import { formatPaisa } from '@/core/money';
import { usePeriod } from './shared';

type Advice = Json<StaffOutput<'office.coach'>>['advice'][number];
const ORDER: Advice['kind'][] = ['raise_price', 'nudge', 'promote', 'rework', 'add_recipe', 'keep'];
const ICON = {
  raise_price: ArrowUpRight,
  nudge: TrendingUp,
  promote: Megaphone,
  rework: Wrench,
  add_recipe: ChefHat,
  keep: Star,
} as const;

/**
 * The menu coach (D-75): what to do about each dish, with the money it makes. A suggested price can be used in
 * one tap; it reaches guests when the menu is published, like any other price change.
 */
export function Coach() {
  const t = useTranslations('office.coach');
  const locale = useLocale();
  const errText = useErrorText();
  const api = useStaffApi();
  const me = useStaffQuery('me.branch', undefined, { staleTime: 60_000 });
  const { range, valid, picker } = usePeriod('30');
  const q = useStaffQuery('office.coach', range, { enabled: valid, staleTime: 60_000 });
  const prices = useStaffCommand('menu.bulkPrices', { invalidate: ['office.coach'] });
  const publish = useStaffCommand('menu.publish', { invalidate: ['office.coach'] });
  const [changed, setChanged] = useState<string[]>([]);
  const money = (p: number) => formatPaisa(Math.round(p / 100) * 100, locale);
  const canEdit = me.data?.permissions.includes('menu.edit');
  const canPublish = me.data?.permissions.includes('menu.publish');
  const fail = (e: unknown) => toast(errText(e), 'error');
  const advice = q.data?.advice ?? [];
  const gain = advice.reduce((n, a) => n + (a.monthlyGainPaisa ?? 0), 0);
  return (
    <>
      <PageHeader title={t('title')} hint={t('hint')} />
      {picker}
      {changed.length ? (
        <Card className="mb-5 flex flex-wrap items-center justify-between gap-3 border-brand bg-brand-soft p-4">
          <p className="font-semibold">{t('changed', { n: changed.length })}</p>
          {canPublish ? (
            <Button
              icon={Sparkles}
              busy={publish.isPending}
              onClick={() =>
                publish.mutate(undefined, { onSuccess: () => (toast(t('published')), setChanged([])), onError: fail })
              }
            >
              {t('publish')}
            </Button>
          ) : (
            <Link href={`/app/${api.org}/${api.branch}/admin/menu`} className="font-semibold underline">
              {t('openMenu')}
            </Link>
          )}
        </Card>
      ) : null}
      {q.isPending ? (
        <SkeletonList rows={3} />
      ) : !q.data ? (
        <ErrorNote message={errText(q.error)} onRetry={() => void q.refetch()} />
      ) : !advice.length ? (
        <EmptyState icon={ChefHat} title={t('empty')} hint={t('emptyHint')} />
      ) : (
        <div className="space-y-6">
          {gain > 0 ? (
            <p className="rounded-xl bg-s-ready-soft px-4 py-3 font-semibold text-s-ready">
              {t('gain', { amount: money(gain) })}
            </p>
          ) : null}
          {ORDER.map((kind) => {
            const list = advice.filter((a) => a.kind === kind);
            if (!list.length) return null;
            const Icon = ICON[kind];
            return (
              <section key={kind} aria-label={t(`kind.${kind}.title`)}>
                <h2 className="mb-1 flex items-center gap-2 text-lg font-bold">
                  <Icon className="size-5 text-brand-strong" aria-hidden />
                  {t(`kind.${kind}.title`)} <span className="text-muted tnum">({list.length})</span>
                </h2>
                <p className="mb-3 text-sm text-muted">{t(`kind.${kind}.hint`)}</p>
                <div className="grid gap-3 md:grid-cols-2">
                  {list.map((a) => (
                    <Card key={a.id} className={cn('p-4', changed.includes(a.id) && 'opacity-60')}>
                      <div className="flex items-start justify-between gap-2">
                        <p className="font-semibold">{pick(locale, a.name, a.nameUr)}</p>
                        <Pill tone={a.class === 'star' ? 'ready' : a.class === 'dog' ? 'alert' : 'new'}>
                          {t(`class.${a.class}`)}
                        </Pill>
                      </div>
                      <p className="mt-1 text-sm text-muted">
                        {[
                          t('sold', { n: a.quantity }),
                          t('price', { price: money(a.pricePaisa) }),
                          a.foodCostBps !== null ? t('foodCost', { pct: Math.round(a.foodCostBps / 100) }) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {(a.kind === 'raise_price' || a.kind === 'nudge') && a.suggestedPaisa !== null ? (
                        <div className="mt-3 flex flex-wrap items-center gap-3">
                          <p className="font-semibold">
                            {t('suggest', {
                              price: money(a.suggestedPaisa),
                              gain: money(a.monthlyGainPaisa ?? 0),
                              pct: Math.round(((a.costPaisa ?? 0) * 100) / a.suggestedPaisa),
                            })}
                          </p>
                          {canEdit && !changed.includes(a.id) ? (
                            <Button
                              size="sm"
                              busy={prices.isPending}
                              onClick={() =>
                                prices.mutate(
                                  { changes: [{ itemId: a.id, basePricePaisa: a.suggestedPaisa! }] },
                                  {
                                    onSuccess: () => (setChanged((c) => [...c, a.id]), toast(t('priceSet'))),
                                    onError: fail,
                                  },
                                )
                              }
                            >
                              {t('use')}
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                    </Card>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </>
  );
}
