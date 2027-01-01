# Architecture

One Next.js application and one PostgreSQL database, built as a modular monolith. No microservices, no Redis, no queue server.

```
 guest phone ──poll──┐                       ┌── kitchen, waiter, cashier, floor (live)
                     ▼                       ▼
              Next.js (App Router) ── route handlers ── operation registry
                     │
     pipeline/*  (the only place a command spans modules, one transaction)
                     │
  modules: platform → identity → config → menu → floor → session → ordering → kitchen → service → billing → payments
           + ai, analytics, audit, notifications
                     │
        PostgreSQL (row-level security, composite tenant keys, append-only audit)
```

## Folders

| Folder | Holds |
|---|---|
| `src/core` | Tenant context, authorisation, database, outbox, flags, money, time, storage, realtime, i18n. Imports no module. |
| `src/modules/<name>` | `schema.ts`, `repo.ts`, `service.ts`, `domain/`. Other code imports only `index.ts` (server) or `client.ts` (browser-safe). |
| `src/pipeline` | Commands that touch several modules: place an order, issue a bill, take a payment, import a menu, demo. |
| `src/surfaces` | Screens. They call the server only through operations. |
| `src/app` | Pages, API routes, the operation registry in `src/app/api/_ops`. |
| `messages/{en,ur}` | All text, one file per area. |
| `drizzle` | Migrations. `0001` holds composite keys, row-level security and safety functions. |

`pnpm boundaries` refuses a build that crosses these lines, and tests itself against a planted violation.

## How a staff action travels

1. The screen calls an operation, for example `bill.issue`.
2. The route finds it in the registry, builds a `TenantContext` from the login (an unknown restaurant and a foreign one look the same: not found), checks the permission, module and plan flag, and validates the input with Zod.
3. The operation calls a service or a pipeline command, which runs in **one transaction**: lock, check, write, audit, signal, outbox event.
4. After the commit the signal reaches other screens as a topic name only. They refetch from the server.
5. Non-critical follow-ups (serve tasks, push, rollups) run from the outbox after the response, with retries, and a sweeper as backup.

The same registry gives the browser its types and gives the isolation suite its list of things to attack, so an operation cannot exist untested.

## Guests

A guest's whole identity is the table's QR token plus an anonymous device cookie (a hash per restaurant). They poll a compact state endpoint with ETags: every 4 s while something is happening, every 15 s otherwise, never while the phone is asleep.

Scanning a table does not let a phone into it (D-90). `resolveGuest` gives the visit the phone takes part in (`visit`), and separately whether somebody else's visit is open there (`closedTo`), which guest screens may only use to offer the table code. A phone is in when it has a `session_guests` row: it opened the visit, typed the code (`joinWithCode`) or was approved (`approveVisit`). A waiting visit is one phone's request and does not hold the table, so several can wait beside one open visit; staff screens list them separately. Lock order: table, waiting visit, open visit.

## State machines

Visit, order, kitchen ticket, bill, payment attempt and task each have one table of allowed moves in their module's `domain/`. A change is a conditional update on `version`; the loser of a race gets `CONFLICT` and refetches. Orders and payments are idempotent by key.

## Config

Each branch has versioned, validated settings with defaults. An open table keeps the version it started with. Feature flags resolve plan → restaurant → branch → kill switch.

## Country, currency and time (D-89)

`organizations.country` and `.currency`, `branches.timezone`. `TenantContext` carries them, so the server formats and counts with `ctx.org.currency` and `ctx.branch.timezone`. In the browser a `RegionProvider` (set by the staff, owner and guest layouts) feeds `useMoney`, `useToday` and `useDates` from `core/region/client`. `formatPaisa` and the date helpers have no default currency or time zone on purpose. To add a country: one line in `src/core/region/index.ts`, its currency in `src/core/money/currencies.ts` if new, and its names in `messages/*/staff.json`; `tests/unit/region.test.ts` checks the rest.

## The restaurant's look (D-92)

`modules/config/domain/design.ts` holds the options, the defaults (the look from before), the ten styles and the functions that turn a look into CSS variables; it is safe in the browser. `links.ts` tidies and builds links. `pipeline/look.ts` saves (colours and logo to `organizations`, the rest to `org_settings.config.design`, in one transaction) and builds the preview. `GuestState.restaurant.design` carries the part a phone needs. `surfaces/guest/look.tsx` puts the variables on the page; staff screens do the same through `shell.tsx` when the restaurant wants its colours there. To add an option: a list and a schema line in `design.ts`, a default that changes nothing, its use on the screen, a choice in `surfaces/admin/design.tsx`, and names in `messages/*/admin.json` under `look`; `tests/unit/design.test.ts` checks that every option has its names and every style is readable.

## Live updates

Supabase Realtime when configured; otherwise server-sent events from `/api/staff-stream`; otherwise polling every 5 s. Screens show which one they are on.

## What changes in the cloud

| Concern | Here | Production |
|---|---|---|
| Login | `auth.users` in local Postgres | Supabase Auth |
| Files | `.data/storage` | Supabase Storage |
| Live updates | server-sent events | Supabase Realtime |
| Sweeper | the `dev`/`preview` script | `pg_cron` every 15 s |
| AI | `mock` | `anthropic` with a key |

Each is one adapter chosen from the environment.

## Front end and motion

- Tokens, springs and one-shot animations: `src/app/globals.css`. Helpers that need script: `src/components/motion.tsx` (D-50).
- `data-flip="id"` inside an element with `ref={useFlip()}` makes list items slide, arrive and leave. `<Roll>` rolls the digits of any text and keeps the text itself intact for screen readers and tests.
- The website has its own stylesheet, `src/surfaces/marketing/marketing.css` (classes `mk-*` and `sc-*`), loaded only there. Its moving parts: `tile-wall.tsx` (canvas), `stage.tsx` (hero, header, reveals), `scenes.tsx` (the order's journey, the five screens, the assistant).

