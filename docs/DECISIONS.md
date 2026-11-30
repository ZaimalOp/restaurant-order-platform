# DECISIONS

Technical decisions: what, why, what else was considered. Masterplan changes are proposed here and never made in the masterplan itself.

**Status:** `decided` = follow it. `proposed` = default until its milestone starts, then confirm or change. `spike` = needs a test first. `founder` = the founder's call; the stated default applies until they answer.

---

## Part 1 — Tools and environment

Checked on this machine on 25 November 2026.

| ID | Decision | Why | Alternatives | Status |
|---|---|---|---|---|
| D-01 | pnpm 12, Node 26 LTS line (26.13.1 current), Next.js 16, React 19. Exact versions pinned in the lockfile. | Masterplan §4: current stable. Local Node is 26.6.0, from before that line became LTS. Corepack is not installed, so pnpm is installed through npm. | Node 24 LTS | decided |
| D-02 | TypeScript **6.0.x**, not 7.0 | typescript-eslint 8.74 requires `<6.1.0`; dependency-cruiser 18.9 accepts `<7.0.0` or `>=7.1.0`. The boundary linter is a hard rule, so it wins over the newest compiler. | TS 7 with a second compiler for linting | decided |
| D-03 | Tests run on embedded PostgreSQL **17.x** (npm `embedded-postgres`, MIT). Data directory outside the project, in a path without spaces. | No Docker, no Postgres, no WSL distro here, and about 1.3 GB RAM free. Tests need many parallel connections. All published builds are tagged beta, so it is for tests only. | PGlite (single connection, cannot run concurrency tests); Docker Desktop (memory); cloud database (slow per test) | spike P0.2 |
| D-04 | Two test tiers. **Tier 1:** plain Postgres plus a shim that creates `auth.uid()`, the Supabase roles and the realtime publication; RLS tested by switching role and JWT claims. **Tier 2:** real Supabase for `supabase-js`, login and realtime tests. | §21.5 wants a Postgres container in CI; §21.3 wants `supabase-js` and realtime tests. A bare container has neither. | Supabase stack everywhere (no Docker locally) | decided |
| D-05 | Username staff use a synthetic email per §6.1, but the domain is chosen by test: try `.invalid` through the admin API, then a subdomain the founder owns. | Supabase Auth documents `email_address_invalid` for example and test domains. Whether it covers `.invalid` on the admin API is untested. | Own password table (more security surface) | spike M1 |
| D-06 | `DIRECT_DATABASE_URL` uses the Supabase **session pooler**; runtime uses the transaction pooler with prepared statements off. Only transaction-scoped advisory locks. | Free-plan direct connections are IPv6-only and this network failed an IPv6 test. | IPv4 add-on (paid) | decided |
| D-07 | Sweeper is triggered by Supabase `pg_cron` + `pg_net` every 30 seconds. A local script does the same in development. | Escalation starts at 90 s. Vercel documents a 15-minute minimum on Hobby; Supabase documents sub-minute schedules. | Vercel schedules on a paid plan | decided |
| D-08 | Supabase region Mumbai (`ap-south-1`), server functions in the matching region. | Connect time from here: Mumbai 0.17 s, Frankfurt 0.25 s, Singapore 0.27 s (one sample each). | Singapore | founder (default Mumbai) |
| D-09 | Git starts in M0. LF line endings enforced. Tag `m<N>` per milestone. | Windows machine, Linux CI. | — | decided |

---

## Part 2 — Gaps and conflicts found in the masterplan

Found on the first full read. Each has a default so the build never stops on it.

### Architecture

| ID | What the masterplan says | Problem | Resolution | Status |
|---|---|---|---|---|
| D-10 | Dependency order starts at `identity` (§3.4) | `platform` is missing, but identity references organizations | `platform → identity → config → …` | decided |
| D-11 | `core` imports no module (§3.4), yet `core/flags` and `authorize()` need plan, membership and config data | Circular | Core defines interfaces; modules register implementations in one composition root | decided |
| D-12 | Modules write only their own tables; §3.6 lists the pipeline commands | Some required cross-module writes are not listed. `publishMenu` writes `branches.current_menu_version_id`; `issueBill` needs `branch_counters`, owned by ordering; cancel, recall, reopen and similar touch two or more modules | Extra commands in `BUILD_PIPELINE.md` §3.2. The pipeline calls each owner's public function; ordering exposes number allocation | decided |
| D-13 | `placeOrder` creates kitchen tickets (§3.6); kitchen is M6 | M5 cannot meet its own spec | Ticket tables and creation step move to M5; transitions and UI stay in M6 | decided |
| D-14 | Idempotency is unique on `(session_id, key)` | The first order has no session yet, so two taps could race | `placeOrder` locks the table row first; the visit index is the backstop | decided |
| D-15 | Golden path must pass at M8 and ends with "analytics updated" (§21.2) | Analytics is M11 | At M8 assert the `visit.closed` outbox event; tighten the assertion in M11 | decided |
| D-16 | `branch_counters` has `last_value` in §3.9 and two columns in §7.2 | Inconsistent | Follow §7.2 | decided |

### Security and hosting

| ID | What the masterplan says | Problem | Resolution | Status |
|---|---|---|---|---|
| D-17 | RLS grants access through memberships | Any logged-in waiter could read PIN hashes or audit rows directly through the public API | Default deny. SELECT policies only on tables the browser needs (first `realtime_signals`); none on secrets. No write policies at all. Positive controls in the isolation suite | decided |
| D-18 | Uploads up to 8 MB (§17, item 5) | Vercel request bodies stop at 4.5 MB | Server issues a signed upload URL to a private bucket; server then checks and re-encodes. Not a `supabase-js` write | decided |
| D-19 | Strict CSP with nonces (§17, item 6); fast static marketing (§20.4) | Nonces require per-request rendering | Nonce policy on app and guest routes, static policy on marketing. Exact mechanism confirmed in M14 | proposed |
| D-20 | Demo panes cannot use cookies (§20.2) | Retrofitting at M10 would touch every staff screen | Screens use one API client with a swappable credential from M2. Pane token accepted only when `is_demo = true`. Panes poll | decided |
| D-21 | Audit is append-only (§17, item 9); reset wipes the demo (§20.2) | Conflict | One SQL function deletes demo rows and checks `is_demo` itself | decided |
| D-22 | `/app/[org]/admin` and `/app/[org]/[branch]` (§1.2) | A branch called "admin" would be unreachable | Reserved slug list | decided |
| D-23 | Managers may manage staff (App. B) | Nothing stops a manager creating an owner | A user may only grant roles below their own, within their branch | decided |
| D-24 | Guest sees the visit of the table they scanned | A photo of the QR works from anywhere once a visit is open | Keep; first-order approval, device block and QR rotation limit it. Recorded as a known limitation | decided |

### Data model and configuration

| ID | What the masterplan says | Problem | Resolution | Status |
|---|---|---|---|---|
| D-25 | Full event history for stateful entities (§7.1) | No history table for visits or payments | Add `session_events`, `payment_events` | decided |
| D-26 | Pause QR ordering for a table (§10.3, §11.5) | `tables` has no such column | Add `tables.qr_ordering_paused` | decided |
| D-27 | Feedback after payment (§10.2) | No table, owner or milestone | `guest_feedback`, owned by `session`, built in M8 | proposed |
| D-28 | Discount cap per role (§14.2), idle lock time (§6.1), daily AI cap (§13.7) | Not in the config schema or plan limits | Add `billing.discountCaps` (M8), `security.autoLockMinutes` (M14), `ai_messages_day` (M9) | decided |
| D-29 | Same setting in two places: `billing.enabled` config and flag; `pricesIncludeTax` and tax profile; `businessDay` and branch columns; `payments.methods` and `payment_method_configs` | Two sources of truth | Config booleans **are** the branch level of the flag. Tax profile wins; `pricesIncludeTax` applies only with no profile. Config owns business day and mirrors to the branch in `saveBranchConfig`. Method rows own details; config owns which are shown and their order | decided |

### State machines

| ID | Missing case | Resolution | Status |
|---|---|---|---|
| D-30 | A pending visit expires (§8.3) but its orders have no system exit | `PENDING_APPROVAL → CANCELLED` by system, reason `approval_expired` | decided |
| D-31 | Two phones order before approval | Approval submits every pending order of the visit | decided |
| D-32 | "Recall last ready" (§11.2) has no transition | Ticket `READY → IN_PROGRESS`, order `READY → PREPARING`, within 60 s and before pickup | decided |
| D-33 | When is a multi-station order ACCEPTED? | On the first acknowledged ticket. Rejecting rejects the whole order; one station's problem uses item-unavailable | decided |
| D-34 | Visit transitions shown only as a straight line (§8.3) | Also allow: OPEN → BILL_OPEN (cashier issues directly); BILL_REQUESTED → OPEN (guest orders more, if allowed); BILL_OPEN → OPEN (reopen or void); OPEN → CLOSED (nothing billable, or billing disabled, or override) | decided |
| D-35 | New order while a bill is open | Refused until the bill is reopened | decided |
| D-36 | Guest phone after a table move | The device keeps access to its own visit; the old table's QR starts fresh | decided |

---

## Part 3 — For the founder

| ID | Question | Default if unanswered |
|---|---|---|
| D-37 | PITCH-READY is M10, but the owner's dashboard and reports are M11. At the pitch an owner sees the floor view and the cashier's end-of-day summary, not charts; the 30 days of demo history stays unseen until M11. Is that fine? | Keep the masterplan order; build M11 straight after M10 |

## Added during the build (2026-11-25)

- **D-38** Each module has `index.ts` (server) and `client.ts` (browser-safe); screens live in `src/surfaces`. Every staff action is an entry in one operation registry that drives routes, the typed client and the isolation suite.
- **D-39** Money is a JavaScript integer number of paisa (safe to 90 trillion rupees), not bigint: it crosses JSON unchanged.
- **D-40** Chart colours were chosen with a palette validator; percentages sit in the legend, not on the bars, to keep contrast.
- **D-41** Translations are one file per namespace per language; a unit test keeps keys and arguments in step.
- **D-42** Demo panes read the live stream with their own header; the demo console shows two phones full height beside kitchen and cashier instead of a strict 2x2.
- **D-43** Login and demo-code limits count failures only (20 per address, 8 per account in 15 minutes) instead of 10 attempts per address: a whole café logs in from one address at the start of a shift.
- **D-44** Errors go to Sentry through a 60-line sender instead of the SDK.
- **D-45** Backups are written with Node alone (COPY format, one snapshot) because the bundled PostgreSQL has no pg_dump; `--pg-dump` remains available.
- **D-46** Playwright uses an installed Chrome locally; CI downloads Chromium. New packages must be a day old (`minimumReleaseAge`).
- **D-47** Live settings live in `.env.live`, not `.env.production.local`: Next.js loads the latter by itself in every local production build, so a rehearsal on the laptop would have talked to the live Supabase project.
- **D-48** Connections to any database that is not on this machine are always encrypted, whatever the address says (`src/core/db/ssl.ts`).
- **D-49** Replaces D-08 for now: the first Supabase project is in Tokyo (`ap-northeast-1`), because the dashboard offered the founder only the general "Asia-Pacific" choice. Server functions run beside it (`hnd1`), so each page pays the distance once and not once per query. From Lahore, Tokyo is about 190 ms away and Mumbai about 73 ms. Moving later means a new project, `pnpm db:backup` and `pnpm db:restore`, copying the image files, and `bom1` in `vercel.json`.
- **D-50** A much richer, animated front end, asked for by the founder on 2026-11-26; it widens §19.1 ("calm") for the website and the guest app. Rules kept: staff screens move only to show that something changed, never to delay it; only transform, opacity and clip-path are animated; every motion has a still version for `prefers-reduced-motion`, and the hero can be paused. No animation library: `src/components/motion.tsx` (rolling digits, lists that move, flights into the cart, sheets pulled down to close) plus sampled springs in `globals.css`, so guests download almost nothing extra (§10.4).
- **D-51** The website's hero is a wall of tiles on a canvas that turns from the site's own QR code into demo dishes and a service bell. Its pictures are the drawn demo dishes reduced to 39 × 39 tiles (`wall-data.ts`); the code is made from `NEXT_PUBLIC_APP_URL` at build time.
- **D-52** The demo dishes are redrawn as richer vector art (`src/pipeline/demo/art.ts`): still our own drawings, no photos, only in the demo restaurant (rule 14). The few on the website come from the same drawings.
- **D-53** `pnpm cloud:password` writes the Supabase database password into both addresses of `.env.live`, escaped, and tries them, because pasting it by hand went wrong three times.
- **D-54** The assistant and the menu import use Claude Haiku 5.5 unless `AI_MODEL_CHAT` / `AI_MODEL_VISION` say otherwise: about Rs 0.45 per guest question against about Rs 17 on Opus 5.5 (2026-11-28 prices), chosen by the founder for cost. Haiku has no server-side fallback, so that option is sent only to models that support it. If imports of hard menus come out poor, set `AI_MODEL_VISION=claude-sonnet-5-5`.
- **D-55** A Gemini adapter (`AI_PROVIDER=gemini`, plain REST generateContent, no SDK), at the founder's request, so the assistant can start on Google's free tier with `gemini-3.5-flash-lite`. Free-tier limits are per Google project and were reported in October 2026 at about 15 requests a minute and 500 a day for Flash-Lite (not stated on Google's own pages); one guest question takes one to three requests. When the allowance is used up the guest gets the offline assistant's answers. On the free tier Google may use and read the questions, so the privacy page says so. Past the free tier, Claude Haiku 5.5 ($0.10/$0.50 per million tokens) is cheaper than paid Flash-Lite ($0.30/$2.50).
- **D-56** The demo café shows real food photos instead of drawings, at the founder's request (2026-11-29). All 44 are openly licensed for commercial use (CC BY, CC BY-SA, CC0 or public domain, found through Openverse from Wikimedia Commons, Flickr and Rawpixel), cropped square, stored in `src/pipeline/demo/photos` with `credits.json`, and credited on `/credits`, which also says our cropped versions keep each original licence (needed for the 28 CC BY-SA photos). Chosen by hand: no brand logos, nothing that is not halal. Only the demo restaurant uses them (rule 14).
- **D-57** Feedback after the meal (founder's request, 2026-11-29). New branch setting `feedback`: `reviewUrl` (any https link, normally the restaurant's Google review link) and `alertAtOrBelow` (stars; 0 = never, default 2). The review link is shown to **every** guest who rates, whatever the stars: Google's review policy forbids "review gating" (asking only happy guests), and a restaurant caught doing it can lose its reviews. What protects the restaurant instead is speed: a low rating while the visit is still PAID (guest at the table) emits `feedback.low`; the outbox handler makes a `check_table` staff task (new task type, priority 3) that the waiter app shows with the stars and the comment. Closed visits make no task. The owner reads the last 20 comments in Reports. The demo's review link points at Google's Business Profile help pages, not at any real listing.
- **D-58** Upselling (founder's request, 2026-11-29), kept inside the existing order and bill flow so the tested bill maths did not change. (1) **Goes well with**: `menu_item_pairings`, up to three per item, published with the menu (`SnapItem.pairs`); shown on the item sheet and as "Goes well with your order" in the cart. (2) **Meal deals** are ordinary menu items (a combo such as Zinger + fries + drink, routed like any dish) with a new `compare_at_paisa` "normal price"; the guest sees it struck through with the saving. No bundle-matching engine: restaurants here already sell deals as their own menu line. (3) **Timed deals** (happy hour): `menu_deals` + `menu_deal_targets` (items or whole categories), a percentage (1–90 %), days and a window in branch time that may run past midnight (it belongs to the day it started). They are published with the menu like every other menu change. `priceLine(menu, line, at)` applies the best deal on at that moment, the same code in the browser and on the server; the server prices at order time, so a guest who saw the old price gets PRICE_CHANGED instead of a surprise. Order items keep the list price, the deal id and the deal's name, and the bill line carries the name ("Mango Shake · Happy hour"). New flag `menu.deals` (in every plan). Migrations 0003 (tables) and 0004 (RLS, composite keys).
- **D-59** Stamp card by phone number (founder's request, 2026-11-29). New module `loyalty` (reads platform and config only), flag `loyalty.stamps` (Growth, Trial, Demo), branch setting `loyalty` (off by default; stamps for a reward, smallest bill that earns, reward amount). Cards are per restaurant, shared by its branches. **The number is never stored**: `phone_hash = HMAC(GUEST_COOKIE_SECRET, "loyalty|org|+923…")` (a different key in every org) plus the last four digits and an optional first name; the guest ticks consent first. Numbers are normalised (0300-1234567, +92 300…, 0092…) so every spelling finds the same card; only Pakistani mobiles are accepted. A visit is linked to a card by the guest on the bill tab, or by the cashier for them. The outbox handler on `payment.succeeded` adds one stamp per paid bill over the minimum (a partial unique index makes it once-only; joining after paying counts too). **Only the cashier spends a reward** (`bill.discount` permission, bill still DRAFT): stamps are spent and a `discount_amount` adjustment with `source = 'loyalty'` is added in one transaction; loyalty rewards do not count against the cashier's discount limit; one reward per bill; removing it gives the stamps back. Events are append-only (`stamp`, `reward`, `reward_undone`). The guest's own phone remembers the number in local storage to save typing. The privacy page says what is kept.
- **D-60** Takeaway and order-ahead (founder's request, 2026-11-29). A branch gets one **takeaway point**: a table row with `kind = 'takeaway'` in its own "Takeaway" area, with a normal QR token, so the counter QR, the printed sheet and an Instagram/WhatsApp link all work the same way. Visits gain `kind`, `pickup_name`, `pickup_at`; the "one live visit per table" index now covers dine-in visits only, and `liveVisitAtTable` ignores takeaway visits, so a counter holds any number of live visits while every dine-in rule stays as it was. At the takeaway point a guest's device finds only its own visit; the first order must give a name, and may give a pickup time inside the branch's window (`takeaway.leadMinutes` to `aheadHours`, order-ahead can be switched off), checked by the server. New takeaway visits follow the branch's normal approval rule, so a manager can call back before the kitchen starts. Staff counter orders at the point each start a new visit. Kitchen tickets, the waiter's lists and the cashier show "Takeaway · name · time" instead of a table; the cashier lists one row per takeaway visit plus the point itself. The guest sees "Order N is ready. Collect it at the counter." Flag `ordering.takeaway` (every plan), branch setting off by default. Not done: payment before cooking (needs the online payments of item 1), and the floor plan still shows the takeaway point as a single tile.
- **D-61** Payments that confirm themselves (founder's request, 2026-11-29). Provider payment methods now hold **the restaurant's own merchant credentials**, sealed with AES-GCM (`details.sealedCredentials`, key from `GUEST_COOKIE_SECRET`), typed once by the owner and never sent back to a browser or written to the audit log; a test-mode switch (on by default) points at the provider's sandbox. Adapters get the merchant account per payment; a notification is checked with the keys of the restaurant whose payment it names. A new outbox job (`payment-status`, every 30 s) asks the provider about each provider payment still PENDING after 20 s (up to 6 h old); only an explicit success counts, and it goes through exactly the same once-only, amount, currency and reference checks as a signed notification (`verification_source = 'provider_inquiry'`). The guest's return from the provider's page (`/api/pay/return/[provider]`) trusts nothing in the request: it asks the provider itself, then shows the receipt, which says paid only when confirmed (rule 7). **JazzCash** (hosted checkout, HMAC-SHA256 secure hash with the integrity salt, IPN, payment inquiry) and **Easypaisa** (Easypay hosted checkout, AES request hash, IPN link followed only to Easypay's own HTTPS hosts, transaction inquiry) are written from the patterns their merchant guides describe; neither guide is public, so both are marked **unverified** in the admin until a restaurant's sandbox account has been tried. Raast needs a bank or PSP partner (for example one that offers Raast QR collection with an API); until then the restaurant's own Raast QR stays on the static QR with cashier check. Settings → Payments: choose Demo, JazzCash or Easypaisa.
