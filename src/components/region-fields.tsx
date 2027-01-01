'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useSyncExternalStore } from 'react';

import { COUNTRIES, COUNTRY_CODES, isCountry, mainTimeZone, zoneCity, type CountryCode } from '@/core/region';
import { CURRENCIES } from '@/core/money';
import { Field, Select } from './ui';

/** Where a restaurant is: its country, and the time zone of the branch being set up (D-89). */
export interface Place {
  country: CountryCode;
  timeZone: string;
}

const never = () => () => {};
const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** The country and time zone this device is set to, where we serve that country; `fallback` otherwise. */
export function usePlaceHere(fallback: CountryCode): Place {
  const zone = useSyncExternalStore(never, ownZone, () => '');
  const country = COUNTRY_CODES.find((c) => COUNTRIES[c].timeZones.includes(zone));
  return country ? { country, timeZone: zone } : { country: fallback, timeZone: mainTimeZone(fallback) };
}

/** Choosing a country moves the time zone with it; the time zone is asked only where the country has several. */
export function PlaceFields({ value, onChange, className }: { value: Place; onChange: (p: Place) => void; className?: string }) {
  const t = useTranslations('staff.region');
  const locale = useLocale();
  const { currency } = COUNTRIES[value.country];
  const { symbol } = CURRENCIES[currency];
  const countries = COUNTRY_CODES.map((c) => [c, t(`country.${c}`)] as const).sort((a, b) => a[1].localeCompare(b[1], locale));
  return (
    <>
      <Field label={t('countryLabel')} hint={t('currencyHint', { currency: symbol === currency ? currency : `${currency} ${symbol}` })} className={className}>
        {(p) => (
          <Select {...p} value={value.country} onChange={(e) => isCountry(e.target.value) && onChange({ country: e.target.value, timeZone: mainTimeZone(e.target.value) })}>
            {countries.map(([code, name]) => (
              <option key={code} value={code}>
                {name}
              </option>
            ))}
          </Select>
        )}
      </Field>
      {COUNTRIES[value.country].timeZones.length > 1 ? (
        <ZoneField country={value.country} label={t('zoneLabel')} hint={t('zoneHint')} value={value.timeZone} onChange={(timeZone) => onChange({ ...value, timeZone })} className={className} />
      ) : null}
    </>
  );
}

/** One of the country's time zones, by city. A zone chosen earlier that is not on the list stays selectable. */
export function ZoneField({ country, label, hint, value, onChange, className }: { country: CountryCode; label: string; hint?: string; value: string; onChange: (timeZone: string) => void; className?: string }) {
  const t = useTranslations('staff.region');
  const own: readonly string[] = COUNTRIES[country].timeZones;
  const zones = own.includes(value) ? own : [...own, value];
  return (
    <Field label={label} hint={hint} className={className}>
      {(p) => (
        <Select {...p} value={value} onChange={(e) => onChange(e.target.value)}>
          {zones.map((z) => {
            const key = `zone.${z.replaceAll('/', '_')}` as never;
            return (
              <option key={z} value={z}>
                {t.has(key) ? t(key) : zoneCity(z)}
              </option>
            );
          })}
        </Select>
      )}
    </Field>
  );
}
