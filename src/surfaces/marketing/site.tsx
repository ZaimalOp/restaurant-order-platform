import { MessageCircle, QrCode, UtensilsCrossed } from 'lucide-react';
import { createTranslator } from 'next-intl';
import Link from 'next/link';
import QRCode from 'qrcode';
import type { CSSProperties } from 'react';

import { dirOf, type Locale } from '@/core/i18n';
import { loadMessages } from '@/core/i18n/messages';
import { formatPaisa } from '@/core/money';
import { ChatDemo, DishPic, Journey, Screens, type Role, type Talk } from './scenes';
import { Faq, Hero, Magnetic, Progress, QuietWall, Reveals, Ribbon, TopBar } from './stage';

/** Marketing pages are static: their language comes from the path, never from a cookie. */
export async function marketingText(locale: Locale) {
  const messages = await loadMessages(locale);
  return createTranslator({ locale, messages, namespace: 'marketing' as never }) as unknown as T;
}
export interface T {
  (key: string, values?: Record<string, string | number>): string;
  raw(key: string): unknown;
}
export const product = (): string => process.env.NEXT_PUBLIC_PRODUCT_NAME ?? '';

const base = (locale: Locale) => (locale === 'ur' ? '/ur' : '');

function contactHref(t: T): string | null {
  const number = (process.env.NEXT_PUBLIC_CONTACT_WHATSAPP ?? '').replace(/\D/g, '');
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(t('hero.whatsapp'))}` : null;
}

function Cta({ t, className = '' }: { t: T; className?: string }) {
  const href = contactHref(t);
  return (
    <a href={href ?? '/demo'} className={`mk-cta ${className}`}>
      {href ? <MessageCircle aria-hidden /> : <QrCode aria-hidden />}
      {href ? t('hero.cta') : t('hero.ctaNoContact')}
    </a>
  );
}

/** Any restaurant starts on its own (D-70). */
function TrialCta({ t, className = '' }: { t: T; className?: string }) {
  return (
    <Link href="/app/signup" prefetch={false} className={`mk-cta ${className}`}>
      <QrCode aria-hidden />
      {t('hero.trial')}
    </Link>
  );
}

/** The site's own address as a QR code, so the wall in the hero really scans. */
function siteQr(): string[] {
  const m = QRCode.create(process.env.NEXT_PUBLIC_APP_URL || 'http://localhost:3000', {
    errorCorrectionLevel: 'M',
    version: 4,
  }).modules;
  return Array.from({ length: m.size }, (_, y) =>
    Array.from({ length: m.size }, (_, x) => (m.get(y, x) ? '1' : '0')).join(''),
  );
}

/** Words that rise out of a line, one after another. */
function Heading({ locale, children }: { locale: Locale; children: string }) {
  return (
    <h2 className={locale === 'ur' ? 'mk-h2 mk-h2-ur' : 'mk-h2'} data-reveal="words">
      {children.split(' ').map((w, i) => (
        <span key={i} className="mk-w" style={{ '--i': i } as CSSProperties}>
          <span>{w}</span>{' '}
        </span>
      ))}
    </h2>
  );
}

/** The whole page: the wall, then the order's own journey. */
export async function Landing({ locale }: { locale: Locale }) {
  const t = await marketingText(locale);
  const other = locale === 'ur' ? 'en' : 'ur';
  const rtl = locale === 'ur';
  const qr = siteQr();
  const list = (key: string) => t.raw(key) as string[];
  const money = (rupees: number) => formatPaisa(rupees * 100, locale);
  const steps = ['1', '2', '3', '4', '5'].map((n) => ({
    title: t(`how.steps.${n}.title`),
    text: t(`how.steps.${n}.text`),
  }));
  const scene = {
    ...(t.raw('scene') as Record<string, string>),
    price1: money(890),
    price2: money(240),
    price22: money(480),
    price3: money(850),
    gstAmount: money(69),
    totalAmount: money(1439),
  };
  const roles: Role[] = (['guest', 'kitchen', 'waiter', 'cashier', 'owner'] as const).map((key) => {
    const shot = key === 'owner' ? 'reports' : key;
    return {
      key,
      title: t(`roles.${key}.title`),
      text: t(`roles.${key}.text`),
      points: list(`roles.${key}.points`),
      shot: `/images/shots/${shot}-${locale}.webp`,
      alt: key === 'guest' ? t('hero.altPhone') : key === 'kitchen' ? t('hero.altKitchen') : t(`roles.${key}.title`),
      phone: key === 'guest' || key === 'waiter',
    };
  });
  const talks: Talk[] = [
    {
      lang: 'en',
      ask: t('ai.ask'),
      answer: t('ai.answer'),
      items: [
        { name: t('ai.items.1'), price: money(890), pic: 'zinger' },
        { name: t('ai.items.2'), price: money(850), pic: 'biryani' },
      ],
    },
    {
      lang: 'ur',
      ask: t('ai.ask2'),
      answer: t('ai.answer2'),
      items: [
        { name: t('ai.items.3'), price: formatPaisa(36_000, 'ur'), pic: 'kheer' },
        { name: t('ai.items.4'), price: formatPaisa(39_000, 'ur'), pic: 'gulab-jamun' },
      ],
    },
    {
      lang: 'en',
      ask: t('ai.ask3'),
      answer: t('ai.answer3'),
      items: [{ name: t('ai.items.5'), price: formatPaisa(24_000, 'en'), pic: 'karak' }],
    },
  ];
  const branches = [
    { name: t('branches.names.1'), price: money(280) },
    { name: t('branches.names.2'), price: money(320) },
    { name: t('branches.names.3'), price: money(280) },
  ];
  return (
    <div dir={dirOf(locale)} className="mk">
      <Progress />
      <TopBar>
        <a href={base(locale) || '/'} className="mk-brand">
          <Star />
          {product()}
        </a>
        <nav>
          <a href="#how" className="mk-top-link">
            {t('hero.second')}
          </a>
          <a href="#screens" className="mk-top-link">
            {t('nav.screens')}
          </a>
          <a href="#questions" className="mk-top-link">
            {t('nav.questions')}
          </a>
          <Link href="/app/login" prefetch={false} className="mk-top-link mk-top-keep">
            {t('footer.staff')}
          </Link>
          <Link href="/app/signup" prefetch={false} className="mk-top-link mk-top-keep">
            {t('nav.trial')}
          </Link>
          <a href={other === 'ur' ? '/ur' : '/'} hrefLang={other} lang={other} className="mk-lang">
            {other === 'ur' ? 'اردو' : 'English'}
          </a>
        </nav>
      </TopBar>
      <main>
        <Hero
          rtl={rtl}
          words={[t('hero.line1'), t('hero.line2'), t('hero.line3')]}
          shot={`/images/shots/guest-${locale}.webp`}
          alt={t('hero.altPhone')}
          badge={t('hero.live.badge')}
          cards={(['scan', 'order', 'ready', 'paid'] as const).map((icon) => ({
            icon,
            title: t(`hero.live.${icon}.title`, { total: money(1439) }),
            meta: t(`hero.live.${icon}.meta`, { total: money(1439) }),
          }))}
          labels={{ pause: t('hero.pause'), play: t('hero.play') }}
        >
          <p className="mk-lead">{t('hero.text')}</p>
          <div className="mk-ctas">
            <Magnetic>
              <TrialCta t={t} />
            </Magnetic>
            <Cta t={t} className="mk-cta-quiet" />
            <a href="#how" className="mk-more">
              {t('hero.second')}
              <span aria-hidden />
            </a>
          </div>
        </Hero>

        <Ribbon
          names={[
            ...list('ribbon.en').map((text) => ({ text, lang: 'en' as const })),
            ...list('ribbon.ur').map((text) => ({ text, lang: 'ur' as const })),
          ].sort((x, y) => x.text.length - y.text.length)}
        />

        <Journey
          title={<Heading locale={locale}>{t('how.title')}</Heading>}
          steps={steps}
          s={scene}
          qr={qr}
          rtl={rtl}
        />

        <section id="screens" className="mk-sec mk-night">
          <div className="mk-in">
            <Heading locale={locale}>{t('roles.title')}</Heading>
            <Screens roles={roles} label={t('roles.title')} />
          </div>
        </section>

        <section className="mk-sec mk-ai">
          <div className="mk-in mk-two">
            <div>
              <Heading locale={locale}>{t('ai.title')}</Heading>
              <p className="mk-p" data-reveal>
                {t('ai.text')}
              </p>
              <p className="mk-p mk-strong" data-reveal>
                {t('ai.note')}
              </p>
            </div>
            <ChatDemo talks={talks} label={t('ai.title')} />
          </div>
        </section>

        <section className="mk-sec">
          <div className="mk-in mk-branches">
            <div className="mk-branches-text">
              <Heading locale={locale}>{t('branches.title')}</Heading>
              <p className="mk-p" data-reveal>
                {t('branches.text')}
              </p>
            </div>
            <div className="mk-tree" data-reveal="tree" aria-hidden>
              <p className="mk-root">
                <UtensilsCrossed />
                {t('branches.menu')}
              </p>
              <svg viewBox="0 0 600 120" preserveAspectRatio="none">
                {['M300 0C300 70 100 50 100 120', 'M300 0V120', 'M300 0C300 70 500 50 500 120'].map((d, i) => (
                  <g key={d}>
                    <path d={d} className="mk-wire" />
                    <path d={d} pathLength={1} className="mk-pulse" style={{ '--i': i } as CSSProperties} />
                  </g>
                ))}
              </svg>
              <div className="mk-leaves">
                {branches.map((x, i) => (
                  <p key={x.name} style={{ '--i': i } as CSSProperties}>
                    <b>{x.name}</b>
                    <span>
                      <DishPic name="karak" />
                      {t('branches.dish')}
                    </span>
                    <em>{x.price}</em>
                  </p>
                ))}
              </div>
            </div>
          </div>
        </section>

        <section id="questions" className="mk-sec">
          <div className="mk-in mk-narrow">
            <Heading locale={locale}>{t('faq.title')}</Heading>
            <Faq
              items={['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => ({
                q: t(`faq.items.${n}.q`),
                a: t(`faq.items.${n}.a`),
              }))}
            />
          </div>
        </section>

        <section className="mk-end">
          <div className="mk-wall">
            <QuietWall />
          </div>
          <div className="mk-end-in">
            <Heading locale={locale}>{t('end.title')}</Heading>
            <p data-reveal>{t('end.text')}</p>
            <Magnetic>
              <Cta t={t} />
            </Magnetic>
          </div>
        </section>
      </main>
      <Footer t={t} locale={locale} />
      <Reveals />
    </div>
  );
}

export function Star() {
  return (
    <svg viewBox="0 0 48 48" className="mk-star" aria-hidden>
      <path d="M24 3l6 8.600 10.400-1.600-1.600 10.400L47 24l-8.200 3.600 1.600 10.400-10.400-1.600L24 45l-6-8.600-10.400 1.600 1.600-10.400L1 24l8.200-3.600L7.600 10 18 11.600z" />
      <circle cx="24" cy="24" r="7" />
    </svg>
  );
}

function Footer({ t, locale }: { t: T; locale: Locale }) {
  return (
    <footer className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-x-8 gap-y-4 px-5 py-10 text-muted">
      <p>
        <span className="font-display font-bold text-ink">{product()}</span> {t('footer.city')}
      </p>
      <nav className="flex flex-wrap gap-x-6 gap-y-2 font-semibold">
        <a className="hover:underline" href={`${base(locale)}/privacy`}>
          {t('footer.privacy')}
        </a>
        <a className="hover:underline" href={`${base(locale)}/terms`}>
          {t('footer.terms')}
        </a>
        <a className="hover:underline" href={`${base(locale)}/credits`}>
          {t('footer.credits')}
        </a>
        <Link className="hover:underline" href="/app/login" prefetch={false}>
          {t('footer.staff')}
        </Link>
      </nav>
    </footer>
  );
}

/** Who took the demo café's food photos, and under which licence (D-56). */
export interface PhotoCredit {
  title: string;
  creator: string;
  license: string;
  licenseUrl: string;
  source: string;
}
export async function CreditsPage({ locale, credits }: { locale: Locale; credits: Record<string, PhotoCredit> }) {
  const t = await marketingText(locale);
  const rows = Object.entries(credits);
  return (
    <div dir={dirOf(locale)} className="min-h-dvh bg-paper text-ink">
      <header className="mx-auto flex max-w-4xl items-center justify-between px-5 py-5">
        <a href={base(locale) || '/'} className="font-display text-xl font-bold">
          {product()}
        </a>
        <a
          href={locale === 'ur' ? '/credits' : '/ur/credits'}
          lang={locale === 'ur' ? 'en' : 'ur'}
          className="rounded-full border border-line-strong px-4 py-2 font-semibold"
        >
          {locale === 'ur' ? 'English' : 'اردو'}
        </a>
      </header>
      <main className="mx-auto max-w-4xl px-5 py-10">
        <h1 className={locale === 'ur' ? 'mk-h2 mk-h2-ur' : 'mk-h2'}>{t('credits.title')}</h1>
        <p className="mt-4 max-w-[60ch] text-lg text-muted">{t('credits.text')}</p>
        <div className="mt-8 overflow-x-auto rounded-2xl border border-line bg-card">
          <table className="w-full min-w-[36rem] text-start text-sm">
            <thead>
              <tr className="border-b border-line text-muted">
                <th scope="col" className="px-4 py-2 text-start">
                  {t('credits.dish')}
                </th>
                <th scope="col" className="px-4 py-2 text-start">
                  {t('credits.photo')}
                </th>
                <th scope="col" className="px-4 py-2 text-start">
                  {t('credits.by')}
                </th>
                <th scope="col" className="px-4 py-2 text-start">
                  {t('credits.licence')}
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {rows.map(([key, c]) => (
                <tr key={key}>
                  <td className="px-4 py-2 font-semibold whitespace-nowrap">{key}</td>
                  <td className="px-4 py-2" dir="ltr">
                    <a className="underline" href={c.source} rel="noopener noreferrer">
                      {c.title}
                    </a>
                  </td>
                  <td className="px-4 py-2" dir="ltr">
                    {c.creator}
                  </td>
                  <td className="px-4 py-2 whitespace-nowrap" dir="ltr">
                    <a className="underline" href={c.licenseUrl} rel="noopener noreferrer">
                      {c.license}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
      <Footer t={t} locale={locale} />
    </div>
  );
}

/** Privacy and terms templates, clearly marked for legal review (§20.4). */
export async function LegalPage({ locale, doc }: { locale: Locale; doc: 'privacy' | 'terms' }) {
  const t = await marketingText(locale);
  const sections = Object.values(t.raw(`legal.${doc}.sections`) as Record<string, { h: string; p: string }>);
  return (
    <div dir={dirOf(locale)} className="min-h-dvh bg-paper text-ink">
      <header className="mx-auto flex max-w-3xl items-center justify-between px-5 py-5">
        <a href={base(locale) || '/'} className="font-display text-xl font-bold">
          {product()}
        </a>
        <a
          href={locale === 'ur' ? `/${doc}` : `/ur/${doc}`}
          lang={locale === 'ur' ? 'en' : 'ur'}
          className="rounded-full border border-line-strong px-4 py-2 font-semibold"
        >
          {locale === 'ur' ? 'English' : 'اردو'}
        </a>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        <h1 className={locale === 'ur' ? 'mk-h2 mk-h2-ur' : 'mk-h2'}>{t(`legal.${doc}.title`)}</h1>
        <p className="mt-5 rounded-xl bg-s-prep-soft px-4 py-3 font-semibold text-s-prep">{t('legal.review')}</p>
        <p className="mt-3 text-sm text-muted">{t('legal.updated', { date: '2026-11-25' })}</p>
        <div className="mt-8 space-y-7">
          {sections.map((s) => (
            <section key={s.h}>
              <h2 className="text-xl font-bold">{s.h}</h2>
              <p className="mt-1.5 max-w-[65ch] text-lg text-muted">{s.p}</p>
            </section>
          ))}
        </div>
      </main>
      <Footer t={t} locale={locale} />
    </div>
  );
}
