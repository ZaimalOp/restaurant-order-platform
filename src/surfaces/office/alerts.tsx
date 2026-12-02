'use client';

import { AlertOctagon, AlertTriangle, Info, ShieldCheck, type LucideIcon } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Card, cn } from '@/components/ui';
import type { Json } from '@/core/client/api';
import type { StaffOutput } from '@/core/client/types';
import { formatPaisa } from '@/core/money';

export type Alert = Json<StaffOutput<'office.alerts'>>['alerts'][number];

const LOOK: Record<Alert['severity'], { icon: LucideIcon; box: string; text: string }> = {
  critical: { icon: AlertOctagon, box: 'border-s-alert bg-s-alert-soft', text: 'text-s-alert' },
  warning: { icon: AlertTriangle, box: 'border-s-prep bg-s-prep-soft', text: 'text-s-prep' },
  info: { icon: Info, box: 'border-line bg-card', text: 'text-muted' },
};

/** Things to check (D-71), most serious first. Words, a severity label and an icon: never colour alone. */
export function AlertList({ alerts, compact }: { alerts: Alert[]; compact?: boolean }) {
  const t = useTranslations('office.alerts');
  const locale = useLocale();
  const money = (p: number) => formatPaisa(Math.round(p / 100) * 100, locale);
  if (!alerts.length)
    return (
      <p className="flex items-center gap-2 rounded-xl bg-s-ready-soft px-4 py-3 font-medium text-s-ready">
        <ShieldCheck className="size-5 shrink-0" aria-hidden />
        {t('none')}
      </p>
    );
  return (
    <ul className="space-y-2">
      {alerts.map((a) => {
        const L = LOOK[a.severity];
        return (
          <li key={a.kind}>
            <Card className={cn('flex gap-3 border-s-4 p-3 sm:p-4', L.box)}>
              <L.icon className={cn('mt-0.5 size-5 shrink-0', L.text)} aria-hidden />
              <div className="min-w-0 flex-1">
                <p className="flex flex-wrap items-baseline gap-x-2 font-semibold">
                  <span className={cn('text-xs font-bold', L.text)}>{t(`severity.${a.severity}`)}</span>
                  {t(`kind.${a.kind}`, { count: a.count, amount: money(a.amountPaisa), detail: a.detail ?? '' })}
                </p>
                {compact ? null : (
                  <>
                    {a.people.length ? <p className="mt-0.5 text-sm">{t('by', { who: a.people.map((p) => (p.count > 1 ? `${p.name} (${p.count})` : p.name)).join(', ') })}</p> : null}
                    {a.usualPaisa !== null ? <p className="mt-0.5 text-sm text-muted">{t('usual', { amount: money(a.usualPaisa) })}</p> : null}
                    <p className="mt-1 text-sm text-muted">{t(`why.${a.kind}`)}</p>
                  </>
                )}
              </div>
            </Card>
          </li>
        );
      })}
    </ul>
  );
}
