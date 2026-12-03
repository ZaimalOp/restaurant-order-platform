'use client';

import { useEffect } from 'react';

import { schemeVars, type Scheme } from './color';

/**
 * Puts a restaurant's scheme (D-86) on the whole page while a screen is open: on `<html>`, so sheets and dialogs
 * (drawn at the page root) and the margins on a wide screen match too. Undone when the screen closes.
 */
export function usePageScheme(scheme: Scheme | null): void {
  const key = scheme ? `${scheme.color}|${scheme.accent ?? ''}|${scheme.surface ?? 'light'}` : '';
  useEffect(() => {
    if (!scheme) return;
    const { style, className } = schemeVars(scheme);
    const root = document.documentElement;
    for (const [k, v] of Object.entries(style)) root.style.setProperty(k, v);
    if (className) document.body.classList.add(className);
    return () => {
      for (const k of Object.keys(style)) root.style.removeProperty(k);
      if (className) document.body.classList.remove(className);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the key holds every part of the scheme
  }, [key]);
}
