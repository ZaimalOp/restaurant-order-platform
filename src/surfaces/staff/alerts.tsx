'use client';

import { BellRing } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useCallback, useEffect, useRef, useState } from 'react';

import { Button, Pill } from '@/components/ui';

/**
 * Sound, vibration and wake lock. Browsers allow audio only after a tap, so "Start shift" unlocks it (§11.1).
 * Tones are made with Web Audio: nothing to download, and they work offline.
 */
let audio: AudioContext | null = null;

function beep(freq: number, at: number, length: number) {
  if (!audio) return;
  const o = audio.createOscillator();
  const g = audio.createGain();
  o.type = 'triangle';
  o.frequency.value = freq;
  g.gain.setValueAtTime(0.0001, audio.currentTime + at);
  g.gain.exponentialRampToValueAtTime(0.5, audio.currentTime + at + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + at + length);
  o.connect(g).connect(audio.destination);
  o.start(audio.currentTime + at);
  o.stop(audio.currentTime + at + length + 0.05);
}

export type AlertSound = 'ticket' | 'task' | 'urgent';
export function playAlert(kind: AlertSound) {
  if (kind === 'ticket') [880, 1175, 880, 1175].forEach((f, i) => beep(f, i * 0.18, 0.16));
  else if (kind === 'task') [660, 990].forEach((f, i) => beep(f, i * 0.2, 0.18));
  else [1320, 990, 1320, 990, 1320].forEach((f, i) => beep(f, i * 0.13, 0.12));
  navigator.vibrate?.(kind === 'urgent' ? [200, 80, 200, 80, 300] : [160, 80, 160]);
}

export function useShift({ fullscreen }: { fullscreen?: boolean } = {}) {
  const [on, setOn] = useState(false);
  const lock = useRef<WakeLockSentinel | null>(null);
  const request = useCallback(async () => {
    try {
      lock.current = (await navigator.wakeLock?.request('screen')) ?? null;
    } catch {
      // Some phones refuse while the battery is low; the shift still works.
    }
  }, []);
  const start = useCallback(async () => {
    audio ??= new AudioContext();
    await audio.resume();
    await request();
    if (fullscreen) await document.documentElement.requestFullscreen?.().catch(() => {});
    setOn(true);
    playAlert('task');
  }, [fullscreen, request]);
  useEffect(() => {
    if (!on) return;
    const again = () => document.visibilityState === 'visible' && void request();
    document.addEventListener('visibilitychange', again);
    return () => {
      document.removeEventListener('visibilitychange', again);
      void lock.current?.release().catch(() => {});
    };
  }, [on, request]);
  return { on, start };
}

export function StartShift({ shift, compact }: { shift: ReturnType<typeof useShift>; compact?: boolean }) {
  const t = useTranslations('staff');
  if (shift.on) {
    return (
      <Pill tone="ready" icon={BellRing}>
        {t('shiftOn')}
      </Pill>
    );
  }
  return (
    <div className="flex items-center gap-3">
      {compact ? null : <p className="hidden max-w-60 text-sm text-muted sm:block">{t('startShiftHint')}</p>}
      <Button icon={BellRing} onClick={shift.start} title={t('startShiftHint')}>
        {t('startShift')}
      </Button>
    </div>
  );
}

/** Plays when ids appear that were not there before; never on first load. */
export function useNewIds(ids: string[] | undefined, onNew: (fresh: string[]) => void) {
  const seen = useRef<Set<string> | null>(null);
  const cb = useRef(onNew);
  useEffect(() => {
    cb.current = onNew;
  });
  const key = ids?.join(',');
  useEffect(() => {
    if (!ids) return;
    const now = new Set(ids);
    if (seen.current) {
      const fresh = ids.filter((i) => !seen.current!.has(i));
      if (fresh.length) cb.current(fresh);
    }
    seen.current = now;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- compared by content
  }, [key]);
}

/** Seconds since a moment, ticking; the server's clock offset is applied so cheap tablets stay right. */
export function useNow(serverNow: string | undefined, everyMs = 1000): number {
  const [offset, setOffset] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const [seen, setSeen] = useState<string | undefined>();
  if (serverNow && serverNow !== seen) {
    setSeen(serverNow);
    setOffset(Date.parse(serverNow) - now);
  }
  useEffect(() => {
    const i = setInterval(() => setNow(Date.now()), everyMs);
    return () => clearInterval(i);
  }, [everyMs]);
  // Small differences are network time, not clock error.
  return now + (Math.abs(offset) > 5000 ? offset : 0);
}

export function clockText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  const m = Math.floor(s / 60);
  return m >= 60 ? `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}` : `${m}:${String(s % 60).padStart(2, '0')}`;
}
