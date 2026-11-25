import type { MetadataRoute } from 'next';

/** Staff can add the app to a phone or tablet home screen. */
export default function manifest(): MetadataRoute.Manifest {
  const name = process.env.NEXT_PUBLIC_PRODUCT_NAME ?? 'App';
  return {
    name,
    short_name: name,
    start_url: '/app',
    scope: '/',
    display: 'standalone',
    background_color: '#f3f6f5',
    theme_color: '#0b6e6e',
    icons: [
      { src: '/icons/192.png', sizes: '192x192', type: 'image/png' },
      { src: '/icons/512.png', sizes: '512x512', type: 'image/png' },
      { src: '/icons/maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
    ],
  };
}
