import type { Metadata } from 'next';
import { redirect } from 'next/navigation';

import { authProvider } from '@/core/auth/provider';
import '@/bootstrap';
import { SignupForm } from '@/surfaces/staff/signup';

export const metadata: Metadata = { title: 'Start your free trial' };

export default async function SignupPage() {
  if (await authProvider().current()) redirect('/app');
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#071a3a] px-4 py-10">
      <SignupForm product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} />
    </main>
  );
}
