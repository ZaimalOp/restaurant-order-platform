'use client';

import { BellRing, Check, Flame, Pause, Play, QrCode, Wallet } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

import { calm, SPRING } from '@/components/motion';
import { Glow } from '@/components/glow';

/** Shows things as they scroll into view, once. One observer for the whole page; without script everything is simply there. */
export function Reveals() {
  useEffect(() => {
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          e.target.setAttribute('data-in', '');
          io.unobserve(e.target);
        }
      },
      { rootMargin: '0px 0px -12% 0px', threshold: 0.12 },
    );
    document.querySelectorAll('[data-reveal]').forEach((el) => io.observe(el));
    return () => io.disconnect();
  }, []);
  return null;
}

export interface LiveCard {
  icon: 'scan' | 'order' | 'ready' | 'paid';
  title: string;
  meta: string;
}

const ICONS = { scan: QrCode, order: Flame, ready: BellRing, paid: Wallet } as const;
/** Which headline word each step lights: scan → Scan, kitchen → Order, ready and paid → Served. */
const WORD_OF_STEP = [0, 1, 2, 2];
const STEP_MS = 2600;

/**
 * The first screen (founder's brief, 2026-12-04: "grab the deal on first sight"): the headline on one side, and on
 * the other the product doing its job: the real guest screen in a floating phone, with one order's journey told by
 * four cards that light up in turn (scanned, in the kitchen, ready, paid). The headline word for each step lights
 * with it. Pausable; holds still, all cards shown, for reduced motion.
 */
export function Hero({
  shot,
  alt,
  cards,
  badge,
  labels,
  rtl,
  words,
  children,
}: {
  shot: string;
  alt: string;
  cards: LiveCard[];
  badge: string;
  labels: { pause: string; play: string };
  rtl: boolean;
  words: string[];
  children: ReactNode;
}) {
  const [step, setStep] = useState(0);
  const [paused, setPaused] = useState(false);
  const [still, setStill] = useState(false);
  useEffect(() => {
    const m = window.matchMedia('(prefers-reduced-motion: reduce)');
    const sync = () => setStill(m.matches);
    sync();
    m.addEventListener('change', sync);
    return () => m.removeEventListener('change', sync);
  }, []);
  useEffect(() => {
    if (paused || still) return;
    const id = setInterval(() => setStep((n) => (n + 1) % cards.length), STEP_MS);
    return () => clearInterval(id);
  }, [paused, still, cards.length]);
  const lit = WORD_OF_STEP[step] ?? 0;
  return (
    <section className="mk-hero" data-still={still || undefined}>
      <Glow />
      <div className="mk-hero-grid">
        <div className="mk-hero-words">
          <h1 className={rtl ? 'mk-h1 mk-h1-ur' : 'mk-h1'}>
            {words.map((w, i) => (
              <span key={w} className="mk-line">
                <span data-lit={lit === i || undefined} style={{ '--i': i } as CSSProperties}>
                  {w}
                </span>
              </span>
            ))}
          </h1>
          {children}
        </div>
        <div className="mk-live" aria-label={badge}>
          <div className="mk-live-halo" aria-hidden />
          <figure className="mk-live-phone">
            <span className="mk-live-notch" aria-hidden />
            <img src={shot} alt={alt} width={390} height={844} fetchPriority="high" />
            <span className="mk-live-scan" aria-hidden key={`scan-${step === 0 ? 'on' : 'off'}`} data-on={step === 0 || undefined} />
          </figure>
          <ol className="mk-live-cards">
            {cards.map((c, i) => {
              const Icon = ICONS[c.icon];
              return (
                <li key={c.icon} className="mk-live-card" data-kind={c.icon} data-on={i === step || still || undefined} data-done={(!still && i < step) || undefined} style={{ '--i': i } as CSSProperties}>
                  <span className="mk-live-ico" aria-hidden>
                    <Icon />
                  </span>
                  <span className="mk-live-txt">
                    <strong>{c.title}</strong>
                    <span>{c.meta}</span>
                  </span>
                  <Check className="mk-live-tick" aria-hidden />
                </li>
              );
            })}
          </ol>
          <div className="mk-live-foot">
            <span className="mk-live-badge">
              <span className="mk-live-dot" aria-hidden />
              {badge}
            </span>
            {still ? null : (
              <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? labels.play : labels.pause} title={paused ? labels.play : labels.pause}>
                {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
              </button>
            )}
          </div>
        </div>
      </div>
      <svg className="mk-hero-edge" viewBox="0 0 1440 80" preserveAspectRatio="none" aria-hidden>
        <path d="M0 80V36C240 6 480 0 720 18s480 46 720 22v40Z" />
      </svg>
    </section>
  );
}

/** A call to action that leans towards the pointer. */
export function Magnetic({ children, className }: { children: ReactNode; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const pull = (e: PointerEvent) => {
    const el = ref.current;
    if (!el || e.pointerType !== 'mouse' || calm()) return;
    const b = el.getBoundingClientRect();
    el.style.transition = 'transform 120ms ease-out';
    el.style.transform = `translate(${(e.clientX - b.left - b.width / 2) * 0.22}px, ${(e.clientY - b.top - b.height / 2) * 0.32}px)`;
  };
  return (
    <span
      ref={ref}
      className={className}
      style={{ display: 'inline-block' }}
      onPointerMove={pull}
      onPointerLeave={() => {
        if (!ref.current) return;
        ref.current.style.transition = `transform 620ms ${SPRING}`;
        ref.current.style.transform = '';
      }}
    >
      {children}
    </span>
  );
}

/** Tilts its content towards the pointer, with a light that follows it. */
export function Tilt({ children, className, max = 7 }: { children: ReactNode; className?: string; max?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  return (
    <div
      ref={ref}
      className={`mk-tilt ${className ?? ''}`}
      onPointerMove={(e) => {
        const el = ref.current;
        if (!el || e.pointerType !== 'mouse' || calm()) return;
        const b = el.getBoundingClientRect();
        const x = (e.clientX - b.left) / b.width;
        const y = (e.clientY - b.top) / b.height;
        const inner = el.firstElementChild as HTMLElement;
        inner.style.transition = 'transform 140ms ease-out';
        inner.style.transform = `rotateX(${(0.5 - y) * max}deg) rotateY(${(x - 0.5) * max}deg)`;
        const light = el.lastElementChild as HTMLElement;
        light.style.opacity = '1';
        light.style.transform = `translate(${x * 100 - 50}%, ${y * 100 - 50}%)`;
      }}
      onPointerLeave={() => {
        const inner = ref.current?.firstElementChild as HTMLElement | null;
        const light = ref.current?.lastElementChild as HTMLElement | null;
        if (!inner || !light) return;
        inner.style.transition = `transform 700ms ${SPRING}`;
        inner.style.transform = '';
        light.style.opacity = '0';
      }}
    >
      <div className="mk-tilt-in">{children}</div>
      <span className="mk-tilt-light" aria-hidden />
    </div>
  );
}

/** The closing section's backdrop: the same glow as the hero. */
export function QuietWall() {
  return <Glow />;
}

export interface FaqItem {
  q: string;
  a: string;
}
export function Faq({ items }: { items: FaqItem[] }) {
  const [open, setOpen] = useState<number | null>(0);
  return (
    <div className="mk-faq">
      {items.map((it, i) => (
        <div key={it.q} className="mk-faq-item" data-open={open === i || undefined} data-reveal style={{ '--i': i % 4 } as CSSProperties}>
          <h3>
            <button type="button" aria-expanded={open === i} aria-controls={`faq-${i}`} onClick={() => setOpen(open === i ? null : i)}>
              <span>{it.q}</span>
              <span className="mk-plus" aria-hidden />
            </button>
          </h3>
          <div id={`faq-${i}`} className="fold" data-open={open === i}>
            <div>
              <p>{it.a}</p>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

/** A ribbon of dishes that hurries along when the page is scrolled. */
export function Ribbon({ names, className }: { names: { text: string; lang: 'en' | 'ur' }[]; className?: string }) {
  const track = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = track.current;
    if (!el || calm()) return;
    const anim = el.getAnimations()[0];
    if (!anim) return;
    let y = window.scrollY;
    let back = 0;
    const onScroll = () => {
      const v = Math.abs(window.scrollY - y);
      y = window.scrollY;
      anim.updatePlaybackRate(1 + Math.min(5, v / 14));
      clearTimeout(back);
      back = window.setTimeout(() => anim.updatePlaybackRate(1), 140);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, []);
  const run = (hidden: boolean) => (
    <ul aria-hidden={hidden || undefined}>
      {names.map((n) => (
        <li key={n.text + n.lang} lang={n.lang} className={n.lang === 'ur' ? 'font-nastaliq' : undefined}>
          {n.text}
          <svg viewBox="0 0 20 20" aria-hidden>
            <path d="M10 0l2.600 5.400L18 4l-1.400 5.400L20 10l-3.400 2.600L18 18l-5.400-1.400L10 20l-2.600-3.400L2 18l1.400-5.400L0 10l3.400-2.600L2 2l5.400 1.400z" />
          </svg>
        </li>
      ))}
    </ul>
  );
  return (
    <div dir="ltr" className={`mk-ribbon ${className ?? ''}`}>
      <div ref={track} className="mk-ribbon-track">
        {run(false)}
        {run(true)}
      </div>
    </div>
  );
}

/** How far down the page we are, laid as a row of tiles. */
export function Progress() {
  return <div className="mk-progress" aria-hidden />;
}

/** The bar at the top gathers into a floating pill once the hero is behind us. */
export function TopBar({ children }: { children: ReactNode }) {
  const [away, setAway] = useState(false);
  const mark = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setAway(!e.isIntersecting));
    if (mark.current) io.observe(mark.current);
    return () => io.disconnect();
  }, []);
  return (
    <>
      <span ref={mark} className="pointer-events-none absolute top-0 h-24 w-px" aria-hidden />
      <header className="mk-top" data-away={away || undefined}>
        {children}
      </header>
    </>
  );
}
