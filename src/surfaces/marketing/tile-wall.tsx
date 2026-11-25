'use client';

import { useEffect, useRef } from 'react';

import { calm } from '@/components/motion';
import { BELL, DISHES, WALL_SIZE, type Mosaic } from './wall-data';

/**
 * A wall of glazed tiles that rearranges itself: a QR code that really scans, then a dish, then the service bell.
 * Only tiles that are turning, or under the pointer, are drawn again; the rest is one picture. It stops when off screen,
 * when paused and for people who asked for less motion.
 */
const GROUT = '#03272c';
const TONES = ['#05363c', '#064047', '#0a525a', '#0d626a'];
const DARK = '#042a30';
const LIGHT = '#f7fcfa';
// Between the light tiles of the code the gaps stay light too, or a scanner would read them as dark lines.
const LIGHT_GROUT = '#dcebe7';
const TURN = 640;
const HOLD = [6200, 4400, 4200];

interface Options {
  /** Rows of 0 and 1. Without it the wall stays plain. */
  qr?: string[];
  paused: boolean;
  onAct?: (act: number) => void;
}

export function TileWall({ qr, paused, onAct, rtl = false, className }: Options & { rtl?: boolean; className?: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const live = useRef({ paused, onAct });
  useEffect(() => {
    live.current = { paused, onAct };
  }, [paused, onAct]);

  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext('2d');
    if (!el || !ctx) return;
    const still = document.createElement('canvas');
    const stillCtx = still.getContext('2d')!;
    const quiet = calm();

    const qrMosaic: Mosaic | null = qr ? { palette: [LIGHT, DARK], cells: qrCells(qr) } : null;
    const glazes: string[] = [...TONES];
    const glaze = (c: string) => {
      const i = glazes.indexOf(c);
      if (i >= 0) return i;
      glazes.push(c);
      return glazes.length - 1;
    };
    const pictures = qrMosaic ? [qrMosaic, ...DISHES, BELL].map((m) => ({ ids: Int16Array.from(m.cells, (ch) => glaze(m.palette[parseInt(ch, 36)])) })) : [];

    let cols = 0;
    let rows = 0;
    let t = 16;
    let dpr = 1;
    let ox = 0;
    let oy = 0;
    let cur = new Int16Array(0);
    let next = new Int16Array(0);
    let start = new Float32Array(0);
    let heat = new Float32Array(0);
    const turning = new Set<number>();
    const hot = new Set<number>();
    let sprites: (HTMLCanvasElement | null)[] = [];

    const tone = (x: number, y: number) => {
      const a = Math.abs((x % 12) - 6);
      const b = Math.abs((y % 12) - 6);
      const n = (x * 73 + y * 151 + ((x * y) % 7) * 31) % 17;
      if (a + b === 6) return 2;
      if (a === b && a < 4) return 2;
      if (a + b === 3 || (a === 0 && b > 4) || (b === 0 && a > 4)) return 1;
      return n === 0 ? 3 : n < 5 ? 1 : 0;
    };
    const base = (i: number) => tone(i % cols, Math.floor(i / cols));

    function sprite(id: number): HTMLCanvasElement {
      const ready = sprites[id];
      if (ready) return ready;
      const s = Math.max(2, Math.round(t * dpr));
      const c = document.createElement('canvas');
      c.width = c.height = s;
      const g = c.getContext('2d')!;
      const pad = Math.max(0.5, s * 0.035);
      const r = s * 0.17;
      g.beginPath();
      g.roundRect(pad, pad, s - pad * 2, s - pad * 2, r);
      g.clip();
      g.fillStyle = glazes[id];
      g.fillRect(0, 0, s, s);
      // The two glazes of the code are nearly matt, so a scanner reads them cleanly.
      const code = glazes[id] === LIGHT || glazes[id] === DARK;
      const shine = g.createLinearGradient(0, 0, s, s);
      shine.addColorStop(0, `rgba(255,255,255,${code ? 0.1 : 0.3})`);
      shine.addColorStop(0.42, 'rgba(255,255,255,.03)');
      shine.addColorStop(1, `rgba(0,20,24,${code ? 0.1 : 0.26})`);
      g.fillStyle = shine;
      g.fillRect(0, 0, s, s);
      if (code) {
        sprites[id] = c;
        return c;
      }
      g.strokeStyle = 'rgba(255,255,255,.22)';
      g.lineWidth = Math.max(1, s * 0.05);
      g.beginPath();
      g.moveTo(pad, s * 0.86);
      g.lineTo(pad, pad + r);
      g.quadraticCurveTo(pad, pad, pad + r, pad);
      g.lineTo(s * 0.86, pad);
      g.stroke();
      sprites[id] = c;
      return c;
    }

    function paint(g: CanvasRenderingContext2D, i: number, id: number, sx = 1, sy = 1, light = 0) {
      const s = Math.round(t * dpr);
      const x = (i % cols) * s;
      const y = Math.floor(i / cols) * s;
      const w = s * sx;
      const h = s * sy;
      g.drawImage(sprite(id), x + (s - w) / 2, y + (s - h) / 2, w, h);
      if (light > 0.01) {
        g.globalAlpha = light;
        g.fillStyle = '#eafffb';
        g.fillRect(x + (s - w) / 2 + 1, y + (s - h) / 2 + 1, Math.max(0, w - 2), Math.max(0, h - 2));
        g.globalAlpha = 1;
      }
    }
    function clear(g: CanvasRenderingContext2D, i: number, id = cur[i]) {
      const s = Math.round(t * dpr);
      g.fillStyle = glazes[id] === LIGHT ? LIGHT_GROUT : GROUT;
      g.fillRect((i % cols) * s, Math.floor(i / cols) * s, s, s);
    }
    function rest(i: number) {
      clear(stillCtx, i);
      paint(stillCtx, i, cur[i]);
    }

    /** Where each tile of a picture sits, or -1 outside it. */
    function pictureAt(p: number): (i: number) => number {
      const ids = pictures[p]?.ids;
      return (i) => {
        const x = (i % cols) - ox;
        const y = Math.floor(i / cols) - oy;
        return ids && x >= 0 && y >= 0 && x < WALL_SIZE && y < WALL_SIZE ? ids[y * WALL_SIZE + x] : base(i);
      };
    }

    function turnTo(p: number, now: number, fromX: number, fromY: number, pace: number) {
      const at = pictureAt(p);
      for (let y = 0; y < rows; y++) {
        for (let x = 0; x < cols; x++) {
          const i = y * cols + x;
          const id = at(i);
          if (id === cur[i] && !turning.has(i)) continue;
          next[i] = id;
          start[i] = now + Math.hypot(x - fromX, y - fromY) * pace + ((x * 37 + y * 61) % 9) * 9;
          turning.add(i);
        }
      }
    }

    function layout() {
      const box = el!.parentElement!.getBoundingClientRect();
      if (!box.width || !box.height) return;
      dpr = Math.min(window.devicePixelRatio || 1, box.width < 700 ? 2 : 1.75);
      const wide = box.width >= 1024;
      // The whole picture has to fit: beside the words on a desk, below them on a phone.
      const room = wide ? Math.min(box.width * 0.46, box.height - 150) : Math.min(box.width - 24, 702);
      t = qrMosaic ? Math.max(7, Math.floor(room / WALL_SIZE)) : box.width < 700 ? 18 : 24;
      const s = Math.round(t * dpr);
      cols = Math.ceil((box.width * dpr) / s);
      rows = Math.ceil((box.height * dpr) / s);
      el!.width = still.width = cols * s;
      el!.height = still.height = rows * s;
      el!.style.width = `${(cols * s) / dpr}px`;
      el!.style.height = `${(rows * s) / dpr}px`;
      const across = wide ? (rtl ? Math.round(cols * 0.25 - WALL_SIZE / 2) : Math.round(cols * 0.75 - WALL_SIZE / 2)) : Math.round((cols - WALL_SIZE) / 2);
      ox = Math.max(1, Math.min(cols - WALL_SIZE - 1, across));
      oy = wide ? Math.max(4, Math.round((rows - WALL_SIZE) / 2 - 1)) : Math.max(0, rows - WALL_SIZE - Math.round(84 / t));
      sprites = [];
      cur = new Int16Array(cols * rows);
      next = new Int16Array(cols * rows);
      start = new Float32Array(cols * rows);
      heat = new Float32Array(cols * rows);
      turning.clear();
      hot.clear();
      const at = pictureAt(act === 0 ? 0 : act === 1 ? 1 + (dish % DISHES.length) : pictures.length - 1);
      stillCtx.fillStyle = GROUT;
      stillCtx.fillRect(0, 0, still.width, still.height);
      for (let i = 0; i < cur.length; i++) {
        cur[i] = began || quiet ? at(i) : base(i);
        rest(i);
      }
      ctx!.drawImage(still, 0, 0);
    }

    let act = 0;
    let dish = 0;
    let actAt = 0;
    let began = false;
    let raf = 0;
    let visible = true;
    let last = 0;
    let clockNow = 0;
    let sweepAt = -1e9;

    function frame(real: number) {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(50, real - last || 16);
      last = real;
      if (!visible) return;
      // Time stands still while paused, so nothing jumps afterwards.
      if (!live.current.paused) clockNow += dt;
      const now = clockNow;

      if (qrMosaic) {
        if (!began) {
          began = true;
          actAt = now + 700;
          turnTo(0, now, rtl ? cols : 0, 0, 13);
        } else if (now - actAt > HOLD[act] && turning.size === 0) {
          act = (act + 1) % 3;
          if (act === 1) dish++;
          actAt = now;
          const p = act === 0 ? 0 : act === 1 ? 1 + (dish % DISHES.length) : pictures.length - 1;
          const corner = [
            [ox, oy],
            [ox + WALL_SIZE / 2, oy + WALL_SIZE / 2],
            [ox + WALL_SIZE, oy + WALL_SIZE],
          ][act];
          turnTo(p, now, corner[0], corner[1], act === 1 ? 24 : 18);
          live.current.onAct?.(act);
        }
      }
      if (now - sweepAt > 5200 && !live.current.paused) sweepAt = now;

      const scanning = qrMosaic && act === 0 && began && now - actAt > 900 && now - actAt < 5200 && turning.size === 0;
      const sweep = (now - sweepAt) / 2000;
      if (!turning.size && !hot.size && !scanning && sweep > 1) return;

      ctx!.drawImage(still, 0, 0);
      for (const i of turning) {
        const p = (now - start[i]) / TURN;
        if (p <= 0) continue;
        if (p >= 1) {
          cur[i] = next[i];
          turning.delete(i);
          rest(i);
          clear(ctx!, i);
          paint(ctx!, i, cur[i]);
          continue;
        }
        clear(ctx!, i, 0);
        const e = p < 0.5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
        const c = Math.cos(e * Math.PI);
        const grow = 1 + Math.sin(e * Math.PI) * 0.14;
        paint(ctx!, i, e < 0.5 ? cur[i] : next[i], Math.max(0.03, Math.abs(c)) * grow, grow, Math.sin(e * Math.PI) * 0.22);
      }
      for (const i of hot) {
        heat[i] -= dt / 620;
        if (heat[i] <= 0) {
          heat[i] = 0;
          hot.delete(i);
          continue;
        }
        if (turning.has(i)) continue;
        const k = heat[i] * heat[i];
        clear(ctx!, i);
        paint(ctx!, i, cur[i], 1 + k * 0.1, 1 + k * 0.1, k * 0.3);
      }
      const s = Math.round(t * dpr);
      if (scanning) {
        // The scanner's beam, down and back up.
        const p = (now - actAt - 900) / 4300;
        const y = (oy + (1 - Math.abs(1 - ((p * 2) % 2))) * WALL_SIZE) * s;
        const g = ctx!.createLinearGradient(0, y - s * 5, 0, y + s * 1.2);
        g.addColorStop(0, 'rgba(255,178,36,0)');
        g.addColorStop(0.82, 'rgba(255,178,36,.34)');
        g.addColorStop(0.86, 'rgba(255,236,190,.95)');
        g.addColorStop(1, 'rgba(255,178,36,0)');
        ctx!.fillStyle = g;
        ctx!.fillRect((ox - 1.5) * s, y - s * 5, (WALL_SIZE + 3) * s, s * 6.2);
      }
      if (sweep >= 0 && sweep <= 1) {
        // Light sliding over the glaze.
        const w = el!.width;
        const h = el!.height;
        const x = -h + (w + h * 2) * sweep;
        const g = ctx!.createLinearGradient(x - s * 7, 0, x + s * 7, s * 5);
        g.addColorStop(0, 'rgba(210,255,248,0)');
        g.addColorStop(0.5, 'rgba(210,255,248,.13)');
        g.addColorStop(1, 'rgba(210,255,248,0)');
        ctx!.fillStyle = g;
        ctx!.beginPath();
        ctx!.moveTo(x - s * 7, 0);
        ctx!.lineTo(x + s * 7, 0);
        ctx!.lineTo(x + s * 7 - h * 0.5, h);
        ctx!.lineTo(x - s * 7 - h * 0.5, h);
        ctx!.fill();
      }
    }

    function warm(px: number, py: number, reach: number, power: number) {
      const cx = px / t;
      const cy = py / t;
      for (let y = Math.max(0, Math.floor(cy - reach)); y <= Math.min(rows - 1, Math.ceil(cy + reach)); y++) {
        for (let x = Math.max(0, Math.floor(cx - reach)); x <= Math.min(cols - 1, Math.ceil(cx + reach)); x++) {
          const k = (1 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy) / reach) * power;
          const i = y * cols + x;
          if (k > heat[i]) {
            heat[i] = k;
            hot.add(i);
          }
        }
      }
    }
    const spot = (e: PointerEvent) => {
      const b = el.getBoundingClientRect();
      return [e.clientX - b.left, e.clientY - b.top] as const;
    };
    const onMove = (e: PointerEvent) => {
      const [x, y] = spot(e);
      if (x >= 0 && y >= 0 && x <= el.clientWidth && y <= el.clientHeight) warm(x, y, e.pointerType === 'mouse' ? 4.5 : 6, 1);
    };
    const onDown = (e: PointerEvent) => {
      const [x, y] = spot(e);
      if (x < 0 || y < 0 || x > el.clientWidth || y > el.clientHeight) return;
      // A tap sends a ring outwards.
      for (let k = 0; k < 9; k++) setTimeout(() => warm(x, y, 3 + k * 2.4, 1 - k * 0.09), k * 46);
    };

    layout();
    const ro = new ResizeObserver(layout);
    ro.observe(el.parentElement!);
    if (quiet) return () => ro.disconnect();
    const io = new IntersectionObserver(([e]) => (visible = e.isIntersecting), { threshold: 0.02 });
    io.observe(el);
    const onHide = () => (last = 0);
    document.addEventListener('visibilitychange', onHide);
    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerdown', onDown, { passive: true });
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      io.disconnect();
      document.removeEventListener('visibilitychange', onHide);
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerdown', onDown);
    };
  }, [qr, rtl]);

  return <canvas ref={canvas} aria-hidden className={className} />;
}

/** Centres the code in the picture; what is left over is its quiet border. */
function qrCells(qr: string[]): string {
  const pad = Math.floor((WALL_SIZE - qr.length) / 2);
  let out = '';
  for (let y = 0; y < WALL_SIZE; y++) for (let x = 0; x < WALL_SIZE; x++) out += qr[y - pad]?.[x - pad] === '1' ? '1' : '0';
  return out;
}
