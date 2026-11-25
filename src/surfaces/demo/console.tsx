'use client';

import { KeyRound, Maximize2, Minimize2, Play, QrCode, RefreshCw, RotateCcw, Square } from 'lucide-react';
import { useTranslations } from 'next-intl';
import { useEffect, useRef, useState, type ReactNode } from 'react';

import { LanguageToggle } from '@/components/language';
import { Button, Card, cn, ConfirmDialog, ErrorNote, IconButton, Modal, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { QrImage } from '../admin/tables';
import { TileWall } from '../marketing/tile-wall';

async function call<T>(action: string, body: unknown = {}): Promise<T> {
  const res = await fetch(`/api/demo/${action}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const json = (await res.json().catch(() => null)) as { data?: T; error?: { code: string } } | null;
  if (!res.ok || !json || json.error) throw new Error(json?.error?.code ?? 'INTERNAL');
  return json.data as T;
}

export function DemoGate({ product }: { product: string }) {
  const t = useTranslations('demo');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [wrong, setWrong] = useState(false);
  return (
    <main className="relative isolate grid min-h-dvh place-items-center bg-[#03272c] px-4">
      <div aria-hidden className="absolute inset-0 -z-10 overflow-hidden">
        <TileWall paused={false} />
        <span className="absolute inset-0 bg-[radial-gradient(closest-side,rgb(3_34_38/0.72),rgb(3_34_38/0.1))]" />
      </div>
      <Card className="enter-pop w-full max-w-md rounded-[2rem] border-transparent p-7 shadow-lift-3">
        <p className="text-sm font-semibold text-muted">{product}</p>
        <h1 className="mb-1 font-display text-3xl font-extrabold tracking-tight">{t('codeTitle')}</h1>
        <p className="mb-5 text-muted">{t('codeHint')}</p>
        <form
          className="space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setWrong(false);
            try {
              await call('unlock', { code });
              window.location.reload();
            } catch {
              setWrong(true);
              setBusy(false);
            }
          }}
        >
          <TextField label={t('code')} type="password" autoComplete="off" dir="ltr" value={code} onChange={(e) => setCode(e.target.value)} />
          {wrong ? <ErrorNote message={t('wrong')} /> : null}
          <Button type="submit" size="lg" className="w-full" busy={busy} disabled={!code}>
            {t('enter')}
          </Button>
        </form>
      </Card>
    </main>
  );
}

export interface DemoData {
  /** Wi-Fi address of this computer, when the demo runs locally. */
  lan: string | null;
  product: string;
  qrPath: string;
  orgSlug: string;
  password: string;
  people: { username: string; name: string }[];
}
type PaneKey = 'guest' | 'waiter' | 'kitchen' | 'cashier';
/** The inner width each screen is designed for; the pane scales it to fit. */
const PANES: { key: PaneKey; width: number; phone: boolean }[] = [
  { key: 'guest', width: 390, phone: true },
  { key: 'waiter', width: 390, phone: true },
  { key: 'kitchen', width: 1100, phone: false },
  { key: 'cashier', width: 1100, phone: false },
];
const TICK_MS = 4000;
const TICKS = 90;

export function DemoConsole({ data }: { data: DemoData }) {
  const t = useTranslations('demo');
  const [full, setFull] = useState<PaneKey | null>(null);
  const [version, setVersion] = useState(0);
  const [qr, setQr] = useState(false);
  const [logins, setLogins] = useState(false);
  const [ask, setAsk] = useState(false);
  const [resetting, setResetting] = useState(false);
  const sim = useSimulation();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setFull(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  return (
    <div className="tile flex h-dvh flex-col text-ink">
      <header className="flex flex-wrap items-center gap-2 border-b border-line bg-card px-3 py-2">
        <p className="me-auto font-bold">
          {data.product} <span className="font-normal text-muted">{t('title')}</span>
        </p>
        <Button icon={QrCode} onClick={() => setQr(true)}>
          {t('scan')}
        </Button>
        {sim.on ? (
          <Button variant="secondary" icon={Square} onClick={sim.stop}>
            {t('stop')} <span className="text-sm font-normal text-muted tnum">{t('running', { open: sim.open })}</span>
          </Button>
        ) : (
          <Button variant="secondary" icon={Play} onClick={sim.start}>
            {t('simulate')}
          </Button>
        )}
        <Button variant="secondary" icon={RotateCcw} busy={resetting} onClick={() => setAsk(true)}>
          {resetting ? t('resetting') : t('reset')}
        </Button>
        <IconButton label={t('logins')} icon={KeyRound} onClick={() => setLogins(true)} />
        <LanguageToggle />
      </header>

      <div className="min-h-0 flex-1 overflow-auto p-2">
        <div className="grid min-h-full gap-2 md:grid-cols-2 xl:h-full xl:grid-cols-[minmax(15rem,21rem)_minmax(15rem,21rem)_1fr] xl:grid-rows-2">
          {PANES.map((p) => (
            <Pane key={p.key} pane={p} full={full === p.key} hidden={full !== null && full !== p.key} version={version} onFull={() => setFull(full === p.key ? null : p.key)} className={cn(p.phone ? 'xl:row-span-2' : 'xl:col-start-3', p.key === 'kitchen' && 'xl:row-start-1', p.key === 'cashier' && 'xl:row-start-2')} />
          ))}
        </div>
      </div>

      <BigQr open={qr} onOpenChange={setQr} path={data.qrPath} lan={data.lan} />
      <Modal open={logins} onOpenChange={setLogins} title={t('logins')} hint={t('loginsHint')}>
        <dl className="mb-4 grid grid-cols-2 gap-2">
          <dt className="text-muted">{t('restaurantCode')}</dt>
          <dd className="font-bold" dir="ltr">
            {data.orgSlug}
          </dd>
          <dt className="text-muted">{t('password')}</dt>
          <dd className="font-bold" dir="ltr">
            {data.password}
          </dd>
        </dl>
        <ul className="divide-y divide-line">
          {data.people.map((p) => (
            <li key={p.username} className="flex justify-between gap-3 py-1.5">
              <span>{p.name}</span>
              <code dir="ltr">{p.username}</code>
            </li>
          ))}
        </ul>
      </Modal>
      <ConfirmDialog
        open={ask}
        onOpenChange={setAsk}
        title={t('resetAsk')}
        body={t('resetBody')}
        confirmLabel={t('reset')}
        danger
        onConfirm={async () => {
          setAsk(false);
          sim.stop();
          setResetting(true);
          try {
            await call('reset');
            toast(t('resetDone'));
          } catch {
            toast(t('failed'), 'error');
          }
          setResetting(false);
          setVersion((v) => v + 1);
        }}
      />
    </div>
  );
}

/** Drives the café for a few minutes, one small step at a time, until stopped. */
function useSimulation() {
  const t = useTranslations('demo');
  const [on, setOn] = useState(false);
  const [open, setOpen] = useState(0);
  useEffect(() => {
    if (!on) return;
    let left = TICKS;
    let failures = 0;
    let timer: ReturnType<typeof setTimeout>;
    let stopped = false;
    const step = async () => {
      try {
        const r = await call<{ open: number }>('simulate');
        failures = 0;
        if (!stopped) setOpen(r.open);
      } catch {
        if (++failures >= 3 && !stopped) {
          toast(t('failed'), 'error');
          setOn(false);
          return;
        }
      }
      if (stopped) return;
      if (--left <= 0) setOn(false);
      else timer = setTimeout(step, TICK_MS);
    };
    timer = setTimeout(step, 0);
    return () => {
      stopped = true;
      clearTimeout(timer);
    };
  }, [on, t]);
  return { on, open, start: () => setOn(true), stop: () => setOn(false) };
}

function Pane({ pane, full, hidden, version, onFull, className }: { pane: (typeof PANES)[number]; full: boolean; hidden: boolean; version: number; onFull: () => void; className?: string }) {
  const t = useTranslations('demo');
  const name = t(`panes.${pane.key}`);
  const [reloads, setReloads] = useState(0);
  return (
    <section aria-label={name} className={cn('enter-pop flex min-h-[24rem] flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-lift-3', full ? 'fixed inset-0 z-40 rounded-none' : className, hidden && 'invisible')}>
      <div className="flex items-center gap-1 border-b border-line ps-3">
        <h2 className="flex-1 truncate text-sm font-bold">{name}</h2>
        <IconButton label={t('reload', { name })} icon={RefreshCw} className="size-9" onClick={() => setReloads(reloads + 1)} />
        <IconButton label={full ? t('collapse') : t('expand', { name })} icon={full ? Minimize2 : Maximize2} className="size-9" onClick={onFull} />
      </div>
      <Scaled width={pane.width} phone={pane.phone} full={full}>
        <iframe key={`${version}-${reloads}`} src={`/demo/pane/${pane.key}`} title={name} className="size-full border-0 bg-paper" allow="fullscreen; autoplay; screen-wake-lock" />
      </Scaled>
    </section>
  );
}

/** Shows a page at its designed width, scaled into whatever space the pane has. */
function Scaled({ width, phone, full, children }: { width: number; phone: boolean; full: boolean; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const o = new ResizeObserver(([e]) => setBox({ w: e.contentRect.width, h: e.contentRect.height }));
    o.observe(el);
    return () => o.disconnect();
  }, []);
  const cap = phone ? (full ? 1.1 : 1) : 1;
  const scale = box.w ? Math.min(cap, box.w / width) : 1;
  const inner = phone ? width : Math.max(width, box.w / scale);
  return (
    <div ref={ref} dir="ltr" className={cn('relative min-h-0 flex-1 overflow-hidden', phone && 'bg-sunk')}>
      {box.w ? (
        <div className="absolute top-0 origin-top-left" style={{ width: inner, height: box.h / scale, transform: `scale(${scale})`, left: Math.max(0, (box.w - inner * scale) / 2) }}>
          {children}
        </div>
      ) : null}
    </div>
  );
}

const ADDRESS_KEY = 'demo-phone-address';

function BigQr({ open, onOpenChange, path, lan }: { open: boolean; onOpenChange: (o: boolean) => void; path: string; lan: string | null }) {
  const t = useTranslations('demo');
  const [address, setAddress] = useState(() => {
    if (typeof window === 'undefined') return '';
    const here = /localhost|127.0.0.1/.test(window.location.host) && lan ? lan : window.location.origin;
    try {
      return window.localStorage.getItem(ADDRESS_KEY) ?? here;
    } catch {
      return here;
    }
  });
  const local = /localhost|127\.0\.0\.1/.test(address);
  const base = /^https?:\/\/[^/\s]+/.exec(address.trim())?.[0] ?? '';
  return (
    <Modal open={open} onOpenChange={onOpenChange} title={t('scanTitle')} className="max-w-2xl">
      <div className="flex flex-col items-center gap-4 text-center">
        {base ? <QrImage text={`${base}${path}`} alt={t('scan')} className="enter-pop size-[min(60vh,28rem)] rounded-2xl bg-white p-3 shadow-lift-2" /> : null}
        <p className="text-lg">{t('scanHint')}</p>
        <TextField
          label={t('address')}
          hint={local ? t('addressHint') : undefined}
          dir="ltr"
          className="w-full max-w-md text-start"
          value={address}
          onChange={(e) => {
            setAddress(e.target.value);
            try {
              window.localStorage.setItem(ADDRESS_KEY, e.target.value);
            } catch {
              // Private mode: the address simply is not remembered.
            }
          }}
        />
      </div>
    </Modal>
  );
}
