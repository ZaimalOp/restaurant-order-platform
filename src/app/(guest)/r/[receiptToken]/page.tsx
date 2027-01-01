import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';

import '@/bootstrap';
import { Look } from '@/core/client/scheme';
import { formatDateTime } from '@/core/i18n/dates';
import { RegionProvider } from '@/core/region/client';
import { resolveReceipt } from '@/modules/billing';
import { designCss, own } from '@/modules/config/client';
import { receiptView } from '@/pipeline/guest';
import { BillLines } from '@/surfaces/guest/bill';
import { Logo, RestaurantLinks } from '@/surfaces/guest/look';

/** Public receipt. Reached only with its own random link; shows nothing but this bill. */
export default async function ReceiptPage({ params }: { params: Promise<{ receiptToken: string }> }) {
  const found = await resolveReceipt((await params).receiptToken);
  if (!found) notFound();
  const r = JSON.parse(JSON.stringify(await receiptView(found.orgId, found.branchId, found.billId))) as Awaited<ReturnType<typeof receiptView>>;
  const [t, tc, locale] = await Promise.all([getTranslations('guest'), getTranslations('common'), getLocale()]);
  const when = r.bill.issuedAt ? formatDateTime(r.bill.issuedAt, locale, r.region.timeZone) : r.businessDate;
  return (
    <main className="mx-auto max-w-md px-4 py-8">
      {/* Paper is light, whatever the menu's background is. */}
      <Look scheme={{ color: r.color, accent: r.accent, surface: r.surface === 'dark' ? 'light' : r.surface }} css={designCss(r.design)} />
      <div className="mb-5 flex items-center gap-3">
        {r.logo ? <Logo src={r.logo} shape={r.design.header.logo} /> : null}
        <div>
          <h1 className="font-display text-xl font-bold">{r.restaurant}</h1>
          <p className="text-sm text-muted">
            {r.branch} · {tc('table', { label: r.table })}
          </p>
        </div>
      </div>
      <p className="mb-3 text-sm text-muted">
        {t('receiptDate')}: {when} · {tc(`bill.${r.bill.status}`)}
        {r.externalRef ? ` · ${t('tillInvoice', { ref: r.externalRef })}` : ''}
      </p>
      <RegionProvider region={r.region}>
        <BillLines bill={r.bill as never} title={t('bill', { n: r.bill.number })} />
      </RegionProvider>
      {own(r.design.thanks, locale, '') ? <p className="mt-6 text-center font-display text-xl font-bold">{own(r.design.thanks, locale, '')}</p> : null}
      <RestaurantLinks links={r.design.links} className="no-print pt-5" />
    </main>
  );
}
