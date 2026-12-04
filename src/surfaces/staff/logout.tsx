'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui';
import { forgetOffline } from '@/core/client/offline';

/** Actions still waiting on this device for the connection (D-72), on any branch. */
function waiting(): number {
  try {
    const raw = localStorage.getItem('qrs.offline.queue');
    return raw ? (JSON.parse(raw) as unknown[]).length : 0;
  } catch {
    return 0;
  }
}

/**
 * Logs out. Actions still waiting for the connection would otherwise be sent later under the next person's login,
 * so the person is asked first; going ahead drops them, with everything else this device kept for them.
 */
export async function logout(confirmText?: (n: number) => string, to = '/app/login') {
  const n = waiting();
  if (n > 0 && !window.confirm(confirmText ? confirmText(n) : String(n))) return;
  forgetOffline();
  await fetch('/api/auth/logout', { method: 'POST' });
  // A full page load on purpose: it drops every cached screen of the person who logged out.
  window.location.replace(to);
}

/** The log-out handler with the warning in the person's language. */
export function useLogout(to = '/app/login') {
  const t = useTranslations('staff');
  return () => logout((n) => t('offlineLogout', { n }), to);
}

export function LogoutButton() {
  const t = useTranslations('staff');
  const out = useLogout();
  return (
    <Button variant="secondary" icon={LogOut} onClick={out}>
      {t('logout')}
    </Button>
  );
}
