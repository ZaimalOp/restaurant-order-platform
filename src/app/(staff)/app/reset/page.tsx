import type { Metadata } from 'next';
import { notFound } from 'next/navigation';

import '@/bootstrap';
import { ResetForm } from '@/surfaces/staff/signup';

export const metadata: Metadata = { title: 'Choose a new password', referrer: 'no-referrer' };

export default async function ResetPage({ searchParams }: { searchParams: Promise<{ token?: string }> }) {
  const { token } = await searchParams;
  if (!token || token.length < 20 || token.length > 200) notFound();
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#03272c] px-4 py-10">
      <ResetForm product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} token={token} />
    </main>
  );
}
