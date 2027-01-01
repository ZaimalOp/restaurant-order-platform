'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { ConfirmDialog, Toggle } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText, useStaffCommand } from '@/core/client/api';

/** Saying no to one waiting phone. "Nobody at this table" also blocks it, unless staff switch that off (D-90). */
export function RejectDialog({ visitId, onClose }: { visitId: string | null; onClose: () => void }) {
  const t = useTranslations('waiter');
  const tc = useTranslations('common');
  const errText = useErrorText();
  const reject = useStaffCommand('visit.reject', { invalidate: ['waiter.home', 'floor.view', 'visit.detail'] });
  // Null follows the reason; a tap on the switch decides.
  const [choice, setChoice] = useState<boolean | null>(null);
  const nobody = t('rejectReasons.nobody');
  const close = () => {
    setChoice(null);
    onClose();
  };
  return (
    <ConfirmDialog
      open={visitId !== null}
      onOpenChange={(o) => !o && close()}
      title={t('rejectTitle')}
      body={t('rejectBody')}
      confirmLabel={t('reject')}
      danger
      busy={reject.isPending}
      reason={{
        label: tc('reason'),
        required: true,
        suggestions: [nobody, t('rejectReasons.duplicate'), t('rejectReasons.closed')],
        below: (reason) => <Toggle label={t('blockPhone')} hint={t('blockPhoneHint')} checked={choice ?? reason.trim() === nobody} onChange={setChoice} />,
      }}
      onConfirm={async (reason) => {
        const block = choice ?? reason === nobody;
        try {
          await reject.mutateAsync({ visitId: visitId!, reason, block });
          toast(block ? t('rejectedBlocked') : t('rejected'), 'info');
          close();
        } catch (e) {
          toast(errText(e), 'error');
        }
      }}
    />
  );
}
