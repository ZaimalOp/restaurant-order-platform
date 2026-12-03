'use client';

import {
  Apple,
  Cake,
  Carrot,
  Circle,
  Coffee,
  Cookie,
  Croissant,
  Flame,
  IceCreamCone,
  Pizza,
  RotateCcw,
  Sandwich,
  Soup,
  X,
  type LucideIcon,
} from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button, cn, Segmented } from '@/components/ui';

/**
 * Three small games for the wait (D-80): memory cards, noughts and crosses against the phone, and catch the
 * food. Everything stays on the phone: no scores are sent anywhere. Best scores are kept in this browser only.
 */
type Game = 'memory' | 'xo' | 'catch';

export function Games() {
  const t = useTranslations('guest.games');
  const [game, setGame] = useState<Game>('memory');
  return (
    <div className="mt-3">
      <Segmented
        label={t('pick')}
        value={game}
        onChange={setGame}
        options={[
          { value: 'memory', label: t('memory') },
          { value: 'xo', label: t('xo') },
          { value: 'catch', label: t('catch') },
        ]}
      />
      <div className="mt-4">{game === 'memory' ? <Memory /> : game === 'xo' ? <NoughtsAndCrosses /> : <Catch />}</div>
    </div>
  );
}

const best = {
  get(key: string): number | null {
    try {
      const v = localStorage.getItem(`qrs-game-${key}`);
      return v === null ? null : Number(v);
    } catch {
      return null;
    }
  },
  set(key: string, n: number) {
    try {
      localStorage.setItem(`qrs-game-${key}`, String(n));
    } catch {
      // private mode: nothing kept
    }
  },
};

const shuffle = <T,>(list: T[]): T[] => {
  const a = [...list];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// ── Memory ────────────────────────────────────────────────────────────────
const FOODS: LucideIcon[] = [Pizza, Coffee, Sandwich, IceCreamCone, Cookie, Soup, Croissant, Cake];

function Memory() {
  const t = useTranslations('guest.games');
  const deal = () => shuffle([...FOODS.slice(0, 6), ...FOODS.slice(0, 6)].map((icon, n) => ({ id: n, icon })));
  const [cards, setCards] = useState(deal);
  const [up, setUp] = useState<number[]>([]);
  const [found, setFound] = useState<Set<LucideIcon>>(new Set());
  const [moves, setMoves] = useState(0);
  // Loaded only in the browser (no server render), so the stored best can be read at once.
  const [record, setRecord] = useState<number | null>(() => best.get('memory'));
  const done = found.size === 6;
  const flip = (i: number) => {
    if (up.length === 2 || up.includes(i) || found.has(cards[i].icon)) return;
    const next = [...up, i];
    setUp(next);
    if (next.length === 2) {
      setMoves((m) => m + 1);
      const [a, b] = next;
      if (cards[a].icon === cards[b].icon) {
        const all = new Set(found).add(cards[a].icon);
        setFound(all);
        setUp([]);
        if (all.size === 6) {
          const total = moves + 1;
          const old = best.get('memory');
          if (old === null || total < old) {
            best.set('memory', total);
            setRecord(total);
          }
        }
      } else setTimeout(() => setUp([]), 800);
    }
  };
  return (
    <div>
      <p className="mb-3 text-sm text-muted">{t('memoryHint')}</p>
      <div className="mx-auto grid max-w-sm grid-cols-4 gap-2">
        {cards.map((c, i) => {
          const shown = up.includes(i) || found.has(c.icon);
          const Icon = c.icon;
          return (
            <button
              key={c.id}
              type="button"
              aria-label={shown ? t('cardShown') : t('cardHidden', { n: i + 1 })}
              onClick={() => flip(i)}
              className={cn(
                'press grid aspect-square place-items-center rounded-2xl border-2 transition-colors duration-200',
                shown ? 'border-brand bg-brand-soft text-brand-strong' : 'border-line bg-sunk',
                found.has(c.icon) && 'border-s-ready bg-s-ready-soft text-s-ready',
              )}
            >
              {shown ? <Icon className="size-7" aria-hidden /> : null}
            </button>
          );
        })}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold tnum" role="status">
          {done ? t('memoryDone', { n: moves }) : t('moves', { n: moves })}
          {record !== null ? <span className="ms-2 text-sm font-normal text-muted">{t('best', { n: record })}</span> : null}
        </p>
        <Button
          size="sm"
          variant="ghost"
          icon={RotateCcw}
          onClick={() => {
            setCards(deal());
            setUp([]);
            setFound(new Set());
            setMoves(0);
          }}
        >
          {t('again')}
        </Button>
      </div>
    </div>
  );
}

// ── Noughts and crosses ───────────────────────────────────────────────────
const LINES = [
  [0, 1, 2],
  [3, 4, 5],
  [6, 7, 8],
  [0, 3, 6],
  [1, 4, 7],
  [2, 5, 8],
  [0, 4, 8],
  [2, 4, 6],
];
type Mark = 'x' | 'o' | null;
const winner = (b: Mark[]): Mark | 'draw' | null => {
  for (const [a, c, d] of LINES) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a];
  return b.every(Boolean) ? 'draw' : null;
};

/** The phone wins when it can, blocks when it must, and otherwise sometimes plays loose so it can be beaten. */
function phoneMove(b: Mark[]): number {
  const free = b.map((m, i) => (m ? -1 : i)).filter((i) => i >= 0);
  const finishing = (who: 'x' | 'o') =>
    free.find((i) => {
      const n = [...b];
      n[i] = who;
      return winner(n) === who;
    });
  const win = finishing('o');
  if (win !== undefined) return win;
  const block = finishing('x');
  if (block !== undefined && Math.random() < 0.85) return block;
  if (b[4] === null && Math.random() < 0.7) return 4;
  return free[Math.floor(Math.random() * free.length)];
}

function NoughtsAndCrosses() {
  const t = useTranslations('guest.games');
  const [board, setBoard] = useState<Mark[]>(Array(9).fill(null));
  const [score, setScore] = useState({ you: 0, phone: 0, draw: 0 });
  const result = winner(board);
  const play = (i: number) => {
    if (board[i] || result) return;
    const mine = [...board];
    mine[i] = 'x';
    const after = winner(mine);
    if (after) {
      setBoard(mine);
      setScore((s) => ({ ...s, [after === 'x' ? 'you' : 'draw']: s[after === 'x' ? 'you' : 'draw'] + 1 }));
      return;
    }
    const reply = [...mine];
    reply[phoneMove(mine)] = 'o';
    const end = winner(reply);
    setBoard(reply);
    if (end) setScore((s) => ({ ...s, [end === 'o' ? 'phone' : 'draw']: s[end === 'o' ? 'phone' : 'draw'] + 1 }));
  };
  return (
    <div>
      <p className="mb-3 text-sm text-muted">{t('xoHint')}</p>
      <div className="mx-auto grid max-w-[16rem] grid-cols-3 gap-2" role="group" aria-label={t('xo')}>
        {board.map((m, i) => (
          <button
            key={i}
            type="button"
            aria-label={m === 'x' ? t('you') : m === 'o' ? t('phone') : t('empty', { n: i + 1 })}
            onClick={() => play(i)}
            className="press grid aspect-square place-items-center rounded-2xl border-2 border-line bg-sunk"
          >
            {m === 'x' ? <X className="size-9 text-brand-strong" aria-hidden /> : m === 'o' ? <Circle className="size-8 text-s-prep" aria-hidden /> : null}
          </button>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
        <p className="font-semibold" role="status">
          {result === 'x' ? t('youWin') : result === 'o' ? t('phoneWins') : result === 'draw' ? t('draw') : t('yourTurn')}
          <span className="ms-2 text-sm font-normal text-muted tnum">{t('score', score)}</span>
        </p>
        <Button size="sm" variant="ghost" icon={RotateCcw} onClick={() => setBoard(Array(9).fill(null))}>
          {t('again')}
        </Button>
      </div>
    </div>
  );
}

// ── Catch the food ────────────────────────────────────────────────────────
const CATCH: { icon: LucideIcon; points: number }[] = [
  { icon: Pizza, points: 1 },
  { icon: Apple, points: 1 },
  { icon: Carrot, points: 1 },
  { icon: Cookie, points: 2 },
  { icon: Cake, points: 3 },
  { icon: Flame, points: -3 },
];
interface Drop {
  id: number;
  x: number;
  y: number;
  speed: number;
  kind: number;
}
const ROUND_SECONDS = 30;

function Catch() {
  const t = useTranslations('guest.games');
  const [running, setRunning] = useState(false);
  const [drops, setDrops] = useState<Drop[]>([]);
  const [score, setScore] = useState(0);
  const [left, setLeft] = useState(ROUND_SECONDS);
  const [record, setRecord] = useState<number | null>(() => best.get('catch'));
  const next = useRef(0);
  const last = useRef(0);
  const spawn = useRef(0);
  const scoreRef = useRef(0);

  const stop = useCallback(() => {
    setRunning(false);
    setDrops([]);
    const old = best.get('catch');
    if (old === null || scoreRef.current > old) {
      best.set('catch', scoreRef.current);
      setRecord(scoreRef.current);
    }
  }, []);

  useEffect(() => {
    if (!running) return;
    let frame = 0;
    const started = performance.now();
    last.current = started;
    spawn.current = 0;
    const tick = (now: number) => {
      const dt = Math.min(0.05, (now - last.current) / 1000);
      last.current = now;
      const elapsed = (now - started) / 1000;
      const remaining = Math.max(0, ROUND_SECONDS - Math.floor(elapsed));
      setLeft(remaining);
      if (remaining <= 0) return stop();
      spawn.current -= dt;
      setDrops((list) => {
        const moved = list.map((d) => ({ ...d, y: d.y + d.speed * dt })).filter((d) => d.y < 100);
        if (spawn.current <= 0) {
          // Faster and busier as the round goes on.
          spawn.current = Math.max(0.35, 0.9 - elapsed / 60);
          moved.push({
            id: next.current++,
            x: 6 + Math.random() * 82,
            y: -8,
            speed: 22 + Math.random() * 14 + elapsed * 0.9,
            kind: Math.random() < 0.18 ? CATCH.length - 1 : Math.floor(Math.random() * (CATCH.length - 1)),
          });
        }
        return moved;
      });
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [running, stop]);

  const hit = (d: Drop) => {
    const points = CATCH[d.kind].points;
    scoreRef.current = Math.max(0, scoreRef.current + points);
    setScore(scoreRef.current);
    setDrops((list) => list.filter((x) => x.id !== d.id));
  };

  return (
    <div>
      <p className="mb-3 text-sm text-muted">{t('catchHint')}</p>
      <div className="relative mx-auto h-80 max-w-sm touch-manipulation overflow-hidden rounded-2xl border-2 border-line bg-sunk select-none">
        {drops.map((d) => {
          const { icon: Icon, points } = CATCH[d.kind];
          return (
            <button
              key={d.id}
              type="button"
              aria-label={points < 0 ? t('chilli') : t('food')}
              onPointerDown={(e) => {
                e.preventDefault();
                hit(d);
              }}
              className={cn(
                'absolute grid size-12 -translate-x-1/2 place-items-center rounded-full shadow-lift-1',
                points < 0 ? 'bg-s-alert-soft text-s-alert' : 'bg-card text-brand-strong',
              )}
              style={{ left: `${d.x}%`, top: `${d.y}%` }}
            >
              <Icon className="size-7" aria-hidden />
            </button>
          );
        })}
        {!running ? (
          <div className="absolute inset-0 grid place-items-center p-4 text-center">
            <div>
              {left === 0 ? <p className="mb-2 text-xl font-extrabold">{t('catchDone', { n: score })}</p> : null}
              <Button
                onClick={() => {
                  scoreRef.current = 0;
                  setScore(0);
                  setLeft(ROUND_SECONDS);
                  setRunning(true);
                }}
              >
                {left === 0 ? t('again') : t('start')}
              </Button>
            </div>
          </div>
        ) : null}
      </div>
      <p className="mt-3 font-semibold tnum" role="status" aria-live="off">
        {t('catchScore', { n: score, s: left })}
        {record !== null ? <span className="ms-2 text-sm font-normal text-muted">{t('bestPoints', { n: record })}</span> : null}
      </p>
    </div>
  );
}
