'use client';

import { useTranslations } from 'next-intl';
import type { CSSProperties, ReactNode } from 'react';

import { schemeVars } from '@/core/client/color';
import { faceVars, type Design } from '@/modules/config/client';

export interface CardLook {
  restaurant: string;
  logo: string | null;
  color: string;
  accent: string;
  design: Pick<Design, 'font' | 'header' | 'tableCard'>;
}

/** One printed card for a table (D-92). The code itself is always black on white, so every phone can read it. */
export function TableCard({ look, label, urdu, children }: { look: CardLook; label: string; urdu: boolean; children: ReactNode }) {
  const t = useTranslations('admin.sheet');
  const { design, headline } = look.design.tableCard;
  const vars = { ...schemeVars({ color: look.color, accent: look.accent, surface: 'light' }).style, ...faceVars(look.design.font) };
  return (
    <article className="qr-tent" data-design={design} style={vars as CSSProperties}>
      <header>
        {look.logo ? <img src={look.logo} alt="" data-shape={look.design.header.logo} /> : null}
        <p className="qr-name font-display">{look.restaurant}</p>
        {headline.en ? <p className="qr-headline">{headline.en}</p> : null}
        {urdu && headline.ur ? (
          <p className="qr-headline" lang="ur" dir="rtl">
            {headline.ur}
          </p>
        ) : null}
      </header>
      {children}
      <p className="qr-table">
        {t('tableEn')} {label} {urdu ? <span lang="ur">{t('tableUr')}</span> : null}
      </p>
      <div>
        <p className="qr-line">{t('scanEn')}</p>
        {urdu ? (
          <p className="qr-line" lang="ur" dir="rtl">
            {t('scanUr')}
          </p>
        ) : null}
      </div>
      <p className="qr-help">
        {t('helpEn')}
        {urdu ? (
          <span lang="ur" dir="rtl">
            {t('helpUr')}
          </span>
        ) : null}
      </p>
    </article>
  );
}
