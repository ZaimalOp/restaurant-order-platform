import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { ImageResponse } from 'next/og';

import { marketingText } from '@/surfaces/marketing/site';

export const size = { width: 1200, height: 630 };
export const contentType = 'image/png';

/** The link preview (WhatsApp, Facebook, LinkedIn): the logo on the brand's night teal, with the three words. */
export default async function Image() {
  const t = await marketingText('en');
  const logo = `data:image/png;base64,${(await readFile(join(process.cwd(), 'public/brand/logo-light.png'))).toString('base64')}`;
  return new ImageResponse(
    <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'center', padding: 90, background: 'linear-gradient(150deg, #0a1f45 0%, #071733 60%, #14316e 100%)', color: '#fff' }}>
      <img src={logo} width={520} height={112} alt="" />
      <div style={{ display: 'flex', marginTop: 56, fontSize: 104, fontWeight: 800, lineHeight: 1.02, letterSpacing: -3 }}>
        {['hero.line1', 'hero.line2', 'hero.line3'].map((k, i) => (
          <span key={k} style={{ marginRight: 28, color: i === 2 ? '#3b8cff' : '#fff' }}>
            {t(k)}
          </span>
        ))}
      </div>
    </div>,
    size,
  );
}
