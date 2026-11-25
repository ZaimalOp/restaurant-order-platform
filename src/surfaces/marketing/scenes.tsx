'use client';

import { BellRing, Check, ChefHat, Flame, QrCode, ReceiptText, UtensilsCrossed } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';

import { calm } from '@/components/motion';

export interface StepText {
  title: string;
  text: string;
}
export type SceneText = Record<string, string>;

const at = (i: number) => ({ '--i': i }) as CSSProperties;
export const DishPic = ({ name, className }: { name: string; className?: string }) => <img src={`/images/dishes/${name}.webp`} alt="" width={240} height={240} loading="lazy" decoding="async" className={className} />;

export function QrMini({ qr, className }: { qr: string[]; className?: string }) {
  let d = '';
  qr.forEach((row, y) => {
    for (const m of row.matchAll(/1+/g)) d += `M${m.index} ${y}h${m[0].length}v1h-${m[0].length}z`;
  });
  return (
    <svg viewBox={`-2 -2 ${qr.length + 4} ${qr.length + 4}`} className={className} shapeRendering="crispEdges" aria-hidden>
      <path d={d} fill="currentColor" />
    </svg>
  );
}

/** One order, from the table to the bill. Scrolling moves it on; every step is a small scene that plays when it is reached. */
export function Journey({ title, steps, s, qr, rtl }: { title: ReactNode; steps: StepText[]; s: SceneText; qr: string[]; rtl: boolean }) {
  const box = useRef<HTMLElement>(null);
  const thread = useRef<HTMLSpanElement>(null);
  const [on, setOn] = useState(0);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let raf = 0;
    const read = () => {
      raf = 0;
      const r = el.getBoundingClientRect();
      const p = Math.max(0, Math.min(0.999, -r.top / Math.max(1, r.height - window.innerHeight)));
      setOn(Math.floor(p * steps.length));
      if (thread.current) thread.current.style.transform = `scaleY(${Math.min(1, (p * steps.length) / (steps.length - 1))})`;
    };
    const later = () => {
      raf ||= requestAnimationFrame(read);
    };
    read();
    window.addEventListener('scroll', later, { passive: true });
    window.addEventListener('resize', later);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('scroll', later);
      window.removeEventListener('resize', later);
    };
  }, [steps.length]);

  function jump(i: number) {
    const el = box.current;
    if (!el) return;
    const top = el.getBoundingClientRect().top + window.scrollY;
    window.scrollTo({ top: top + ((i + 0.35) / steps.length) * (el.offsetHeight - window.innerHeight), behavior: calm() ? 'auto' : 'smooth' });
  }

  const scenes = [<Scan key="1" s={s} qr={qr} />, <Order key="2" s={s} />, <Cook key="3" s={s} />, <Serve key="4" s={s} />, <Pay key="5" s={s} />];
  const icons = [QrCode, UtensilsCrossed, ChefHat, BellRing, ReceiptText];
  return (
    <section ref={box} id="how" className="mk-journey" style={{ '--n': steps.length } as CSSProperties}>
      <div className="mk-journey-pin">
        <div className="mk-journey-head">{title}</div>
        <div className="mk-thread" aria-hidden>
          <span ref={thread} className="mk-thread-in" />
          {steps.map((st, i) => {
            const Icon = icons[i];
            return (
              <button key={st.title} type="button" tabIndex={-1} onClick={() => jump(i)} data-on={i === on || undefined} data-past={i < on || undefined}>
                <Icon />
              </button>
            );
          })}
        </div>
        <ol className="mk-steps">
          {steps.map((st, i) => (
            <li key={st.title} data-on={i === on || undefined} data-past={i < on || undefined}>
              <div className="mk-step-text">
                <p className="mk-step-n" aria-hidden>
                  {i + 1}
                </p>
                <h3>{st.title}</h3>
                <p>{st.text}</p>
              </div>
              <div className="mk-scene" dir={rtl ? 'rtl' : 'ltr'} aria-hidden>
                {scenes[i]}
              </div>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}

function Scan({ s, qr }: { s: SceneText; qr: string[] }) {
  return (
    <div className="sc sc-scan">
      <div className="sc-tent">
        <QrMini qr={qr} className="sc-tent-qr" />
        <b>{s.table}</b>
        <span>{s.tent}</span>
      </div>
      <div className="sc-phone">
        <div className="sc-finder">
          <i />
          <i />
          <i />
          <i />
          <span className="sc-beam" />
        </div>
        <div className="sc-menu">
          <p className="sc-menu-top">
            <b>{s.cafe}</b>
            <small>{s.table}</small>
          </p>
          {[
            ['zinger', s.dish1, s.price1],
            ['karak', s.dish2, s.price2],
            ['biryani', s.dish3, s.price3],
          ].map(([k, n, p], i) => (
            <p key={k} className="sc-row" style={at(i)}>
              <span>
                <b>{n}</b>
                <small>{p}</small>
              </span>
              <DishPic name={k} />
            </p>
          ))}
        </div>
      </div>
    </div>
  );
}

function Order({ s }: { s: SceneText }) {
  return (
    <div className="sc sc-order">
      <div className="sc-chit-wrap">
        <div className="sc-chit">
          <p className="sc-chit-top">
            <b>{s.table}</b>
            <span>{s.order}</span>
          </p>
          <p className="sc-line" style={at(0)}>
            <b>{'1×'}</b>
            {s.dish1}
          </p>
          <p className="sc-line" style={at(1)}>
            <b>{'2×'}</b>
            {s.dish2}
          </p>
          <p className="sc-line sc-note" style={at(2)}>
            {s.note}
          </p>
        </div>
      </div>
      <div className="sc-approve">
        <p className="sc-wait">
          <span className="live-dot" />
          {s.waiting}
        </p>
        <p className="sc-approve-btn">
          <Check />
          {s.approve}
        </p>
        <span className="sc-tap" />
      </div>
      <p className="sc-sent">
        <Check />
        {s.sent}
      </p>
    </div>
  );
}

function Cook({ s }: { s: SceneText }) {
  return (
    <div className="sc sc-cook">
      <div className="sc-rail" />
      <div className="sc-ticket">
        <p className="sc-ticket-top">
          <b>{s.table}</b>
          <span className="sc-timer" />
        </p>
        <p className="sc-item" style={at(0)}>
          <b>{'1×'}</b>
          <span>{s.dish1}</span>
          <Check />
        </p>
        <p className="sc-item" style={at(1)}>
          <b>{'2×'}</b>
          <span>{s.dish2}</span>
          <Check />
        </p>
        <p className="sc-state">
          <span className="sc-prep">
            <Flame className="flicker" />
            {s.preparing}
          </span>
          <span className="sc-ready">
            <Check />
            {s.ready}
          </span>
        </p>
      </div>
      <div className="sc-fire">
        {Array.from({ length: 7 }, (_, i) => (
          <i key={i} style={at(i)} />
        ))}
      </div>
    </div>
  );
}

function Serve({ s }: { s: SceneText }) {
  return (
    <div className="sc sc-serve">
      <svg viewBox="0 0 420 320" className="sc-floor">
        <rect x="12" y="12" width="396" height="296" rx="26" className="sc-room" />
        <path d="M60 60H180V150Q180 226 262 226H300" pathLength={1} className="sc-path" />
        {[
          [40, 40, 56],
          [250, 46, 64],
          [330, 46, 48],
          [60, 208, 64],
          [300, 196, 72],
        ].map(([x, y, w], i) => (
          <g key={i} className={i === 4 ? 'sc-table sc-table-on' : i === 0 ? 'sc-pass' : 'sc-table'}>
            <rect x={x} y={y} width={w} height={w} rx="16" />
            {i === 0 ? null : (
              <text x={x + w / 2} y={y + w / 2 + 8} textAnchor="middle">
                {[0, 2, 3, 4, 5][i]}
              </text>
            )}
          </g>
        ))}
        <circle r="13" className="sc-runner" />
      </svg>
      <div className="sc-notice">
        <span className="sc-bell">
          <BellRing />
        </span>
        <span>
          <b>{s.serve}</b>
          <small>{s.serveItems}</small>
        </span>
        <span className="sc-go">{s.going}</span>
      </div>
    </div>
  );
}

function Pay({ s }: { s: SceneText }) {
  return (
    <div className="sc sc-pay">
      <div className="sc-bill-wrap">
        <div className="sc-chit sc-bill">
          <p className="sc-chit-top">
            <b>{s.bill}</b>
            <span>{s.table}</span>
          </p>
          {[
            [`1× ${s.dish1}`, s.price1],
            [`2× ${s.dish2}`, s.price22],
            [s.gst, s.gstAmount],
          ].map(([n, p], i) => (
            <p key={n} className="sc-line" style={at(i)}>
              <span>{n}</span>
              <b>{p}</b>
            </p>
          ))}
          <p className="sc-total">
            <span>{s.total}</span>
            <b>{s.totalAmount}</b>
          </p>
          <p className="sc-small">{s.notTax}</p>
          <span className="sc-stamp">{s.paid}</span>
        </div>
      </div>
      <div className="sc-methods">
        {[s.cash, s.card, s.ownQr].map((m, i) => (
          <span key={m} style={at(i)}>
            {m}
          </span>
        ))}
      </div>
    </div>
  );
}

// ── The five screens ────────────────────────────────────────────────────────
export interface Role {
  key: string;
  title: string;
  text: string;
  points: string[];
  shot: string;
  alt: string;
  phone: boolean;
}

export function Screens({ roles, label }: { roles: Role[]; label: string }) {
  const [on, setOn] = useState(0);
  const [held, setHeld] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const tabs = useRef<HTMLDivElement>(null);
  const [seen, setSeen] = useState(false);

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.35 });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen || held || calm()) return;
    const i = setTimeout(() => setOn((o) => (o + 1) % roles.length), 6000);
    return () => clearTimeout(i);
  }, [seen, held, on, roles.length]);

  return (
    <div ref={box} className="mk-screens" onPointerEnter={(e) => e.pointerType === 'mouse' && setHeld(true)} onPointerLeave={() => setHeld(false)} onFocus={() => setHeld(true)} onBlur={() => setHeld(false)}>
      <div
        ref={tabs}
        role="tablist"
        aria-label={label}
        className="mk-tabs"
        onKeyDown={(e) => {
          const step = e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : 0;
          if (!step) return;
          e.preventDefault();
          const n = (on + step + roles.length) % roles.length;
          setOn(n);
          tabs.current?.querySelectorAll<HTMLButtonElement>('[role=tab]')[n]?.focus();
        }}
      >
        {roles.map((r, i) => (
          <div key={r.key} className="mk-tab" data-on={i === on || undefined}>
            <button type="button" role="tab" id={`tab-${r.key}`} aria-selected={i === on} aria-controls={`panel-${r.key}`} tabIndex={i === on ? 0 : -1} onClick={() => setOn(i)}>
              {r.title}
            </button>
            <span className="mk-tab-time" data-run={(i === on && seen && !held) || undefined} aria-hidden />
            <div className="fold" data-open={i === on}>
              <div>
                <p>{r.text}</p>
                <ul>
                  {r.points.map((p, k) => (
                    <li key={p} style={at(k)}>
                      {p}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </div>
        ))}
      </div>
      <div className="mk-device" dir="ltr">
        {roles.map((r, i) => (
          <div key={r.key} role="tabpanel" id={`panel-${r.key}`} aria-labelledby={`tab-${r.key}`} className={r.phone ? 'mk-shot mk-shot-phone' : 'mk-shot mk-shot-wide'} data-on={i === on || undefined} data-past={i < on || undefined} aria-hidden={i !== on}>
            <img src={r.shot} alt={r.alt} width={r.phone ? 390 : 1280} height={r.phone ? 844 : 860} loading="lazy" decoding="async" />
          </div>
        ))}
      </div>
    </div>
  );
}

// ── The assistant ───────────────────────────────────────────────────────────
export interface Talk {
  lang: 'en' | 'ur';
  ask: string;
  answer: string;
  items: { name: string; price: string; pic: string }[];
}

export function ChatDemo({ talks, label }: { talks: Talk[]; label: string }) {
  const [n, setN] = useState(0);
  // 0 to ask.length while typing, then: thinking, answer, rest.
  const [typed, setTyped] = useState(9999);
  const [phase, setPhase] = useState<'ask' | 'think' | 'answer'>('answer');
  const box = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  const talk = talks[n];

  useEffect(() => {
    const io = new IntersectionObserver(([e]) => setSeen(e.isIntersecting), { threshold: 0.4 });
    if (box.current) io.observe(box.current);
    return () => io.disconnect();
  }, []);
  useEffect(() => {
    if (!seen || calm()) return;
    const go = (f: () => void, ms: number) => {
      const i = setTimeout(f, ms);
      return () => clearTimeout(i);
    };
    if (phase === 'answer') {
      return go(() => {
        setN((v) => (v + 1) % talks.length);
        setTyped(0);
        setPhase('ask');
      }, typed > 9000 ? 1600 : 4600);
    }
    if (phase === 'ask') return typed < talk.ask.length ? go(() => setTyped((v) => v + 1), 38 + ((typed * 37) % 50)) : go(() => setPhase('think'), 420);
    return go(() => setPhase('answer'), 1300);
  }, [seen, phase, typed, talk, talks.length]);

  return (
    <figure ref={box} className="mk-chat" aria-label={label}>
      <div aria-hidden key={n}>
        <p className="mk-ask" lang={talk.lang} dir={talk.lang === 'ur' ? 'rtl' : 'ltr'}>
          {talk.ask.slice(0, typed)}
          {phase === 'ask' ? <span className="mk-caret" /> : null}
        </p>
        {phase === 'think' ? (
          <p className="mk-dots">
            <i />
            <i />
            <i />
          </p>
        ) : null}
        {phase === 'answer' ? (
          <div className="mk-answer" lang={talk.lang} dir={talk.lang === 'ur' ? 'rtl' : 'ltr'}>
            <p>{talk.answer}</p>
            <ul>
              {talk.items.map((it, i) => (
                <li key={it.name} style={at(i)}>
                  <DishPic name={it.pic} />
                  <span>{it.name}</span>
                  <b>{it.price}</b>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    </figure>
  );
}
