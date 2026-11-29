'use client';

import { Pause, Play } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type PointerEvent, type ReactNode } from 'react';

import { calm, SPRING } from '@/components/motion';
import { TileWall } from './tile-wall';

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

/** The first screen: words on one side, the wall behind everything. The word for what the wall shows is the one that is lit. */
export function Hero({ qr, rtl, words, labels, children }: { qr: string[]; rtl: boolean; words: string[]; labels: { pause: string; play: string; hint: string }; children: ReactNode }) {
  const [act, setAct] = useState(0);
  const [paused, setPaused] = useState(false);
  return (
    <section className="mk-hero" data-act={act}>
      <div className="mk-wall">
        <TileWall qr={qr} rtl={rtl} paused={paused} onAct={setAct} />
      </div>
      <div className="mk-hero-veil" aria-hidden />
      <div className="mk-hero-grid">
        <div className="mk-hero-words">
          <h1 className={rtl ? 'mk-h1 mk-h1-ur' : 'mk-h1'}>
            {words.map((w, i) => (
              <span key={w} className="mk-line">
                <span data-lit={act === i || undefined} style={{ '--i': i } as CSSProperties}>
                  {w}
                </span>
              </span>
            ))}
          </h1>
          {children}
        </div>
        {/* The words only make sense while the wall is the QR code; the pause button stays. */}
        <p className="mk-wall-hint" data-qr={act === 0 || undefined}>
          <span aria-hidden={act !== 0 || undefined}>{labels.hint}</span>
          <button type="button" onClick={() => setPaused((p) => !p)} aria-label={paused ? labels.play : labels.pause} title={paused ? labels.play : labels.pause}>
            {paused ? <Play className="size-5" aria-hidden /> : <Pause className="size-5" aria-hidden />}
          </button>
        </p>
      </div>
      <svg className="mk-crumble" viewBox="0 0 1200 60" preserveAspectRatio="xMidYMax slice" aria-hidden>
        {Array.from({ length: 180 }, (_, i) => {
          const x = (i % 60) * 20;
          const row = Math.floor(i / 60);
          const there = row === 2 || (row === 1 && (i * 7) % 5 !== 0) || (row === 0 && (i * 11) % 7 < 3);
          return there ? <rect key={i} x={x} y={row * 20} width="20.5" height="20.5" /> : null;
        })}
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

/** A plain wall for the last section: it answers the pointer and a tap. */
export function QuietWall() {
  return <TileWall paused={false} />;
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
