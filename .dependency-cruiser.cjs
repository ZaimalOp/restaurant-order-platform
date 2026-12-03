/**
 * Module boundary rules (masterplan §3.4). Root is configurable so the planted
 * violation in tests/fixtures/boundary-violation is checked with the same rules.
 */
const R = process.env.BOUNDARY_ROOT || 'src';
// §3.4 read order with `platform` added on the left (D-10).
const ORDER = [
  'platform',
  'identity',
  'config',
  'menu',
  'floor',
  'session',
  'ordering',
  'kitchen',
  'service',
  'billing',
  'payments',
];
const EXTRA = {
  ai: ['platform', 'config', 'menu'],
  loyalty: ['platform', 'config'],
  inventory: ['platform', 'config'],
  expenses: ['platform', 'config'],
  people: ['platform', 'identity', 'config'],
  safety: ['platform', 'config'],
  analytics: ORDER.concat(['ai', 'loyalty', 'inventory', 'expenses']),
  audit: [],
  notifications: [],
};
const readable = (m) => (m in EXTRA ? EXTRA[m] : ORDER.slice(0, ORDER.indexOf(m)));

const orderRules = [...ORDER, ...Object.keys(EXTRA)].map((m) => ({
  name: `module-order-${m}`,
  comment: `${m} may read only: ${readable(m).join(', ') || 'nothing'}`,
  severity: 'error',
  from: { path: `^${R}/modules/${m}/`, pathNot: '__tests__' },
  to: { path: `^${R}/modules/`, pathNot: `^${R}/modules/(${[m, ...readable(m)].join('|')})/` },
}));

// Two lists inside these folders are plain data and browser-safe: role keys and flag keys.
const SERVER_CORE = `^${R}/core/(db|auth/(?!permissions[.]ts)|outbox|audit|storage|ratelimit|flags/(?!keys[.]ts)|env|tenant)`;

module.exports = {
  forbidden: [
    {
      name: 'module-public-api-only',
      comment: 'Other code imports a module only through index.ts (server) or client.ts (browser-safe).',
      severity: 'error',
      from: { path: `^${R}/modules/([^/]+)/` },
      to: {
        path: `^${R}/modules/([^/]+)/`,
        pathNot: [`^${R}/modules/$1/`, `^${R}/modules/[^/]+/(index|client)[.]ts$`],
      },
    },
    {
      name: 'outside-public-api-only',
      severity: 'error',
      from: { path: `^${R}/`, pathNot: `^${R}/modules/` },
      to: { path: `^${R}/modules/[^/]+/`, pathNot: `^${R}/modules/[^/]+/(index|client)[.]ts$` },
    },
    ...orderRules,
    {
      name: 'core-imports-no-module',
      severity: 'error',
      from: { path: `^${R}/core/` },
      to: { path: `^${R}/(modules|pipeline|app|surfaces|components|bootstrap)` },
    },
    {
      name: 'modules-never-import-pipeline',
      severity: 'error',
      from: { path: `^${R}/modules/` },
      to: { path: `^${R}/(pipeline|app|surfaces|bootstrap)` },
    },
    {
      name: 'pipeline-never-imports-app',
      severity: 'error',
      from: { path: `^${R}/pipeline/` },
      to: { path: `^${R}/(app|surfaces|components)` },
    },
    {
      name: 'surfaces-stay-in-the-browser',
      comment: 'Client screens use client.ts entry points, core/client and components only.',
      severity: 'error',
      from: { path: `^${R}/(surfaces|components)/` },
      to: {
        path: [`^${R}/modules/[^/]+/index[.]ts$`, `^${R}/(pipeline|bootstrap)`, SERVER_CORE],
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'guest-has-no-staff-code',
      severity: 'error',
      from: { path: `^${R}/surfaces/guest/` },
      to: { path: `^${R}/surfaces/(kitchen|waiter|cashier|floor|admin|platform|demo|staff)/` },
    },
    {
      name: 'client-entry-has-no-server-code',
      severity: 'error',
      from: { path: `^${R}/modules/[^/]+/client[.]ts$` },
      to: {
        path: [SERVER_CORE, `^${R}/modules/[^/]+/(repo|service|schema|handlers)[.]ts$`],
        dependencyTypesNot: ['type-only'],
      },
    },
    {
      name: 'no-circular',
      severity: 'error',
      from: {},
      to: { circular: true, viaOnly: { dependencyTypesNot: ['type-only'] } },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    tsConfig: { fileName: 'tsconfig.json' },
    enhancedResolveOptions: { extensions: ['.ts', '.tsx', '.js', '.mjs', '.json'] },
  },
};
