'use client';

import { useEffect, useMemo, useState } from 'react';

import { PREVIEW_TOKEN, type Menu, type State } from '../guest/api';
import { GuestApp } from '../guest/app';

/** What the Design page sends to its preview while the owner is still trying things. */
export type PreviewLook = Pick<State['restaurant'], 'name' | 'color' | 'accent' | 'surface' | 'logo' | 'cover' | 'design'>;
export type PreviewMessage = { type: 'look'; look: PreviewLook };
export type PreviewAnswer = { type: 'look-ready'; sample: boolean } | { type: 'look-language' };

export const tellDesignPage = (m: PreviewAnswer): void => window.parent.postMessage(m, window.location.origin);

/**
 * The guest app itself, in a frame on the Design page (D-92): the restaurant's own menu, wearing a look that is not
 * saved yet. It asks the server for nothing and sends nothing.
 */
export function LookPreview({ data, product, lang, dir }: { data: { state: State; menu: Menu; sample: boolean }; product: string; lang: string; dir: 'ltr' | 'rtl' }) {
  const [look, setLook] = useState<PreviewLook | null>(null);
  useEffect(() => {
    // The frame can show the other language while the page around it keeps its own.
    document.documentElement.lang = lang;
    document.documentElement.dir = dir;
    localStorage.removeItem(`cart:${PREVIEW_TOKEN}`);
    const onMessage = (e: MessageEvent<PreviewMessage>) => {
      if (e.origin === window.location.origin && e.source === window.parent && e.data?.type === 'look') setLook(e.data.look);
    };
    window.addEventListener('message', onMessage);
    tellDesignPage({ type: 'look-ready', sample: data.sample });
    return () => window.removeEventListener('message', onMessage);
  }, [data.sample, lang, dir]);
  const state = useMemo(() => (look ? { ...data.state, restaurant: { ...data.state.restaurant, ...look } } : data.state), [data.state, look]);
  return <GuestApp token={PREVIEW_TOKEN} initialState={state} initialMenu={data.menu} product={product} frame onLanguage={() => tellDesignPage({ type: 'look-language' })} />;
}
