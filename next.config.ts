import type { NextConfig } from 'next';
import createNextIntlPlugin from 'next-intl/plugin';

const withNextIntl = createNextIntlPlugin('./src/core/i18n/request.ts');

const securityHeaders = [
  { key: 'X-Content-Type-Options', value: 'nosniff' },
  { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
  { key: 'Strict-Transport-Security', value: 'max-age=63072000; includeSubDomains' },
  { key: 'Cross-Origin-Opener-Policy', value: 'same-origin' },
];

const config: NextConfig = {
  reactStrictMode: true,
  poweredByHeader: false,
  devIndicators: false,
  serverExternalPackages: ['sharp', 'postgres', 'web-push', 'embedded-postgres'],
  // Second build directory lets e2e run without disturbing a running dev server.
  distDir: process.env.NEXT_DIST_DIR ?? '.next',
  // `pnpm check` type-checks on its own; small machines can skip the second pass inside the build.
  typescript: { ignoreBuildErrors: process.env.SKIP_BUILD_TYPECHECK === '1', tsconfigPath: process.env.NEXT_DIST_DIR ? 'tsconfig.e2e.json' : 'tsconfig.json' },
  // The demo reset runs on the server and reads the demo photos from disk.
  outputFileTracingIncludes: { '/api/demo/**': ['./src/pipeline/demo/photos/**'], '/api/platform/**': ['./src/pipeline/demo/photos/**'], '/opengraph-image': ['./public/brand/logo-light.png'] },
  experimental: { globalNotFound: true, ...(process.env.BUILD_CPUS ? { cpus: Number(process.env.BUILD_CPUS) } : {}) },
  async headers() {
    return [{ source: '/:path*', headers: securityHeaders }];
  },
};

export default withNextIntl(config);
