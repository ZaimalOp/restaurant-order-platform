import { redirect } from 'next/navigation';

export default async function Page({ params }: { params: Promise<{ org: string }> }) {
  redirect(`/app/${(await params).org}/admin/overview`);
}
