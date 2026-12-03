'use client';

import { ShieldCheck } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Modal, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { ApiError, callApi, useErrorText, useStaffApi, useStaffQuery } from '@/core/client/api';

/**
 * Two-step login (D-83) in the staff menu: set it up with an authenticator app, or turn it off with a current
 * code. Uses the whole-restaurant path, so it works from any screen.
 */
export function TwoStepButton() {
  const t = useTranslations('staff.twoStep');
  const api = useStaffApi();
  const q = useStaffQuery('me.twoStep', undefined, { staleTime: 60_000 });
  const [open, setOpen] = useState(false);
  if (!q.data) return null;
  return (
    <>
      <Button variant="secondary" icon={ShieldCheck} onClick={() => setOpen(true)}>
        {q.data.on ? t('on') : t('button')}
      </Button>
      {open ? <TwoStepDialog on={q.data.on} base={api} onClose={() => (setOpen(false), void q.refetch())} /> : null}
    </>
  );
}

function TwoStepDialog({ on, base, onClose }: { on: boolean; base: ReturnType<typeof useStaffApi>; onClose: () => void }) {
  const t = useTranslations('staff.twoStep');
  const errText = useErrorText();
  const [setup, setSetup] = useState<{ secret: string; qr: string } | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const run = async <T,>(op: string, input: unknown): Promise<T | null> => {
    setBusy(true);
    try {
      return await callApi<T>(base.transport, op, 'command', input);
    } catch (e) {
      toast(e instanceof ApiError && e.code === 'WRONG_PIN' ? t('wrong') : errText(e), 'error');
      return null;
    } finally {
      setBusy(false);
      setCode('');
    }
  };
  const codeField = (
    <TextField
      label={t('code')}
      inputMode="numeric"
      autoComplete="one-time-code"
      maxLength={6}
      dir="ltr"
      value={code}
      onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="max-w-48"
    />
  );
  return (
    <Modal open onOpenChange={(o) => !o && onClose()} title={t('title')} hint={t('intro')}>
      {on ? (
        <div className="space-y-3">
          <p className="font-semibold text-s-ready">{t('on')}</p>
          <p className="text-sm text-muted">{t('offHint')}</p>
          {codeField}
          <Button
            variant="danger"
            busy={busy}
            disabled={code.length !== 6}
            onClick={async () => {
              if (await run('me.twoStepOff', { code })) {
                toast(t('turnedOff'));
                onClose();
              }
            }}
          >
            {t('turnOff')}
          </Button>
        </div>
      ) : !setup ? (
        <Button
          icon={ShieldCheck}
          busy={busy}
          onClick={async () => {
            const r = await run<{ secret: string; qr: string }>('me.twoStepStart', {});
            if (r) setSetup(r);
          }}
        >
          {t('start')}
        </Button>
      ) : (
        <div className="space-y-3">
          <p className="font-semibold">{t('step1')}</p>
          <img src={setup.qr} alt={t('step1')} width={200} height={200} className="rounded-xl bg-white p-2" />
          <p className="text-sm text-muted">{t('manual')}</p>
          <p className="font-mono text-sm break-all select-all" dir="ltr">
            {setup.secret.replace(/(.{4})/g, '$1 ').trim()}
          </p>
          <p className="font-semibold">{t('step2')}</p>
          {codeField}
          <Button
            busy={busy}
            disabled={code.length !== 6}
            onClick={async () => {
              if (await run('me.twoStepConfirm', { code })) {
                toast(t('turnedOn'));
                onClose();
              }
            }}
          >
            {t('turnOn')}
          </Button>
        </div>
      )}
    </Modal>
  );
}
