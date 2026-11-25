'use client';

import { LogOut } from 'lucide-react';
import { useTranslations } from 'next-intl';

import { Button } from '@/components/ui';

export async function logout() {
  await fetch('/api/auth/logout', { method: 'POST' });
  // A full page load on purpose: it drops every cached screen of the person who logged out.
  window.location.replace('/app/login');
}

export function LogoutButton() {
  const t = useTranslations('staff');
  return (
    <Button variant="secondary" icon={LogOut} onClick={logout}>
      {t('logout')}
    </Button>
  );
}
