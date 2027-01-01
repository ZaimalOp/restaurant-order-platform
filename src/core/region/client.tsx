'use client';

import { useLocale } from 'next-intl';
import { createContext, useContext, useMemo, type ReactNode } from 'react';

import { formatDate, formatDateTime, formatTime } from '../i18n/dates';
import { briefMoney, currencyLabel, formatPaisa, roundish } from '../money';
import { localParts } from '../time';
import type { Region } from './index';

const RegionContext = createContext<Region | null>(null);

/** Put around everything that belongs to one restaurant: its screens then write its money and its branch's time (D-89). */
export function RegionProvider({ region, children }: { region: Region; children: ReactNode }) {
  const { country, currency, timeZone } = region;
  const value = useMemo(() => ({ country, currency, timeZone }), [country, currency, timeZone]);
  return <RegionContext.Provider value={value}>{children}</RegionContext.Provider>;
}

/** Never guesses: a screen without a region would show one country's money to another. */
export function useRegion(): Region {
  const r = useContext(RegionContext);
  if (!r) throw new Error('This component needs a RegionProvider');
  return r;
}

/** Writes an amount in the restaurant's currency. */
export function useMoney(): (paisa: number) => string {
  const { currency } = useRegion();
  const locale = useLocale();
  return useMemo(() => (paisa: number) => formatPaisa(paisa, locale, currency), [locale, currency]);
}

/** The same for averages and estimates: whole rupees and dirhams, pounds and dollars with their pence. */
export function useRoundMoney(): (paisa: number) => string {
  const { currency } = useRegion();
  const locale = useLocale();
  return useMemo(() => (paisa: number) => formatPaisa(roundish(paisa, currency), locale, currency), [locale, currency]);
}

/** A round amount in a sentence or a label: "£5", "Rs 1,000". */
export function useBriefMoney(): (paisa: number) => string {
  const { currency } = useRegion();
  const locale = useLocale();
  return useMemo(() => (paisa: number) => briefMoney(paisa, locale, currency), [locale, currency]);
}

/** The currency for the label of a field where money is typed: "Price (£)". */
export const useCurrencyLabel = (): string => currencyLabel(useRegion().currency, useLocale());

/** Today's calendar date in the branch's own time zone, as yyyy-mm-dd. */
export const useToday = (): string => localParts(new Date(), useRegion().timeZone).date;

type When = string | number | Date;

/** Writes moments in the branch's own time zone. */
export function useDates(): { time: (v: When) => string; date: (v: When) => string; dateTime: (v: When) => string } {
  const { timeZone } = useRegion();
  const locale = useLocale();
  return useMemo(
    () => ({
      time: (v) => formatTime(v, locale, timeZone),
      date: (v) => formatDate(v, locale, timeZone),
      dateTime: (v) => formatDateTime(v, locale, timeZone),
    }),
    [locale, timeZone],
  );
}
