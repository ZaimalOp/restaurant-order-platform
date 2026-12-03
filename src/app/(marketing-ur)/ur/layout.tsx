import '@fontsource-variable/bricolage-grotesque/wght.css';
import '@fontsource/noto-nastaliq-urdu/400.css';
import '@fontsource/noto-nastaliq-urdu/700.css';

import '@/surfaces/marketing/marketing.css';

import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';

import { Root } from '../../_lib/root';
import { siteMetadata } from '../../_lib/site-meta';

export const generateMetadata = (): Promise<Metadata> => siteMetadata('ur');
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#071a3a' };

export default function MarketingRoot({ children }: { children: ReactNode }) {
  return (
    <Root locale="ur" namespaces={[]}>
      {children}
    </Root>
  );
}
