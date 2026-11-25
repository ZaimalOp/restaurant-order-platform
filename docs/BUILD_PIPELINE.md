# BUILD PIPELINE

How `PRODUCT_MASTERPLAN.md` gets built, in what order, and what has to be true before each stage is allowed to finish.

- **What to build** is in the masterplan. This file never overrides it.
- **How far we are** is in `BUILD_STATUS.md`.
- **Why we chose something** is in `DECISIONS.md` (entries are cited here as `D-nn`).

Created 25 November 2026, before any code exists. Target: 🎯 **PITCH-READY at the end of M10**.

---

## 1. The pipeline at a glance

```mermaid
flowchart LR
  P0["P0<br/>Preflight"] --> M0["M0<br/>Foundations"]
  M0 --> M1["M1<br/>Tenancy, identity"]
  M1 --> M2["M2<br/>Config, flags,<br/>outbox, realtime"]
  M2 --> M3["M3<br/>Menu, publishing"]
  M3 --> M4["M4<br/>Tables, QR, visits"]
  M4 --> M5["M5<br/>Guest ordering"]
  M5 --> M6["M6<br/>Kitchen display"]
  M6 --> M7["M7<br/>Waiter, requests"]
  M7 --> M8["M8<br/>Billing, payments"]
  M8 --> M9["M9<br/>AI assistant"]
  M9 --> M10["M10<br/>Demo, import,<br/>site, deploy"]
  M10 --> PR(("🎯 PITCH<br/>READY"))
  PR --> M11["M11 Analytics"] --> M12["M12 Platform"] --> M13["M13 Polish"] --> M14["M14 Hardening"] --> M15["M15 Optional"]

  F1{{"Founder: Supabase"}} -.-> M1
  F2{{"Founder: HTTPS preview + phone"}} -.-> M4
  F3{{"Founder: AI key, optional"}} -.-> M9
  F4{{"Founder: domain, hosting"}} -.-> M10
```

| Stage | Milestones | What exists at the end | Size |
|---|---|---|---|
| **A. Spine** | P0, M0, M1, M2 | Isolated tenants, logins, permissions, config, events. Nothing a guest can see yet. | L |
| **B. Catalogue and floor** | M3, M4 | A published menu, printed QR codes, a table that knows who is sitting at it. | L |
| **C. The order loop** | M5, M6, M7 | Scan → order → approve → cook → serve → call waiter. First point where the product feels real. | XL |
| **D. Money** | M8 | Bill, pay, verify, close. The golden path passes end to end. | XL |
| **E. Pitch layer** | M9, M10 | AI waiter, demo console, menu import, website, live domain. | XL |
| **F. After the pitch** | M11–M15 | Reports, platform console, polish, first real restaurant. | — |

The milestones are a chain. Each one reads tables or commands the previous one created, so running two at once would save little and put isolation at risk. Work that can overlap inside a milestone is marked ∥ in §5.

---

## 2. The eight stations every milestone passes

Every milestone goes through the same line. A station is finished only when its output exists.

| # | Station | Output |
|---|---|---|
| 1 | **Orient** | `BUILD_STATUS.md` and the listed masterplan sections read; open decisions for the milestone settled in `DECISIONS.md` |
| 2 | **Health** | `pnpm check` green before anything is added |
| 3 | **Contracts** | Zod schemas, state machine, permission keys, flag keys, event types, `en` + `ur` message keys |
| 4 | **Schema** | Tables with `org_id`, `UNIQUE (org_id, id)`, composite FKs, CHECKs, tenant-first indexes, RLS. The isolation suite finds new tables by itself. |
| 5 | **Domain** | Pure functions with unit tests written first. No database, no React. |
| 6 | **Service** | Repository, service and pipeline commands; integration, concurrency and isolation tests |
| 7 | **Surface** | Thin routes and UI with loading, empty, error, offline and permission-denied states; e2e; screenshots at 3 viewports × 2 languages |
| 8 | **Gate** | `pnpm check` and `pnpm test:e2e` output read; screenshots looked at; docs updated; commit and tag `m<N>` |

Stations 3–6 repeat per work package. Commit at every work package that leaves the checks green.

**A milestone does not pass its gate if:** a test is skipped without being reported as skipped, a screen shows placeholder data, a string is hardcoded, a route is missing from the isolation registry, or a "Done when" line was not actually run.

---

## 3. Runtime pipeline (`src/pipeline`)

The word "pipeline" also names the orchestrator inside the product: the only code allowed to write across modules.

### 3.1 Shape of every command

```mermaid
flowchart LR
  R["Route<br/>(thin)"] --> Z["Zod parse"] --> T["TenantContext"] --> A["authorize()"] --> C["Pipeline command"]
  subgraph TX["one database transaction"]
    direction LR
    S["Critical steps"] --> AU["Audit"] --> SG["Signal"] --> OB["Outbox"]
  end
  C --> TX --> CM["Commit"] --> D["after(): dispatch outbox"]
  CM --> RF["Clients refetch"]
  SW["Sweeper<br/>(backup)"] -.-> D
```

### 3.2 Command catalogue

**Spec** = named in masterplan §3.6. **Added** = not in the §3.6 table, but another section needs a cross-module write, so it has to exist (D-12).

| Command | Origin | Built in | Critical (same transaction) | Outbox |
|---|---|---|---|---|
| `createRestaurant` | Spec | M1 (basic), M12 (wizard) | org, branch, default config, roles, owner, tables | — |
| `saveBranchConfig` | Added (§9) | M2 | new config version; mirrored branch columns | config changed |
| `publishMenu` | Added (§7.2) | M3 | `menu_versions` row; branch pointer | cache invalidation |
| `placeOrder` | Spec | M5 | lock table; resolve or create visit; validate; order + snapshots; number; tickets unless pending | alerts |
| `approveVisit` | Spec | M5 | visit OPEN; every pending order SUBMITTED; tickets | alerts |
| `rejectVisit` | Spec | M5 | visit CANCELLED; pending orders REJECTED | guest notice |
| `expirePendingVisits` | Added (§8.3) | M5 | visit CANCELLED; pending orders CANCELLED by system | — |
| `cancelOrder` / `rejectOrder` | Added (§8.1) | M5 (guest), M6 (staff) | order terminal; tickets CANCELLED | cancel serve task |
| `acknowledgeTicket` / `startTicket` / `readyTicket` | Spec | M6 | ticket; derived order status | serve task |
| `markItemUnavailable` | Added (§8.1) | M6 | item cancelled; ticket item; order CANCELLED if empty | sold-out prompt |
| `recallTicket` | Added (§11.2) | M6 | READY → IN_PROGRESS within 60 s | cancel serve task |
| `createServiceRequest` | Spec | M7 | request; cooldown check | task, assignment, escalation |
| `requestBill` | Added (§8.3) | M7 | visit BILL_REQUESTED; works with the service module off | task |
| `markPickedUp` / `markServed` | Spec | M7 | order; tickets HANDED_OFF; task done | analytics |
| `issueBill` | Spec | M8 | bill + lines + totals; bill number; visit BILL_OPEN | guest notice |
| `reopenBill` / `voidBill` | Added (§8.5) | M8 | bill; visit steps back | — |
| `claimPayment` / `rejectPayment` | Added (§8.6) | M8 | attempt CLAIMED or REJECTED | verification task |
| `recordPayment` / `verifyPayment` | Spec | M8 | attempt SUCCEEDED; bill paid amount and status; visit PAID | receipt |
| `handleProviderWebhook` | Added (§15) | M8 | event deduped; signature, amount, reference match; attempt; bill | receipt |
| `settleExternally` | Added (§11.4) | M8 | companion mode: till invoice number; bill settled | — |
| `refundPayment` | Added (§15.3) | M8 | refund row; bill paid amount | — |
| `closeVisit` | Spec | M8 | checks or override; visit CLOSED | analytics |
| `moveVisit` | Added (§11.5) | M8 | visit and open tasks move table | — |
| `applyMenuImport` | Spec | M10 | draft menu entities | — |
| `seedDemo` / `simulateBusyEvening` / `resetDemo` | Spec | M10 | refuse unless `is_demo = true`, checked again in SQL | — |

### 3.3 Three rules that keep it safe

1. **Work lists derive from source state.** Ready-to-serve reads READY orders, approvals read PENDING_APPROVAL visits, payment claims read CLAIMED attempts. Tasks sit on top. If the service module is off or failing, staff still see the work.
2. **`placeOrder` locks the table row first.** That single lock settles double taps, two phones ordering at once, and "one open visit per table" (D-14).
3. **Core never imports a module.** Flags, `authorize()` and outbox handlers need module data, so modules register with core in one composition root at boot (D-11).

---

## 4. Design constraints to honour early

Late milestones that break earlier ones if ignored. This is the main reason to have read the whole plan first.

| Needed by | Constraint | Must be in place from |
|---|---|---|
| M10 demo panes | Four roles in one browser means staff screens cannot depend on a session cookie. Screens load data through one API client with a swappable credential. Server checks pane token, then session. (D-20) | **M2** |
| M10 demo panes | Panes have no Supabase session, so they run on polling. Polling has to be a complete mode. | **M2** |
| M7 escalation, M4 expiry, §3.10 | Every time read goes through an injectable clock | **M0** |
| M6 kitchen | Tickets are created inside `placeOrder`, so the ticket tables and creation step come one milestone early (D-13) | **M5** |
| Vercel upload limit | Request bodies stop at 4.5 MB but the plan allows 8 MB. Uploads go straight to storage by signed URL, then the server checks and re-encodes. (D-18) | **M3** |
| M10 menu import | Reading ten photos is slow, so extraction runs as a job with status polling | **M3** (job pattern), M10 |
| M14 CSP | Nonces force per-request rendering; the marketing site should be static. Two policies, split by route group. (D-19) | **M0** route groups |
| M13 performance | Guest bundle contains no staff code. Budget checked in CI. | **M5** |
| Module rules | Publishing a menu writes a `platform` column and issuing a bill uses an `ordering` counter. Both go through the pipeline. (D-12) | **M3**, **M8** |
| Audit append-only vs demo reset | Reset deletes audit rows only through one SQL function that checks `is_demo` itself (D-21) | **M1** grants |
| URL collisions | `admin`, `login`, `api` and similar are reserved org/branch slugs (D-22) | **M1** |

---

## 5. Stage-by-stage build order

Each work package (WP) is a commit-sized step. ∥ means it can be built alongside the one before it.

### P0 — Preflight

| WP | Work | Output |
|---|---|---|
| P0.1 | Install pnpm; move Node from 26.6.0 (pre-LTS) to the 26 LTS line | versions in `BUILD_STATUS.md` |
| P0.2 | **Spike:** embedded PostgreSQL 17 on this machine (no Docker here), in a path without spaces | proven or rejected, D-03 |
| P0.3 | **Spike:** `pnpm check` toolchain versions install together (TypeScript pinned to 6.0.x, D-02) | lockfile resolves |

### M0 — Foundations · size M · read §0, §3.4, §4, §5, §19, §24, App. C

| WP | Work |
|---|---|
| 0.1 | `git init`, ignore/attributes (LF line endings), pinned package manager and Node |
| 0.2 | Next.js App Router, TypeScript strict, Tailwind, shadcn/ui, ESLint, Prettier |
| 0.3 | Dependency linter with the §3.4 order, plus a fixture that breaks it on purpose |
| 0.4 | `core`: env, errors, logging, money, time (clock), i18n with RTL |
| 0.5 | Drizzle client, migration runner, test database harness, Supabase shim SQL (D-04) |
| 0.6 ∥ | Vitest projects (unit / integration / isolation), Playwright matrix, skip reporting |
| 0.7 ∥ | Design tokens, status palette, base components |
| 0.8 | `/api/health`, `.env.example`, GitHub Actions, remaining docs |

**Gate:** `pnpm check` passes · app runs · health OK · the planted violation is caught.

### M1 — Tenancy, identity, permissions · size L · read §3.1–3.2, §6, §7.2 platform/identity/audit, App. B

| WP | Work |
|---|---|
| 1.1 | Tables, composite keys, `app.*` helper functions, default-deny RLS and grants |
| 1.2 | `TenantContext`, `authorize()` with registered sources; Appendix B as data with a snapshot test |
| 1.3 | Supabase Auth: email accounts; **spike** username accounts (D-05) |
| 1.4 | Audit writer; role-escalation guard (D-23) |
| 1.5 | Platform bootstrap, minimal console, `createRestaurant` (basic) |
| 1.6 ∥ | Login, role landing, branch switcher |
| 1.7 | Isolation suite v1: table iteration, route registry that fails on unregistered routes |

**Gate:** two orgs · isolation skeleton green · an owner logs in and sees only their org.
**Founder gate F1:** Supabase project. WP 1.1, 1.2, 1.4 can proceed without it; 1.3, 1.5 and 1.6 cannot finish.

### M2 — Config, flags, outbox, realtime · size L · read §3.2–3.8, §9, App. A

| WP | Work |
|---|---|
| 2.1 | Config schema, per-field fallback, versions, presets, `saveBranchConfig` |
| 2.2 | Module registry, composition root, four-level flags |
| 2.3 | Outbox, dispatcher, round-robin, dead letters, sweeper with a job registry |
| 2.4 | Signals, client hook, polling mode, connection indicator, shared API client |
| 2.5 ∥ | Postgres rate limiter |
| 2.6 | Basic config form; isolation tests for config, corrupt config, disabled module |

**Gate:** new versions saved · corrupt config falls back · `MODULE_DISABLED` returned · retry and dead-letter tested · a signal reaches a page.

### M3 — Menu and publishing · size L · read §7.2 menu, §10.2 menu, §11.6

| WP | Work |
|---|---|
| 3.1 | Catalogue tables and services: categories, items, variants, modifiers |
| 3.2 | Image upload by signed URL → check → WebP 320/640/1080 |
| 3.3 | Stations, routing resolution, live availability |
| 3.4 | Snapshot resolver (pure), diff, `publishMenu` |
| 3.5 | Admin UI, branch overrides, guest preview |

**Gate:** owner publishes to one branch · override does not leak · sold-out works without publishing · resolver and routing unit-tested.

### M4 — Floor, QR, visits · size M · read §7.2 floor/session, §8.3, §10.1

| WP | Work |
|---|---|
| 4.1 | Areas, tables, tokens, rotate and revoke |
| 4.2 ∥ | A4 QR print sheet, English and Urdu |
| 4.3 | Visit state machine, one-open-visit index, pending expiry job |
| 4.4 | Guest cookie, `/t/[token]`, three opening modes, friendly dead-QR page |

**Gate:** real phone opens the right table · revoked QR message · index enforced in the database.
**Founder gate F2:** a phone needs HTTPS for the secure cookie, so this uses a Vercel preview or local HTTPS.

### M5 — Guest app and ordering · size XL · read §8.1, §10, §3.9–3.10

| WP | Work |
|---|---|
| 5.1 | Order state machine, line validation, price-changed, limits (pure) |
| 5.2 | Order tables, counters, idempotency, ticket tables + creation step |
| 5.3 | `placeOrder` with concurrency tests |
| 5.4 | `approveVisit` / `rejectVisit` / `expirePendingVisits`; basic approvals screen |
| 5.5 ∥ | Guest UI: menu, search, item sheet, cart |
| 5.6 | Status polling with ETag, "This visit", guest cancel |
| 5.7 | Staff order entry on the same menu UI; bundle budget |

**Gate:** order placed at 390 px · duplicate submit makes one order · clear rejections · approval works · 01:30 order lands on the previous business day.

### M6 — Kitchen display · size L · read §8.2, §11.1–11.2

| WP | Work |
|---|---|
| 6.1 | Ticket state machine, derived order status, recall |
| 6.2 | KDS board, station selector, timers, dark theme |
| 6.3 | Start shift: audio, wake lock, fullscreen |
| 6.4 | Item unavailable, reject, sold-out panel |
| 6.5 ∥ | Printing 80/58 mm, reprint label |
| 6.6 | Reconnect and two-device tests |

**Gate:** order appears in seconds · two devices make one transition · reconnect restores · multi-station READY only when all are.

### M7 — Waiter and service · size L · read §8.4, §11.3, §16

| WP | Work |
|---|---|
| 7.1 | Service requests, cooldown, `requestBill` |
| 7.2 | Tasks, four assignment modes, presence, sections |
| 7.3 | Escalation job under a fake clock |
| 7.4 | Waiter app: tasks, ready list, approvals, tables |
| 7.5 | Pick up and serve; ready list survives task failure |
| 7.6 ∥ | Web push (best effort), guest assistance sheet |

**Gate:** call → alert → accept → done → "On the way" · escalation reaches the manager · ready list works with tasks broken.

### M8 — Billing, cashier, payments · size XL · read §8.5–8.6, §11.4–11.5, §14, §15

The largest milestone. Treat each half as its own checkpoint.

| WP | Work |
|---|---|
| **8A** | |
| 8.1 | `calculateBill` with table and property tests |
| 8.2 | Tax profiles, service charge, discounts with caps and reasons |
| 8.3 | Issue, reopen, void; two-cashier concurrency test |
| 8.4 | Cashier console: board, visit detail, bill |
| **8B** | |
| 8.5 | Cash, card, restaurant QR claim → verify or reject |
| 8.6 | Mock provider, signed webhook, duplicate handling |
| 8.7 ∥ | Guest bill, receipt page with the required label, feedback |
| 8.8 | Companion mode, end-of-day summary |
| 8.9 | `closeVisit`, `moveVisit`, basic floor view |
| 8.10 | Golden-path e2e in CI |

**Gate:** golden path passes · browser cannot mark paid · duplicate webhook processed once · totals match tables · unpaid visit needs override.

### M9 — AI assistant · size L · read §13

| WP | Work |
|---|---|
| 9.1 | Provider interface and `mock` |
| 9.2 | Tier 0 chips, Tier 1 cache |
| 9.3 | Tier 2 with tools and server-side id checks |
| 9.4 | Guest chat, cart proposal card, call-waiter handoff |
| 9.5 ∥ | FAQ admin, usage, caps, retention |
| 9.6 | Safety suite: injection, allergy, cross-branch context |
| 9.7 | One real provider behind env |

**Gate:** works with no key · Roman Urdu answered from data · cart needs a tap · caps degrade politely · injection refused.
**Founder gate F3 (optional):** without a key, the real-provider line is recorded as unverified.

### M10 — Pitch layer · size XL · read §13.9, §20, §18, §0.6

| WP | Work |
|---|---|
| 10.1 | Demo seed with 30 days of history |
| 10.2 | Pane tokens (rejected for real orgs), 2×2 console |
| 10.3 | Simulate busy evening, reset |
| 10.4 | Menu import job, review grid, apply |
| 10.5 | Trial restaurant in 15 minutes |
| 10.6 ∥ | Marketing site en/ur, privacy and terms templates |
| 10.7 | Deploy, production env, sweeper schedule, admin MFA |
| 10.8 | `PITCH_CHECKLIST.md` and a full rehearsal |

**Gate:** owner scans with their own phone on the live domain and the order flows to paid · trial restaurant under 30 minutes · landing page live in both languages.
**Founder gate F4:** domain, hosting plan, WhatsApp number.

### M11–M15 — after the pitch

Not started until M0–M10 are done. Their checklists are in `BUILD_STATUS.md`; work packages get written when M10 passes.

---

## 6. Quality gates

### 6.1 What `pnpm check` runs, and when each part starts

| Check | M0 | M1 | M2 | M3–M4 | M5–M7 | M8 | M9–M10 |
|---|:-:|:-:|:-:|:-:|:-:|:-:|:-:|
| Typecheck, lint, boundaries | ● | ● | ● | ● | ● | ● | ● |
| i18n key parity en/ur, hardcoded-string lint | ● | ● | ● | ● | ● | ● | ● |
| Unit | ● | ● | ● | ● | ● | ● | ● |
| Integration on real Postgres | ● | ● | ● | ● | ● | ● | ● |
| Isolation: RLS table iteration | | ● | ● | ● | ● | ● | ● |
| Isolation: route registry | | ● | ● | ● | ● | ● | ● |
| Isolation: config changes, corrupt config, disabled module | | | ● | ● | ● | ● | ● |
| Concurrency | | | ● | ● | ● | ● | ● |
| Guest bundle budget | | | | | ● | ● | ● |
| Golden-path e2e | | | | | | ● | ● |
| AI safety and budget isolation | | | | | | | ● |
| Pane-token and demo-reset refusal | | | | | | | M10 |

### 6.2 CI/CD

```mermaid
flowchart LR
  PUSH["push / PR"] --> CHK["check<br/>Postgres container + shim"]
  PUSH --> AUD["pnpm audit<br/>(warn)"]
  CHK --> BLD["build"]
  BLD --> E2E["e2e, from M8<br/>Supabase stack on runner"]
  E2E --> PRV["Vercel preview"]
  PRV --> MIG["migrate<br/>(manual approval)"] --> PROD["production"] --> SMK["smoke: /api/health"]
```

Two database setups are needed because a bare Postgres container has no Auth, PostgREST or Realtime (D-04):

| Where | Proves | Cannot prove |
|---|---|---|
| Plain Postgres + shim | Schema, composite FKs, RLS under an `authenticated` role, concurrency | Real logins, live realtime |
| Real Supabase (cloud project, or the CLI stack on the CI runner) | Logins, `supabase-js` isolation, realtime isolation, golden path | — |

Tests that need the second setup report as **skipped** when it is missing, never as passed.

### 6.3 Environment ladder

| Rung | Used for | Needs |
|---|---|---|
| 1. Local + embedded Postgres | Unit, integration, isolation, concurrency | P0.2 spike |
| 2. Supabase dev project | Auth, realtime, storage, e2e | F1 |
| 3. Vercel preview | Real phones over HTTPS | F2 |
| 4. Production | Pitch and real restaurants. Separate Supabase project. | F4 |

---

## 7. What the founder provides, and when

| ID | Needed at | Item | If missing |
|---|---|---|---|
| **F1** | **M1** (first hard stop) | A Supabase project. The connected account has an organization and **no projects**. Fastest of three regions measured from here: Mumbai (`ap-south-1`). | M0 and part of M1 proceed; login and realtime cannot be verified |
| F1b | M1 | Secret key and database password, pasted by the founder into `.env.local` | same |
| F0 | M0 | GitHub login (`gh` is signed out) and a repository | local git only; CI unproven |
| F2 | M4 | Vercel preview deploys, one Android phone | local HTTPS; phone check stays open |
| F3 | M9 | AI key (optional) | mock provider |
| F4 | M10 | Domain, production Supabase and hosting plan, WhatsApp number, admin email | run locally; deploy steps listed |
| F5 | M13 | A fluent Urdu reader; legal review of privacy and terms | strings marked "machine draft" |

---

## 8. Risks, with the test that settles each

| Risk | Evidence so far | Settled by |
|---|---|---|
| No Docker, no Postgres, about 1.3 GB RAM free of 14.7 | Measured 25 Nov 2026 | P0.2; cloud Supabase instead of a local stack |
| Supabase Auth may refuse `@staff.invalid` | Supabase lists `email_address_invalid`: "Example and test domains are currently not supported". Not tested for `.invalid` or the admin API. | Spike in WP 1.3; fallback is a subdomain the founder owns |
| TypeScript 7 breaks the linters | typescript-eslint needs `<6.1`; dependency-cruiser excludes 7.0 | Pin 6.0.x (D-02) |
| Direct database connection is IPv6-only on Supabase Free | IPv6 test failed from this machine (one test) | Session pooler for migrations (D-06) |
| Sweeper too slow for a 90-second escalation | Vercel docs: Hobby schedules run at most every 15 minutes; Supabase cron supports `30 seconds` | `pg_cron` + `pg_net` (D-07) |
| Demo asleep on pitch day | Supabase pauses low-activity Free projects over a 7-day period | Paid plan, or wake-up step in the pitch checklist |
| No downloadable backups on Free | Supabase production checklist | `pnpm db:backup`; paid plan before a real restaurant |
| Vercel Hobby and commercial use | Not verified | Read the terms before M10 |
| A photo of a QR code works from anywhere | Follows from static QR codes | First-order approval, device block, rotate; recorded as a known limitation |
| Folder path has spaces and sits in Downloads | Observed | Quote every script path; database files live elsewhere |

---

## 9. Pitch-ready definition

All of these, on the live domain, rehearsed once from start to finish:

- [ ] `/demo` opens on a tablet with four live panes.
- [ ] A phone that has never seen the system scans table 1 and orders within a minute.
- [ ] Waiter approves, kitchen cooks, waiter serves, guest requests the bill, cashier issues and verifies, table frees.
- [ ] Same flow in Urdu without a broken layout.
- [ ] AI answers a Roman Urdu menu question and refuses to invent.
- [ ] A trial restaurant is created from menu photos in under 30 minutes.
- [ ] Wi-Fi off for ten seconds during an order loses and duplicates nothing.
- [ ] Reset returns the demo to a clean state.

---

## 10. Coverage map

Every masterplan section has a home.

| Masterplan | Built in |
|---|---|
| §1 surfaces 1–9 | Guest M5 · KDS M6 · Waiter M7 · Cashier M8 · Floor M8 · Admin M3/M4/M8/M9 (audit viewer and analytics M11) · Platform M1→M12 · Demo M10 · Marketing M10 |
| §3 architecture | M0 (boundaries), M1 (isolation), M2 (flags, outbox, realtime), M5 (concurrency, business day) |
| §6 identity | M1; PIN lock M14; MFA M10 |
| §7 tables | platform, identity, audit M1 · config, core M2 · menu M3 · floor, session M4 · ordering M5 · kitchen M5/M6 · service, notifications M7 · billing, payments M8 · ai M9 (`menu_import_jobs` M10) · analytics M11 |
| §8 state machines | visit M4 · order M5 · ticket M6 · task M7 · bill, payment M8 |
| §9 config | M2, then each milestone adds its own form section |
| §10 guest app | M4 entry · M5 ordering · M7 assistance · M8 bill, receipt, feedback · M9 chat |
| §11 staff surfaces | M6, M7, M8; §11.7 M11 |
| §12 platform console | M1 minimal, M12 full |
| §13 AI | M9; §13.9 M10; §13.10 M15 |
| §14–15 billing, payments | M8; split bill M14 |
| §16 notifications | in-app M2/M6/M7; web push M7; external M15 |
| §17 security | M1 onward; headers and CSP M14; storage M3 |
| §18 reliability | M2, M5, M6; backup and restore M14 |
| §19 design | M0; visual QA every UI milestone; M13 |
| §20 demo, marketing | M10 |
| §21 tests | M0 onward, see §6.1 |
| §23 extension guide | `docs/ARCHITECTURE.md`, from M0 |
