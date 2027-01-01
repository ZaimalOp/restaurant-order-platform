import { NextIntlClientProvider } from 'next-intl';
import { getLocale } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { can } from '@/core/auth/authorize';
import { dirOf, isLocale } from '@/core/i18n';
import { pickMessages } from '@/core/i18n/messages';
import { RegionProvider } from '@/core/region/client';
import { lookPreview } from '@/pipeline/look';
import { LookPreview } from '@/surfaces/admin/look-preview';
import { pageContext } from '../../../../../_lib/session';

/** The live preview inside the Design page (D-92). Only who may change the look may open it, and only our own page may frame it. */
export default async function Page({ params, searchParams }: { params: Promise<{ org: string }>; searchParams: Promise<{ lang?: string }> }) {
  const ctx = await pageContext((await params).org, null);
  if (!can(ctx, 'org.settings.edit')) notFound();
  const asked = (await searchParams).lang;
  const here = await getLocale();
  const lang = isLocale(asked) ? asked : isLocale(here) ? here : 'en';
  const [data, messages] = await Promise.all([lookPreview(ctx), pickMessages(lang, ['common', 'errors', 'guest'])]);
  return (
    <NextIntlClientProvider locale={lang} messages={messages}>
      <RegionProvider region={data.state.restaurant.region}>
        <LookPreview data={JSON.parse(JSON.stringify(data))} product={process.env.NEXT_PUBLIC_PRODUCT_NAME ?? ''} lang={lang} dir={dirOf(lang)} />
      </RegionProvider>
    </NextIntlClientProvider>
  );
}
