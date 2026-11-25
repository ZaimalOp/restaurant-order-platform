import type { MetadataRoute } from 'next';

import { siteUrl } from './_lib/site-meta';

export default function sitemap(): MetadataRoute.Sitemap {
  return ['', '/ur', '/privacy', '/terms', '/ur/privacy', '/ur/terms'].map((p) => ({ url: `${siteUrl()}${p}` }));
}
