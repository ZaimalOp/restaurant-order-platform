import type { Metadata } from 'next';

import '@/bootstrap';
import { ForgotForm } from '@/surfaces/staff/signup';

export const metadata: Metadata = { title: 'Forgot password' };

export default function ForgotPage() {
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#03272c] px-4 py-10">
      <ForgotForm product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} support={process.env.NEXT_PUBLIC_CONTACT_WHATSAPP || null} />
    </main>
  );
}
