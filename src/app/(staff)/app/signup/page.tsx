import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { authProvider } from '@/core/auth/provider';
import '@/bootstrap';
import { inviteState } from '@/pipeline/invite';
import { InviteOnly, SignupForm } from '@/surfaces/staff/signup';

export const metadata: Metadata = { title: 'Start your free trial', robots: { index: false }, referrer: 'no-referrer' };

/** Only an invitation link from the founder opens the form (D-88). */
export default async function SignupPage({ searchParams }: { searchParams: Promise<{ invite?: string | string[] }> }) {
  if (await authProvider().current()) redirect('/app');
  const { invite } = await searchParams;
  const token = typeof invite === 'string' ? invite : '';
  const state = inviteState(token);
  const product = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? '';
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#071a3a] px-4 py-10">
      {state === 'ok' ? <SignupForm product={product} invite={token} /> : <InviteOnly product={product} expired={state === 'expired'} />}
    </main>
  );
}
