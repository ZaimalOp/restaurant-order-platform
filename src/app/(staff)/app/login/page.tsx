import { redirect } from 'next/navigation';

import { hasMfa } from '@/core/auth/mfa';
import { authProvider } from '@/core/auth/provider';
import { twoStepOn } from '@/modules/identity';
import '@/bootstrap';
import { LoginForm } from '@/surfaces/staff/login';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  const user = await authProvider().current();
  const codeStep = Boolean(user && (await twoStepOn(user.userId)) && !(await hasMfa(user.userId, 'staff')));
  if (user && !codeStep) redirect('/app');
  const { next } = await searchParams;
  // Only our own staff pages: never an address from outside.
  const safe = next && /^\/(app|platform)(\/[\w./-]*)?$/.test(next) ? next : '/app';
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#071a3a] px-4 py-10">
      <LoginForm next={safe} product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} codeStep={codeStep} />
    </main>
  );
}
