import { notFound } from 'next/navigation';
import { getLocale, getTranslations } from 'next-intl/server';
import type { CSSProperties } from 'react';

import '@/bootstrap';
import { brandVars } from '@/core/client/color';
import { formatDateTime } from '@/core/i18n/dates';
import { RegionProvider } from '@/core/region/client';
import { resolveReceipt } from '@/modules/billing';
import { receiptView } from '@/pipeline/guest';
import { BillLines } from '@/surfaces/guest/bill';

/** Public receipt. Reached only with its own random link; shows nothing but this bill. */
export default async function ReceiptPage({ params }: { params: Promise<{ receiptToken: string }> }) {
  const found = await resolveReceipt((await params).receiptToken);
  if (!found) notFound();
  const r = JSON.parse(JSON.stringify(await receiptView(found.orgId, found.branchId, found.billId))) as Awaited<ReturnType<typeof receiptView>>;
  const [t, tc, locale] = await Promise.all([getTranslations('guest'), getTranslations('common'), getLocale()]);
  const when = r.bill.issuedAt ? formatDateTime(r.bill.issuedAt, locale, r.region.timeZone) : r.businessDate;
  return (
    <main style={brandVars(r.color) as CSSProperties} className="mx-auto max-w-md px-4 py-8">
      <div className="mb-5 flex items-center gap-3">
        {r.logo ? <img src={r.logo} alt="" className="size-12 rounded-xl object-cover" /> : null}
        <div>
          <h1 className="text-xl font-bold">{r.restaurant}</h1>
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
    </main>
  );
}
