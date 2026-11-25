'use client';

import { useCallback, useEffect, useRef, useState, type PointerEvent as ReactPointerEvent, type RefCallback, type RefObject } from 'react';

import { cn } from './ui/cn';

/**
 * The motion kit: small, no library (D-50). Everything here is decoration on top of a page that already works,
 * moves only transform and opacity, and stays still for people who asked their device for less motion.
 */
export const calm = (): boolean => typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

export const SPRING = 'linear(0, 0.038, 0.131, 0.255, 0.391, 0.525, 0.649, 0.757, 0.846, 0.917, 0.97, 1.008, 1.033, 1.047, 1.053, 1.054, 1.05, 1.044, 1.037, 1.03, 1.023, 1.016, 1.011, 1.007, 1.003, 1.001, 0.999, 0.998, 1)';
const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';

/** A short buzz on phones that have one. */
export function buzz(ms = 8): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Not allowed here; nothing depends on it.
  }
}

/** Text whose digits roll when they change. The plain text stays in the page exactly as written. */
export function Roll({ children, className, onMount = false }: { children: string; className?: string; onMount?: boolean }) {
  const [seen, setSeen] = useState(children);
  const [dir, setDir] = useState<'still' | 'up' | 'down'>(onMount ? 'up' : 'still');
  if (seen !== children) {
    const n = (s: string) => Number(s.replace(/[^\d.-]/g, '')) || 0;
    setDir(n(children) < n(seen) ? 'down' : 'up');
    setSeen(children);
  }
  return (
    <span className={className}>
      {children.split(/([\d.,:]*\d)/).map((part, g) =>
        g % 2 ? (
          <bdi key={g} dir="ltr" className="roll" data-still={dir === 'still' || undefined} data-down={dir === 'down' || undefined}>
            {Array.from(part).map((c, i, all) => (
              <span key={`${all.length - i}${c}`} style={onMount ? { animationDelay: `${i * 40}ms` } : undefined}>
                {c}
              </span>
            ))}
          </bdi>
        ) : (
          part
        ),
      )}
    </span>
  );
}

interface Spot {
  el: HTMLElement;
  parent: Element | null;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Lists that move. Every descendant with data-flip="id" slides to its new place, drops in when new and lifts away when
 * gone, even when it changes column. The ghosts it draws are hidden from screen readers and cannot be clicked.
 */
export function useFlip<T extends HTMLElement>(): RefCallback<T> {
  // A callback, because the list often appears only after its data has loaded.
  return useCallback((box: T | null) => {
    if (!box || calm()) return;
    if (getComputedStyle(box).position === 'static') box.style.position = 'relative';
    const ghosts = new WeakSet<Node>();
    let spots = new Map<string, Spot>();

    const measure = () => {
      const o = box.getBoundingClientRect();
      const next = new Map<string, Spot>();
      for (const el of box.querySelectorAll<HTMLElement>('[data-flip]')) {
        if (ghosts.has(el)) continue;
        const r = el.getBoundingClientRect();
        next.set(el.dataset.flip!, { el, parent: el.parentElement, x: r.left - o.left + box.scrollLeft, y: r.top - o.top + box.scrollTop, w: r.width, h: r.height });
      }
      return next;
    };

    const ghostOf = (s: Spot): HTMLElement => {
      const g = s.el.cloneNode(true) as HTMLElement;
      ghosts.add(g);
      g.removeAttribute('data-flip');
      g.removeAttribute('id');
      g.setAttribute('aria-hidden', 'true');
      g.inert = true;
      Object.assign(g.style, { position: 'absolute', left: `${s.x}px`, top: `${s.y}px`, width: `${s.w}px`, height: `${s.h}px`, margin: '0', zIndex: '6', pointerEvents: 'none', animation: 'none' });
      box.appendChild(g);
      return g;
    };

    const play = () => {
      const was = spots;
      const now = measure();
      let fresh = 0;
      for (const [id, s] of now) {
        const old = was.get(id);
        if (!old) {
          if (was.size || now.size < 4) {
            s.el.animate([{ opacity: 0, transform: 'translateY(-22px) scale(0.96)' }, { opacity: 1, transform: 'none' }], { duration: 560, delay: fresh++ * 50, easing: SPRING, fill: 'backwards' });
          }
          continue;
        }
        const dx = old.x - s.x;
        const dy = old.y - s.y;
        if (Math.abs(dx) < 1 && Math.abs(dy) < 1) continue;
        if (old.parent !== s.parent && (old.parent?.isConnected ?? false)) {
          // Another column: columns clip what leaves them, so a ghost makes the trip.
          const g = ghostOf({ ...s, x: s.x, y: s.y });
          s.el.animate([{ opacity: 0 }, { opacity: 0 }], { duration: 480 });
          g.animate([{ transform: `translate(${dx}px, ${dy}px) rotate(-1.5deg)` }, { transform: 'none' }], { duration: 480, easing: SPRING }).onfinish = () => g.remove();
        } else {
          s.el.animate([{ transform: `translate(${dx}px, ${dy}px)` }, { transform: 'none' }], { duration: 460, easing: SPRING });
        }
      }
      for (const [id, s] of was) {
        if (now.has(id) || s.el.isConnected) continue;
        const g = ghostOf(s);
        g.animate([{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'translateY(-10px) scale(0.94)' }], { duration: 240, easing: EASE_OUT }).onfinish = () => g.remove();
      }
      spots = now;
    };

    const hasFlip = (n: Node) => n instanceof HTMLElement && !ghosts.has(n) && (n.dataset.flip !== undefined || n.querySelector('[data-flip]') !== null);
    const mo = new MutationObserver((records) => {
      if (records.some((r) => Array.from(r.addedNodes).some(hasFlip) || Array.from(r.removedNodes).some(hasFlip))) play();
    });
    spots = measure();
    mo.observe(box, { childList: true, subtree: true });
    let queued = false;
    const later = () => {
      if (queued) return;
      queued = true;
      requestAnimationFrame(() => {
        queued = false;
        spots = measure();
      });
    };
    const ro = new ResizeObserver(later);
    ro.observe(box);
    box.addEventListener('scroll', later, { capture: true, passive: true });
    return () => {
      mo.disconnect();
      ro.disconnect();
      box.removeEventListener('scroll', later, { capture: true });
    };
  }, []);
}

/** A picture (or a tile in the given colour) arcs from one element into another. */
export function flyTo(from: Element | null, to: Element | null): void {
  if (!from || !to || calm()) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const size = Math.min(a.width, a.height, 96);
  const img = from instanceof HTMLImageElement ? from : from.querySelector('img');
  const chip = document.createElement('div');
  chip.setAttribute('aria-hidden', 'true');
  Object.assign(chip.style, {
    position: 'fixed',
    left: `${a.left + a.width / 2 - size / 2}px`,
    top: `${a.top + a.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
    borderRadius: '28%',
    zIndex: '70',
    pointerEvents: 'none',
    background: img ? `center / cover url("${img.currentSrc || img.src}")` : 'var(--brand)',
    boxShadow: '0 14px 34px -8px rgb(0 0 0 / 0.4)',
  });
  document.body.appendChild(chip);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const lift = Math.min(160, Math.abs(dy) * 0.35 + 60);
  // Sideways at a steady pace, up-and-down on its own curve: together they draw an arc.
  chip.animate([{ translate: '0 0' }, { translate: `${dx}px 0` }], { duration: 620, easing: 'cubic-bezier(0.5, 0, 0.75, 1)', fill: 'forwards' });
  chip.animate(
    [
      { transform: 'translateY(0) scale(1)', offset: 0 },
      { transform: `translateY(${-lift}px) scale(0.92) rotate(-10deg)`, offset: 0.36 },
      { transform: `translateY(${dy}px) scale(0.18) rotate(24deg)`, opacity: 0.6, offset: 1 },
    ],
    { duration: 620, easing: 'cubic-bezier(0.45, 0, 0.6, 1)', fill: 'forwards' },
  ).onfinish = () => {
    chip.remove();
    to.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.12)' }, { transform: 'scale(1)' }], { duration: 420, easing: SPRING });
  };
}

const CONFETTI = ['#ffb224', '#e4472b', '#17b3a5', '#1f46c7', '#f3fbf8', '#a7e3c4'];

/** Glazed chips thrown from an element: for the few moments worth celebrating. */
export function burst(from: Element | null, count = 26): void {
  if (!from || calm()) return;
  const r = from.getBoundingClientRect();
  for (let i = 0; i < count; i++) {
    const bit = document.createElement('div');
    const size = 6 + Math.random() * 8;
    bit.setAttribute('aria-hidden', 'true');
    Object.assign(bit.style, {
      position: 'fixed',
      left: `${r.left + r.width / 2}px`,
      top: `${r.top + r.height / 2}px`,
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: '2px',
      zIndex: '80',
      pointerEvents: 'none',
      background: CONFETTI[i % CONFETTI.length],
    });
    document.body.appendChild(bit);
    const angle = -Math.PI / 2 + (Math.random() - 0.5) * 2.4;
    const power = 90 + Math.random() * 150;
    const x = Math.cos(angle) * power;
    const y = Math.sin(angle) * power;
    const spin = (Math.random() - 0.5) * 720;
    bit.animate(
      [
        { transform: 'translate(-50%, -50%)', opacity: 1 },
        { transform: `translate(${x}px, ${y}px) rotate(${spin / 2}deg)`, opacity: 1, offset: 0.4, easing: 'cubic-bezier(0.4, 0, 1, 1)' },
        { transform: `translate(${x * 1.25}px, ${y + 260}px) rotate(${spin}deg)`, opacity: 0 },
      ],
      { duration: 1300 + Math.random() * 500, easing: EASE_OUT },
    ).onfinish = () => bit.remove();
  }
}

/** Pull a sheet down by its header to close it. A quick flick is enough. */
export function useDragDismiss<T extends HTMLElement>(onDismiss: () => void) {
  const ref = useRef<T>(null);
  const drag = useRef<{ y: number; t: number; dy: number } | null>(null);
  return {
    ref,
    handle: {
      onPointerDown(e: ReactPointerEvent) {
        if (e.pointerType === 'mouse' || (e.target as Element).closest('button, a, input')) return;
        drag.current = { y: e.clientY, t: performance.now(), dy: 0 };
        e.currentTarget.setPointerCapture(e.pointerId);
      },
      onPointerMove(e: ReactPointerEvent) {
        const d = drag.current;
        if (!d || !ref.current) return;
        d.dy = e.clientY - d.y;
        // Upwards it resists, as if held by a rubber band.
        const y = d.dy > 0 ? d.dy : -Math.sqrt(-d.dy) * 2;
        ref.current.style.transition = 'none';
        ref.current.style.transform = `translateY(${y}px)`;
      },
      onPointerUp() {
        const d = drag.current;
        drag.current = null;
        if (!d || !ref.current) return;
        const speed = d.dy / Math.max(1, performance.now() - d.t);
        if (d.dy > 110 || (d.dy > 24 && speed > 0.35)) return onDismiss();
        ref.current.style.transition = `transform 420ms ${SPRING}`;
        ref.current.style.transform = '';
      },
      onPointerCancel() {
        drag.current = null;
        if (ref.current) ref.current.style.transform = '';
      },
    },
  };
}

/** The bar under the chosen tab slides to it. Put it inside a positioned strip next to the tabs. */
export function TabGlide({ strip, active, className }: { strip: RefObject<HTMLElement | null>; active: string; className?: string }) {
  const bar = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const box = strip.current;
    const el = bar.current;
    if (!box || !el) return;
    const place = () => {
      const tab = box.querySelector<HTMLElement>('[data-active="true"]');
      if (!tab) {
        el.style.opacity = '0';
        return;
      }
      el.style.opacity = '1';
      el.style.width = `${tab.offsetWidth}px`;
      el.style.height = `${tab.offsetHeight}px`;
      el.style.transform = `translate(${tab.offsetLeft}px, ${tab.offsetTop}px)`;
    };
    place();
    // From the second time on it glides.
    const armed = setTimeout(() => {
      if (!calm()) el.style.transition = `transform 420ms ${SPRING}, width 320ms ${EASE_OUT}, opacity 160ms ease`;
    }, 60);
    const ro = new ResizeObserver(place);
    ro.observe(box);
    for (const c of box.children) ro.observe(c);
    return () => {
      clearTimeout(armed);
      ro.disconnect();
    };
  }, [strip, active]);
  return <span ref={bar} aria-hidden className={cn('pointer-events-none absolute top-0 left-0 opacity-0', className)} />;
}

/** A circle that fills up, for clocks and progress. */
export function Ring({ value, size = 44, stroke = 5, className, track = 'var(--line)' }: { value: number; size?: number; stroke?: number; className?: string; track?: string }) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const v = Math.max(0, Math.min(1, value));
  return (
    <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`} className={cn('-rotate-90', className)} aria-hidden>
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke={track} strokeWidth={stroke} />
      <circle cx={size / 2} cy={size / 2} r={r} fill="none" stroke="currentColor" strokeWidth={stroke} strokeLinecap="round" strokeDasharray={c} strokeDashoffset={c * (1 - v)} style={{ transition: 'stroke-dashoffset 900ms linear, stroke 300ms ease' }} />
    </svg>
  );
}
