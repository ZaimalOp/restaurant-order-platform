import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { authProvider } from '@/core/auth/provider';
import { findPlatformUser } from '@/modules/platform';
import '@/bootstrap';
import { LoginForm } from '@/surfaces/staff/login';

export const metadata: Metadata = { robots: { index: false, follow: false } };

/** The founder console's own login (D-87). Restaurant owners and staff use /app/login. */
export default async function FounderLoginPage() {
  const user = await authProvider().current();
  if (user && (await findPlatformUser(user.userId))) redirect('/platform');
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#071a3a] px-4 py-10">
      <LoginForm next="/platform" area="platform" product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} />
    </main>
  );
}
