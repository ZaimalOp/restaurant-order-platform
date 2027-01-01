'use client';

import { Copy, Mail, MessageCircle } from 'lucide-react';
import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Button, Modal, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { useErrorText } from '@/core/client/api';
import { formatDate } from '@/core/i18n/dates';
import { HOME } from '@/core/region';
import { usePlatformCommand } from './api';

const TRIAL_DAYS = 14;
const LINK_DAYS = 14;

/** Trials are by invitation (D-88): the founder makes a sign-up link for one owner's email and sends it. */
export function InviteButton() {
  const t = useTranslations('platform.invite');
  const locale = useLocale();
  const errText = useErrorText();
  const make = usePlatformCommand('platform.invite');
  const [open, setOpen] = useState(false);
  const [email, setEmail] = useState('');
  const [made, setMade] = useState<{ url: string; until: string; email: string } | null>(null);
  const close = (o: boolean) => {
    setOpen(o);
    if (!o) {
      setMade(null);
      setEmail('');
    }
  };
  return (
    <>
      <Button variant="secondary" icon={Mail} onClick={() => setOpen(true)}>
        {t('button')}
      </Button>
      <Modal open={open} onOpenChange={close} title={t('title')} hint={t('hint', { days: LINK_DAYS })}>
        {made ? (
          <div className="space-y-4">
            <TextField label={t('link')} value={made.url} readOnly dir="ltr" onFocus={(e) => e.currentTarget.select()} />
            <p className="text-sm text-muted">{t('until', { date: formatDate(made.until, locale, HOME.timeZone), email: made.email })}</p>
            <div className="flex flex-wrap gap-3">
              <Button
                icon={Copy}
                onClick={() => void navigator.clipboard?.writeText(made.url).then(() => toast(t('copied')))}
              >
                {t('copy')}
              </Button>
              <a
                href={`https://wa.me/?text=${encodeURIComponent(t('message', { product: process.env.NEXT_PUBLIC_PRODUCT_NAME ?? '', trial: TRIAL_DAYS, email: made.email, url: made.url }))}`}
                target="_blank"
                rel="noopener noreferrer"
                className="press inline-flex min-h-11 items-center gap-2 rounded-xl border border-line-strong bg-card px-4 font-semibold"
              >
                <MessageCircle className="size-5" aria-hidden />
                {t('whatsapp')}
              </a>
              <Button
                variant="ghost"
                onClick={() => {
                  setMade(null);
                  setEmail('');
                }}
              >
                {t('another')}
              </Button>
            </div>
          </div>
        ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              make.mutate(
                { email: email.trim() },
                {
                  onSuccess: (r) => setMade({ url: `${window.location.origin}${r.path}`, until: String(r.until), email: email.trim() }),
                  onError: (err) => toast(errText(err), 'error'),
                },
              );
            }}
          >
            <TextField label={t('email')} type="email" required value={email} maxLength={200} dir="ltr" autoComplete="off" onChange={(e) => setEmail(e.target.value)} />
            <Button type="submit" size="lg" className="w-full" busy={make.isPending} disabled={!email.trim()}>
              {t('create')}
            </Button>
          </form>
        )}
      </Modal>
    </>
  );
}
