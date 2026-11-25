/** Injectable clock plus business-day maths (§3.10). Safe in the browser. */
let override: (() => Date) | undefined;

export const clock = {
  now: (): Date => (override ? override() : new Date()),
  /** Tests only. */
  set(at: Date | undefined): void {
    override = at ? () => new Date(at) : undefined;
  },
  /** Tests only. */
  advance(ms: number): void {
    clock.set(new Date(clock.now().getTime() + ms));
  },
};

export type Weekday = 'sun' | 'mon' | 'tue' | 'wed' | 'thu' | 'fri' | 'sat';
export interface LocalParts {
  date: string; // YYYY-MM-DD
  time: string; // HH:MM
  minutes: number; // since local midnight
  weekday: Weekday;
}

const cache = new Map<string, Intl.DateTimeFormat>();
function formatter(timeZone: string): Intl.DateTimeFormat {
  let f = cache.get(timeZone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      weekday: 'short',
      hourCycle: 'h23',
    });
    cache.set(timeZone, f);
  }
  return f;
}

export function localParts(at: Date, timeZone: string): LocalParts {
  const p = Object.fromEntries(
    formatter(timeZone)
      .formatToParts(at)
      .map((x) => [x.type, x.value]),
  );
  const hour = Number(p.hour) % 24;
  const minute = Number(p.minute);
  return {
    date: `${p.year}-${p.month}-${p.day}`,
    time: `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`,
    minutes: hour * 60 + minute,
    weekday: p.weekday.toLowerCase().slice(0, 3) as Weekday,
  };
}

export function hhmmToMinutes(v: string): number {
  const [h, m] = v.split(':').map(Number);
  return h * 60 + m;
}

export function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** The branch's business date: 01:30 with a 05:00 start belongs to the previous day. */
export function businessDate(at: Date, startsAt: string, timeZone: string): string {
  const p = localParts(at, timeZone);
  return p.minutes < hhmmToMinutes(startsAt) ? addDays(p.date, -1) : p.date;
}

/** UTC instant at which a business date begins. */
export function businessDayStart(date: string, startsAt: string, timeZone: string): Date {
  const wanted = Date.parse(`${date}T${startsAt}:00Z`);
  const guess = new Date(wanted);
  const seen = localParts(guess, timeZone);
  const got = Date.parse(`${seen.date}T${seen.time}:00Z`);
  return new Date(guess.getTime() + (wanted - got));
}

export function businessDayRange(date: string, startsAt: string, timeZone: string): { from: Date; to: Date } {
  return { from: businessDayStart(date, startsAt, timeZone), to: businessDayStart(addDays(date, 1), startsAt, timeZone) };
}

/** Is `at` inside one of the weekday's opening windows? Windows may run past midnight. No hours = always open. */
export function isOpenAt(hours: Record<string, { open: string; close: string }[]> | undefined, at: Date, timeZone: string): boolean {
  if (!hours || Object.keys(hours).length === 0) return true;
  const p = localParts(at, timeZone);
  const order: Weekday[] = ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'];
  const yesterday = order[(order.indexOf(p.weekday) + 6) % 7];
  for (const w of hours[p.weekday] ?? []) {
    const o = hhmmToMinutes(w.open);
    const c = hhmmToMinutes(w.close);
    if (c > o ? p.minutes >= o && p.minutes < c : p.minutes >= o) return true;
  }
  for (const w of hours[yesterday] ?? []) {
    const o = hhmmToMinutes(w.open);
    const c = hhmmToMinutes(w.close);
    if (c <= o && p.minutes < c) return true;
  }
  return false;
}
