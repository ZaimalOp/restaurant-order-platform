'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import { Segmented, TextField } from '@/components/ui';
import { toast } from '@/components/ui/toast';
import { callApi, useErrorText, useStaffApi } from '@/core/client/api';
import type { StaffOpName } from '@/core/client/types';
import { formatDay } from '@/core/i18n/dates';
import { useRegion, useToday } from '@/core/region/client';
import { addDays } from '@/core/time';
import { monthRange, prevMonth, type PayWay } from '@/modules/expenses/client';

/** How something was paid, with the mobile wallets people know in this country. */
export function usePayWay(): (way: PayWay) => string {
  const t = useTranslations('office.payWay');
  const { country } = useRegion();
  return (way) => t(way, { country });
}

/** Every back-office change refreshes these screens. */
export const OFFICE_QUERIES: StaffOpName[] = [
  'office.summary',
  'expenses.list',
  'suppliers.list',
  'purchases.list',
  'stock.overview',
  'stock.ledger',
  'suppliers.statement',
];

export type Preset = 'month' | 'last' | '30' | 'custom';

/** A date range picker for the back office: this month, last month, the last 30 days or any two days. */
export function usePeriod(initial: Preset = 'month') {
  const t = useTranslations('office');
  const locale = useLocale();
  const today = useToday();
  const [preset, setPreset] = useState<Preset>(initial);
  const [custom, setCustom] = useState({ from: addDays(today, -13), to: today });
  const month = today.slice(0, 7);
  const range =
    preset === 'month'
      ? { from: monthRange(month).from, to: today }
      : preset === 'last'
        ? monthRange(prevMonth(month))
        : preset === '30'
          ? { from: addDays(today, -29), to: today }
          : custom;
  const valid = range.from <= range.to;
  const picker = (
    <div className="mb-5 flex flex-wrap items-end gap-3">
      <Segmented
        label={t('period')}
        value={preset}
        onChange={setPreset}
        className="w-full max-w-lg"
        options={[
          { value: 'month', label: t('thisMonth') },
          { value: 'last', label: t('lastMonth') },
          { value: '30', label: t('last30') },
          { value: 'custom', label: t('custom') },
        ]}
      />
      {preset === 'custom' ? (
        <>
          <TextField
            label={t('from')}
            type="date"
            value={custom.from}
            max={today}
            onChange={(e) => setCustom({ ...custom, from: e.target.value })}
            className="w-44"
          />
          <TextField
            label={t('to')}
            type="date"
            value={custom.to}
            max={today}
            onChange={(e) => setCustom({ ...custom, to: e.target.value })}
            className="w-44"
          />
        </>
      ) : (
        <p className="pb-2 text-sm text-muted">
          {t('rangeIs', { from: formatDay(range.from, locale), to: formatDay(range.to, locale) })}
        </p>
      )}
    </div>
  );
  return { range, valid, picker, preset, isMonth: preset === 'month' || preset === 'last' };
}

/** A fresh key for one submit, so a double tap never records twice (D-68). */
export const freshKey = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/** Downloads a CSV the server made. */
export function useCsv() {
  const api = useStaffApi();
  const errText = useErrorText();
  return async (op: string, input: unknown, file: string) => {
    try {
      const r = await callApi<{ csv: string }>(api.transport, op, 'query', input);
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([`﻿${r.csv}`], { type: 'text/csv;charset=utf-8' }));
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 10_000);
    } catch (e) {
      toast(errText(e), 'error');
    }
  };
}

/** Stock is kept in grams, millilitres or pieces; people think in kilos and litres. */
export function useQty() {
  const t = useTranslations('office');
  return (n: number, unit: string) => {
    const neg = n < 0;
    const a = Math.abs(n);
    const s =
      unit === 'pc'
        ? t('qty.pc', { n: a.toLocaleString('en-PK') })
        : a >= 1000
          ? t(`qty.big.${unit}`, { n: (a / 1000).toLocaleString('en-PK', { maximumFractionDigits: 3 }) })
          : t(`qty.small.${unit}`, { n: a.toLocaleString('en-PK') });
    return neg ? `−${s}` : s;
  };
}

/** Quantity typed in kilos, litres or pieces; the value is in base units (g, ml, pcs). */
export function QtyField({
  label,
  unit,
  value,
  onValue,
  hint,
  className,
}: {
  label: string;
  unit: string;
  value: number | null;
  onValue: (n: number | null) => void;
  hint?: string;
  className?: string;
}) {
  const t = useTranslations('office');
  const big = unit !== 'pc';
  const [text, setText] = useState(value === null ? '' : big ? String(value / 1000) : String(value));
  return (
    <TextField
      label={`${label} (${t(`qty.unit.${unit}`)})`}
      hint={hint}
      inputMode="decimal"
      className={className}
      value={text}
      onChange={(e) => {
        const v = e.target.value
          .replace(/[^\d.]/g, '')
          .replace(/(\..*)\./g, '$1')
          .slice(0, 12);
        setText(v);
        const n = Number(v);
        onValue(v === '' || !Number.isFinite(n) ? null : Math.round(big ? n * 1000 : n));
      }}
    />
  );
}

/** Opens a receipt photo from private storage: a fresh five-minute link each time (D-69). */
export function useOpenReceipt() {
  const api = useStaffApi();
  const errText = useErrorText();
  return async (op: 'expenses.receipt' | 'purchases.receipt', id: string) => {
    // Opened first, inside the click, so a phone does not block it as a pop-up.
    const w = window.open('', '_blank');
    if (w) w.opener = null;
    try {
      const r = await callApi<{ url: string }>(api.transport, op, 'query', { id });
      // Local storage gives a relative link; a blank pop-up cannot resolve one, so make it absolute.
      const url = new URL(r.url, window.location.origin).toString();
      if (w) w.location.href = url;
      else window.location.href = url;
    } catch (e) {
      w?.close();
      toast(errText(e), 'error');
    }
  };
}
