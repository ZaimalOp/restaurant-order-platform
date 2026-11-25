import { ChefHat, ConciergeBell, MessageCircle, QrCode, ReceiptText, UtensilsCrossed, type LucideIcon } from 'lucide-react';
import { createTranslator } from 'next-intl';
import Link from 'next/link';
import type { ReactNode } from 'react';

import { dirOf, type Locale } from '@/core/i18n';
import { loadMessages } from '@/core/i18n/messages';
import { formatPaisa } from '@/core/money';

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
    <a href={href ?? '/demo'} className={`press inline-flex min-h-14 items-center gap-2.5 rounded-full bg-saffron px-7 text-lg font-bold text-[#2b1b00] hover:brightness-105 ${className}`}>
      {href ? <MessageCircle className="size-6" aria-hidden /> : <QrCode className="size-6" aria-hidden />}
      {href ? t('hero.cta') : t('hero.ctaNoContact')}
    </a>
  );
}

function Shot({ name, locale, alt, className, width, height, eager }: { name: string; locale: Locale; alt: string; className?: string; width: number; height: number; eager?: boolean }) {
  return <img src={`/images/shots/${name}-${locale}.webp`} alt={alt} width={width} height={height} loading={eager ? 'eager' : 'lazy'} decoding="async" className={className} />;
}

/** The whole page: hero on glazed tile, then the order's own journey. */
export async function Landing({ locale }: { locale: Locale }) {
  const t = await marketingText(locale);
  const other = locale === 'ur' ? 'en' : 'ur';
  const steps: { n: string; icon: LucideIcon }[] = [
    { n: '1', icon: QrCode },
    { n: '2', icon: UtensilsCrossed },
    { n: '3', icon: ChefHat },
    { n: '4', icon: ConciergeBell },
    { n: '5', icon: ReceiptText },
  ];
  const points = (role: string) => t.raw(`roles.${role}.points`) as string[];
  return (
    <div dir={dirOf(locale)} className="bg-paper text-ink">
      <main>
      <section className="tile relative overflow-hidden text-white">
        <header className="relative mx-auto flex max-w-6xl items-center justify-between px-5 py-5">
          <p className="font-display text-xl font-bold">{product()}</p>
          <nav className="flex items-center gap-5 text-base font-semibold">
            <Link href="/app/login" prefetch={false} className="hidden hover:underline sm:block">
              {t('footer.staff')}
            </Link>
            <a href={other === 'ur' ? '/ur' : '/'} hrefLang={other} lang={other} className="rounded-full border border-white/50 px-4 py-2 hover:bg-white/10">
              {other === 'ur' ? 'اردو' : 'English'}
            </a>
          </nav>
        </header>
        <div className="relative mx-auto grid max-w-6xl items-end gap-x-10 gap-y-12 px-5 pt-8 pb-0 lg:grid-cols-[1.02fr_1fr] lg:pt-12">
          <div className="pb-4 lg:pb-20">
            <h1 className={locale === 'ur' ? 'font-nastaliq text-[clamp(2.4rem,7vw,4.6rem)] leading-[2]' : 'font-display text-[clamp(3.6rem,11vw,7.5rem)] leading-[0.92] font-extrabold tracking-[-0.035em]'}>
              <span className="word block">{t('hero.line1')}</span>
              <span className="word block">{t('hero.line2')}</span>
              <span className="word block">{t('hero.line3')}</span>
            </h1>
            <p lang={other} dir={dirOf(other)} className={`mt-6 w-fit text-[#f2d493] ${locale === 'ur' ? 'font-display text-2xl font-bold' : 'font-nastaliq text-[clamp(1.5rem,4.5vw,2.1rem)] leading-[2.1]'}`}>
              {t('hero.urdu')}
            </p>
            <p className="mt-4 max-w-[34rem] text-lg leading-relaxed text-white/90">{t('hero.text')}</p>
            <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-4">
              <Cta t={t} />
              <a href="#how" className="press inline-flex min-h-12 items-center text-lg font-semibold underline underline-offset-4">
                {t('hero.second')}
              </a>
            </div>
          </div>
          <div dir="ltr" className="relative mx-auto h-[26rem] w-full max-w-[34rem] self-end sm:h-[32rem] lg:h-[38rem]">
            <div className="rise absolute end-0 top-14 w-[86%] overflow-hidden rounded-2xl border border-white/15 shadow-2xl sm:top-10">
              <Shot name="kitchen" locale={locale} alt={t('hero.altKitchen')} width={1280} height={860} eager />
            </div>
            <div className="rise rise-2 absolute start-0 bottom-[-4rem] w-[44%] overflow-hidden rounded-[1.9rem] border-[7px] border-[#0d1c1d] bg-[#0d1c1d] shadow-2xl sm:w-[42%]">
              <Shot name="guest" locale={locale} alt={t('hero.altPhone')} width={390} height={844} className="w-full rounded-[1.4rem]" eager />
            </div>
          </div>
        </div>
      </section>

      <section id="how" className="mx-auto max-w-6xl scroll-mt-6 px-5 pt-20 pb-16">
        <Heading locale={locale}>{t('how.title')}</Heading>
        <ol className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-5">
          {steps.map((s) => (
            <li key={s.n} className="chit-shadow">
              <div className="chit h-full rounded-t-xl bg-card px-5 pt-5">
                <p className="flex items-center justify-between">
                  <span className="font-display text-4xl font-extrabold text-brand tnum">{s.n}</span>
                  <s.icon className="size-7 text-line-strong" aria-hidden />
                </p>
                <h3 className="mt-3 text-lg leading-snug font-bold">{t(`how.steps.${s.n}.title`)}</h3>
                <p className="mt-1.5 text-muted">{t(`how.steps.${s.n}.text`)}</p>
              </div>
            </li>
          ))}
        </ol>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <Heading locale={locale}>{t('roles.title')}</Heading>
        <div className="mt-10 grid gap-5 lg:grid-cols-6">
          <Role className="kds lg:col-span-6" title={t('roles.kitchen.title')} text={t('roles.kitchen.text')} points={points('kitchen')} wide>
            <Shot name="kitchen" locale={locale} alt={t('hero.altKitchen')} width={1280} height={860} className="rounded-xl" />
          </Role>
          <Role className="lg:col-span-3" title={t('roles.guest.title')} text={t('roles.guest.text')} points={points('guest')} phone>
            <Shot name="guest" locale={locale} alt={t('hero.altPhone')} width={390} height={844} className="rounded-2xl" />
          </Role>
          <Role className="lg:col-span-3" title={t('roles.waiter.title')} text={t('roles.waiter.text')} points={points('waiter')} phone>
            <Shot name="waiter" locale={locale} alt={t('roles.waiter.title')} width={390} height={844} className="rounded-2xl" />
          </Role>
          <Role className="lg:col-span-6" title={t('roles.cashier.title')} text={t('roles.cashier.text')} points={points('cashier')} wide flip>
            <Shot name="cashier" locale={locale} alt={t('roles.cashier.title')} width={1280} height={860} className="rounded-xl" />
          </Role>
          <Role className="lg:col-span-6" title={t('roles.owner.title')} text={t('roles.owner.text')} points={points('owner')} wide>
            <Shot name="reports" locale={locale} alt={t('roles.owner.title')} width={1280} height={860} className="rounded-xl" />
          </Role>
        </div>
      </section>

      <section className="mx-auto grid max-w-6xl items-center gap-10 px-5 py-16 lg:grid-cols-2">
        <div>
          <Heading locale={locale}>{t('ai.title')}</Heading>
          <p className="mt-5 max-w-[36rem] text-lg text-muted">{t('ai.text')}</p>
          <p className="mt-4 max-w-[36rem] font-semibold">{t('ai.note')}</p>
        </div>
        <figure className="rounded-3xl border border-line bg-card p-5">
          <p dir="ltr" className="ms-auto w-fit max-w-[80%] rounded-2xl rounded-ee-sm bg-brand px-4 py-2.5 text-lg text-white">
            {t('ai.ask')}
          </p>
          <div className="mt-3 max-w-[88%] rounded-2xl rounded-es-sm bg-sunk px-4 py-3">
            <p>{t('ai.answer')}</p>
            <ul className="mt-2 space-y-1.5 font-semibold">
              <li className="flex justify-between gap-6">
                <span>{t('ai.items.1')}</span>
                <span className="tnum">{formatPaisa(89_000, locale)}</span>
              </li>
              <li className="flex justify-between gap-6">
                <span>{t('ai.items.2')}</span>
                <span className="tnum">{formatPaisa(85_000, locale)}</span>
              </li>
            </ul>
          </div>
        </figure>
      </section>

      <section className="mx-auto max-w-6xl px-5 py-16">
        <div className="grid gap-x-12 gap-y-4 rounded-3xl bg-brand-soft px-6 py-10 sm:px-10 lg:grid-cols-[1fr_1.4fr] lg:items-center">
          <Heading locale={locale}>{t('branches.title')}</Heading>
          <p className="text-lg">{t('branches.text')}</p>
        </div>
      </section>

      <section className="mx-auto max-w-3xl px-5 py-16">
        <Heading locale={locale}>{t('faq.title')}</Heading>
        <div className="mt-8 divide-y divide-line border-y border-line">
          {['1', '2', '3', '4', '5', '6', '7', '8'].map((n) => (
            <details key={n} className="group py-1">
              <summary className="flex min-h-14 list-none items-center justify-between gap-4 text-lg font-semibold [&::-webkit-details-marker]:hidden">
                {t(`faq.items.${n}.q`)}
                <span aria-hidden className="text-2xl text-brand transition-transform group-open:rotate-45">
                  {'+'}
                </span>
              </summary>
              <p className="max-w-[60ch] pb-5 text-lg text-muted">{t(`faq.items.${n}.a`)}</p>
            </details>
          ))}
        </div>
      </section>

      <section className="tile text-white">
        <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-8 px-5 py-16">
          <div className="max-w-[34rem]">
            <Heading locale={locale}>{t('end.title')}</Heading>
            <p className="mt-3 text-lg text-white/90">{t('end.text')}</p>
          </div>
          <Cta t={t} />
        </div>
      </section>
      </main>
      <Footer t={t} locale={locale} />
    </div>
  );
}

function Heading({ locale, children }: { locale: Locale; children: ReactNode }) {
  return <h2 className={locale === 'ur' ? 'font-nastaliq text-[clamp(1.7rem,4vw,2.4rem)] leading-[2.1]' : 'font-display text-[clamp(2rem,4.5vw,3rem)] leading-[1.05] font-bold tracking-[-0.025em] text-balance'}>{children}</h2>;
}

function Role({ title, text, points, children, className = '', wide, flip, phone }: { title: string; text: string; points: string[]; children: ReactNode; className?: string; wide?: boolean; flip?: boolean; phone?: boolean }) {
  return (
    <article className={`overflow-hidden rounded-3xl border border-line bg-card text-ink ${className}`}>
      <div className={wide ? `grid items-center gap-8 p-6 sm:p-9 ${flip ? 'lg:grid-cols-[1.7fr_1fr] lg:[&>*:first-child]:order-2' : 'lg:grid-cols-[1fr_1.7fr]'}` : 'grid h-full gap-6 p-6 pb-0 sm:grid-cols-[1.15fr_1fr] sm:p-8 sm:pb-0'}>
        <div className={phone ? 'sm:pb-8' : ''}>
          <h3 className="text-2xl font-bold">{title}</h3>
          <p className="mt-2 text-lg text-muted">{text}</p>
          <ul className="mt-4 space-y-2.5">
            {points.map((p) => (
              <li key={p} className="flex gap-3">
                <span aria-hidden className="mt-2.5 size-2 shrink-0 rotate-45 bg-saffron" />
                <span>{p}</span>
              </li>
            ))}
          </ul>
        </div>
        <div dir="ltr" className={phone ? 'mx-auto -mb-28 w-52 self-end overflow-hidden rounded-t-[1.9rem] border-[7px] border-b-0 border-[#0d1c1d] bg-[#0d1c1d] sm:w-full' : 'overflow-hidden rounded-xl border border-line'}>{children}</div>
      </div>
    </article>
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
        <Link className="hover:underline" href="/app/login" prefetch={false}>
          {t('footer.staff')}
        </Link>
      </nav>
    </footer>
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
        <a href={locale === 'ur' ? `/${doc}` : `/ur/${doc}`} lang={locale === 'ur' ? 'en' : 'ur'} className="rounded-full border border-line-strong px-4 py-2 font-semibold">
          {locale === 'ur' ? 'English' : 'اردو'}
        </a>
      </header>
      <main className="mx-auto max-w-3xl px-5 py-10">
        <Heading locale={locale}>{t(`legal.${doc}.title`)}</Heading>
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
