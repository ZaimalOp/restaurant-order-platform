import { ImageResponse } from 'next/og';

import { marketingText, product } from '@/surfaces/marketing/site';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

export default async function Image() {
  const t = await marketingText('en');
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 90, background: '#075253', color: '#fff', fontSize: 130, fontWeight: 800, lineHeight: 1.02, letterSpacing: -4 }}>
      {['hero.line1', 'hero.line2', 'hero.line3'].map((k) => (
        <span key={k}>{t(k)}</span>
      ))}
      <span style={{ marginTop: 36, fontSize: 42, letterSpacing: 0, color: '#f2d493' }}>{product()}</span>
    </div>,
    size,
  );
}
