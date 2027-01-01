'use client';

import { useEffect } from 'react';

import { schemeCss, type Scheme } from './color';

/**
 * A restaurant's look for the whole page while a screen is open (D-86, D-92): sheets and dialogs (drawn at the page
 * root) and the margins on a wide screen match too. It is a style element, so the first paint from the server is
 * right already. `css` is the rest of the look, built from fixed values by the config module.
 */
export function Look({ scheme, css = '' }: { scheme: Scheme | null; css?: string }) {
  const dark = scheme?.surface === 'dark';
  useEffect(() => {
    if (!dark) return;
    document.body.classList.add('kds');
    return () => document.body.classList.remove('kds');
  }, [dark]);
  return <style dangerouslySetInnerHTML={{ __html: `${scheme ? schemeCss(scheme) : ''}${css}` }} />;
}
