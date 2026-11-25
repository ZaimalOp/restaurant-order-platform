import type { MetadataRoute } from 'next';

import { siteUrl } from './_lib/site-meta';

export default function robots(): MetadataRoute.Robots {
  return { rules: { userAgent: '*', allow: ['/$', '/ur', '/privacy', '/terms'], disallow: ['/app', '/t/', '/r/', '/demo', '/platform', '/api/'] }, sitemap: `${siteUrl()}/sitemap.xml` };
}
