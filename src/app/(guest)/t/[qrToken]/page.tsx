import type { Metadata } from 'next';

import { findOrg } from '@/modules/platform';
import { resolveQr } from '@/modules/floor';
import { GuestPage } from '../../../_lib/guest-page';

type Props = { params: Promise<{ qrToken: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const found = await resolveQr((await params).qrToken);
  const org = found ? await findOrg(found.orgId) : null;
  return { title: org?.name ?? process.env.NEXT_PUBLIC_PRODUCT_NAME };
}

export default async function Page({ params }: Props) {
  return <GuestPage token={(await params).qrToken} />;
}
