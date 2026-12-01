import { redirect } from 'next/navigation';

export default async function Page({ params }: { params: Promise<{ org: string; branch: string }> }) {
  const { org, branch } = await params;
  redirect(`/app/${org}/${branch}/office/overview`);
}
