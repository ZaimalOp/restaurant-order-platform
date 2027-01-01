'use client';

import { useLocale, useTranslations } from 'next-intl';

import { LOCALE_COOKIE } from '@/core/i18n';
import { cn } from './ui/cn';

/** Switches between English and Urdu. The whole page reloads, because direction changes too. */
export function setLocaleCookie(locale: 'en' | 'ur') {
  document.cookie = `${LOCALE_COOKIE}=${locale};path=/;max-age=31536000;samesite=lax`;
  window.location.reload();
}

export function LanguageToggle({ className, onSwitch }: { className?: string; onSwitch?: () => void }) {
  const locale = useLocale();
  const t = useTranslations('common');
  const next = locale === 'ur' ? 'en' : 'ur';
  // The one Urdu word on an English page uses the phone's own font: it is not worth a 90 KB download.
  return (
    <button type="button" lang={next} onClick={() => (onSwitch ? onSwitch() : setLocaleCookie(next))} aria-label={`${t('language')}: ${next === 'ur' ? t('urdu') : t('english')}`} style={next === 'ur' ? { fontFamily: 'system-ui, sans-serif' } : undefined} className={cn('press min-h-11 rounded-xl border border-line-strong bg-card px-3 font-semibold', className)}>
      {next === 'ur' ? t('urdu') : t('english')}
    </button>
  );
}
