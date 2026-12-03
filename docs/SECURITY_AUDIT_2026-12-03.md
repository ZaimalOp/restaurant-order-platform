# Pre-deploy security audit, 2026-12-03

20-point checklist against the whole codebase and the live database. Fixes below were made the same day; `pnpm check` passed (109 unit, 128 integration, 197 isolation tests), the golden path end-to-end test passed, and `pnpm audit` reports no known vulnerabilities.

## Findings

| # | Severity | Where | Risk | Status |
|---|---|---|---|---|
| F1 | High | `src/core/auth/provider.ts:113` | Supabase session cookies (access and 30-day refresh token) were set with the library's defaults, which are readable by browser JavaScript. Any XSS bug would let an attacker steal a staff session for weeks. | Fixed: cookies forced `HttpOnly; Secure; SameSite=Lax`. Live updates now get only a short-lived access token from `me.realtime` (`provider.ts:171`, `src/core/client/realtime.tsx`), renewed a minute before it expires. |
| F2 | Medium | Restaurant accounts | No second factor for owners and managers, who see money, payroll and guests' contact details. (The founder console already requires TOTP in production, `src/core/auth/mfa.ts:25`.) | Fixed (D-83): optional two-step login (authenticator app) for every staff account. |
| F3 | Medium | Vercel project settings | Seven server secrets are stored as "Encrypted" rather than "Sensitive", so anyone with read access to the project's settings can read them (Vercel flags them `readable-secret`). | Founder: re-add `DATABASE_URL`, `DIRECT_DATABASE_URL`, `SUPABASE_SECRET_KEY`, `GUEST_COOKIE_SECRET`, `CRON_SECRET`, `PAYMENT_MOCK_SECRET`, `VAPID_PRIVATE_KEY` as type Sensitive (same values), then redeploy. |
| F4 | Medium | `src/app/api/_ops/staff/management.ts:694` | A real restaurant given the online-payment feature could pick the demo payment provider (rule 7 integrity). | Fixed: the demo provider is refused for any restaurant that is not the demo. |
| F5 | Low | `src/modules/payments/providers-pk.ts:176` | Easypaisa verification followed redirects, so a redirect from an allowed host could lead the server elsewhere (SSRF). | Fixed: `redirect: 'error'`. |
| F6 | Low | `src/app/api/guest/[token]/[op]/route.ts:32` | Guest reads (menu, state) had no rate limit. | Fixed: 120 a minute per phone (device cookie, not IP, since a café shares one Wi-Fi). |
| F7 | Low | `src/core/env/index.ts:24` | Cookie-signing and cron secrets accepted 16 characters. Live values are 43 (256 bits). | Fixed: minimum 32. |
| F8 | Low | `src/core/auth/passwords.ts:12` | PINs and local-mode passwords used scrypt with Node's defaults (N=16384). | Fixed: new hashes use N=32768, r=8 (`s2`); old `s1` hashes still verify. |
| F9 | Low (dev only) | `pnpm-workspace.yaml` | Development tools pulled `cross-spawn` <7.1 (critical, Windows command injection) and `esbuild` <=0.24.2 (moderate, dev-server). Neither ships to production. | Fixed with overrides; `pnpm audit`: none. |

## Checks that pass

1. **SQL injection:** every query is Drizzle or a tagged `sql` template with bound parameters. The two `sql.raw` uses take compile-time constants only (`src/core/db/columns.ts:23`, `src/modules/ordering/service.ts:218`).
2. **XSS:** no `dangerouslySetInnerHTML` anywhere; React escapes output. The only user-set link (review link) must be `https://` (`src/modules/config/domain/branchConfig.ts`, `feedback.reviewUrl`).
3. **CSRF:** every cookie-authenticated command checks `Sec-Fetch-Site` and `Origin` (`src/app/api/_lib/http.ts:96`), used by the staff, guest, auth, platform and demo routes. Demo panes authenticate with a header token, not a cookie (`http.ts:58`).
4. **File uploads:** allowed types are listed (`management.ts:157`). The storage bucket caps size and type (`scripts/cloud-setup.ts:91`). Every file is decoded and re-encoded from its bytes before use, with location data stripped (`src/core/storage/images.ts:12`). Private files are only served through 5-minute signed links.
5. **SSRF:** the server fetches only fixed provider hosts (Resend, WhatsApp Graph, JazzCash, Easypaisa). Easypaisa links are checked against a host list over HTTPS (`providers-pk.ts:174`).
6. **BOLA/IDOR:** every operation is in one registry, and the isolation suite runs every operation with another restaurant's ids and checks nothing leaks or changes (`tests/isolation/isolation.test.ts:326`, 197 tests).
7. **Rate limiting:** login failures per IP and per account (`src/app/api/auth/[action]/route.ts:89`), sign-up, reset, orders, AI, receipts, PIN tries (5 then 5-minute lock), offer codes, staff commands (`src/core/ratelimit/index.ts`).
8. **Password hashing:** staff accounts live in Supabase Auth (bcrypt). PINs use scrypt (F8).
9. **MFA:** founder console requires TOTP in production (`mfa.ts:25`); restaurant staff can turn on two-step login (D-83), checked on every request (`src/app/api/_lib/http.ts`, `principalOf`) and page (`src/app/_lib/session.ts`, `requireUser`).
10. **Server-side permissions:** every staff request goes through `authorize(ctx, permission, { module })` (`src/app/api/staff/[org]/[branch]/[op]/route.ts:29`, `src/core/auth/authorize.ts:31`).
11. **Database RLS:** RLS is enabled and browser roles are revoked on every table (`drizzle/0001_tenancy_rls.sql:44`). Checked on the live database: 99 of 99 tables have RLS, `anon` has no grants, and `authenticated` can read only 5 tables through membership policies.
12. **JWT secret strength:** Supabase signs the JWTs. Our own HMAC secrets are 256-bit random values (F7).
13. **Server-side API keys only:** the only `NEXT_PUBLIC_` values are the site address, product name, WhatsApp number, Supabase URL and publishable key. AI, Resend, WhatsApp and Supabase secret keys are read only on the server (`src/core/env/index.ts`, `import 'server-only'`).
14. **No tokens in localStorage:** sessions are HttpOnly cookies (`provider.ts:84`, `provider.ts:113`, guest cookie `route.ts:27`, MFA cookie `mfa.ts:16`). localStorage holds only screen data for offline use, cleared at logout, plus a guest's cart, phone number for the stamp card, offer code and game scores.
15. **No default credentials:** the platform admin password is random unless set; demo staff passwords are random per seed. The demo PIN 1234 exists only in the demo restaurant (`assertDemo`). The demo access code is random, 8 letters, rate-limited.
16. **CORS:** no `Access-Control-Allow-Origin` header anywhere, so browsers allow same-origin calls only.
17. **Webhook signatures:** JazzCash secure-hash with constant-time compare (`providers-pk.ts:95`). Easypaisa result fetched from Easypaisa itself (`providers-pk.ts:174`). Demo provider HMAC with a 10-minute replay window (`providers.ts:84`). Events are processed once.
18. **Production source maps:** `productionBrowserSourceMaps` is not set (default off) in `next.config.ts`.
19. **No PII or secrets in logs:** fields named like pass, secret, token, cookie, authorization, PIN or API key are redacted (`src/core/logging/index.ts:11`). IPs are hashed. Email bodies (which contain reset links) are logged only outside production (`src/core/email/index.ts:22`).
20. **Dependencies:** `pnpm audit`: no known vulnerabilities (production and development) after F9.
21. **Clickjacking and content policy (extra):** every page gets a per-request Content-Security-Policy with `frame-ancestors 'none'`, `X-Frame-Options: DENY` (demo panes: same origin only) and a Permissions-Policy (`src/proxy.ts:32`, `src/proxy.ts:42`, `src/proxy.ts:44`). Confirmed on the live site. An earlier draft of this audit listed this as missing; that was wrong.
