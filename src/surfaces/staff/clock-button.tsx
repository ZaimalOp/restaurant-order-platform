'use client';

import { LogIn, LogOut } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';

import { Button } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand, useStaffQuery } from '@/core/client/api';
import { formatTime } from '@/core/i18n/dates';

/** Clock in or out from your own phone (D-77), in the staff menu. */
export function ClockButton() {
  const t = useTranslations('staff.clock');
  const locale = useLocale();
  const errText = useErrorText();
  const me = useStaffQuery('clock.me', undefined, { staleTime: 30_000 });
  const opts = { invalidate: ['clock.me', 'clock.board'] as const };
  const clockIn = useStaffCommand('clock.in', { invalidate: [...opts.invalidate] });
  const clockOut = useStaffCommand('clock.out', { invalidate: [...opts.invalidate] });
  if (!me.data) return null;
  const shift = me.data.shift;
  return shift ? (
    <Button
      variant="secondary"
      icon={LogOut}
      busy={clockOut.isPending}
      onClick={() => clockOut.mutate(undefined, { onSuccess: () => toast(t('clockedOut')), onError: (e) => toast(errText(e), 'error') })}
    >
      {t('clockOutSince', { time: formatTime(shift.clockIn, locale) })}
    </Button>
  ) : (
    <Button
      variant="secondary"
      icon={LogIn}
      busy={clockIn.isPending}
      onClick={() => clockIn.mutate(undefined, { onSuccess: () => toast(t('clockedIn')), onError: (e) => toast(errText(e), 'error') })}
    >
      {t('clockIn')}
    </Button>
  );
}
