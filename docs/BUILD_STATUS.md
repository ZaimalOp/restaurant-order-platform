# Build status

Last updated: 2026-11-25. When the founder types `continue`: run `pnpm check`, then start at **Exact next step**.

## Where it stands

| Milestone | State |
|---|---|
| M0–M8 foundations, tenancy, menu, floor, ordering, kitchen, service, billing, payments | Built and tested |
| M9 AI menu assistant (mock provider; Anthropic adapter written, not tried with a real key) | Built and tested with mock |
| M10 demo console, AI menu import, 15-minute trial, marketing site | Built and tested locally. **Not deployed**: needs the founder's accounts (see Blockers) |
| M11 reports, M12 platform console | Built and tested |
| M13 Urdu, accessibility, performance | Built. Axe: no serious or critical findings on any captured screen. Urdu text is machine-drafted and needs a human reader |
| M14 backup, restore test, export, PIN lock, split bill, CI, error reporting | Built, except the documents listed below |
| M15 optional modules | Not started |

## Last verified results (2026-11-25)

- `pnpm check`: **passed** — typecheck, lint, boundaries, unit 66, integration 80, isolation 129.
- `pnpm test:e2e`: golden path 1 passed, flows 11 passed, screens 9 passed (144 pictures in `docs/screenshots/m10`). These ran before the last small edits (Sentry hook, language-button font, e2e memory settings) and one added assertion in `flows.spec.ts`; **rerun them**.
- `pnpm db:backup` then `pnpm db:restore-test`: passed (70 tables, 21,824 rows, 1,467 bills matched their payments).
- `pnpm audit --prod`: no known vulnerabilities.
- Guest menu, throttled phone (slow 4G, 4x CPU): FCP 1.9 s, LCP 2.3 s, blocking 183 ms, CLS 0.003. A real Lighthouse score has **not** been taken.

## Exact next step

1. `pnpm check`, then `pnpm test:e2e` (golden, flows, screens) and fix anything the last edits broke.
2. Write the missing documents: `ARCHITECTURE.md`, `SECURITY_NOTES.md`, `RUNBOOK.md` (deploy, sweeper cron, restore, "if the system is down"), `GO_LIVE_CHECKLIST.md`.
3. Test kitchen ticket printing in a real browser (the print frame against the CSP has no automated test).
4. Take a Lighthouse score of `/t/<token>` and review the Urdu screenshots of admin pages.
5. With the founder: the sign-ins below, then deploy and repeat the pitch checklist on the live domain.

## Blockers: what only the founder can do

1. **Supabase**: create a project, give the URL, publishable key, secret key and database password. Then: run migrations, check the realtime, auth and storage adapters (written, never run against real Supabase).
2. **GitHub**: log in and create a private repository, so CI runs.
3. **Vercel**: log in, link the repository, set the environment variables from `.env.example`; a cron (or Supabase `pg_cron`) must call `/api/internal/outbox/sweep`.
4. **Domain** and **WhatsApp number** (`NEXT_PUBLIC_CONTACT_WHATSAPP`; until then the site's button leads to `/demo`).
5. Optional: an AI key (without it the assistant is the offline one and menu import shows a sample), VAPID keys for phone alerts, a Sentry DSN.
6. Plan prices (`/platform/plans`, all 0 now), legal review of privacy and terms, a fluent reader for the Urdu, a test on real phones and a real printer.

## Run it here

- `pnpm dev` (development) or `pnpm build` then `pnpm preview` (much lighter on memory). Demo: `/demo`, code in `.env.local` (`DEMO_ACCESS_CODE`).
- This laptop is short of memory: if a build dies with code 3221226505, run it with `NODE_OPTIONS=--max-old-space-size=1200`, `BUILD_CPUS=1`, `SKIP_BUILD_TYPECHECK=1`.
