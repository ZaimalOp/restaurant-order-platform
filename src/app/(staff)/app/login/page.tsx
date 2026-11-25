import { redirect } from 'next/navigation';

import { authProvider } from '@/core/auth/provider';
import '@/bootstrap';
import { LoginForm } from '@/surfaces/staff/login';

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string }> }) {
  if (await authProvider().current()) redirect('/app');
  const { next } = await searchParams;
  // Only our own staff pages: never an address from outside.
  const safe = next && /^\/(app|platform)(\/[\w./-]*)?$/.test(next) ? next : '/app';
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#03272c] px-4 py-10">
      <LoginForm next={safe} product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} />
    </main>
  );
}
