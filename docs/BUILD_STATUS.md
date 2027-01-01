# Build status

Last updated: 2027-01-01. When the founder types `continue`: run `pnpm check`, then start at **Exact next step**.

## Where it stands

| Milestone | State |
|---|---|
| M0–M8 foundations, tenancy, menu, floor, ordering, kitchen, service, billing, payments | Done |
| M9 AI menu assistant | Done with the offline provider. The Anthropic adapter is written, not tried with a real key |
| M10 demo console, AI menu import, 15-minute trial, marketing site | Done locally, end to end. **Not deployed**: needs the founder's accounts (Blockers) |
| M11 reports, M12 platform console | Done |
| M13 Urdu, accessibility, performance | Done (Urdu read by the founder 2026-12-04), except a full Lighthouse performance score |
| M14 hardening: suites, CSP, limits, backup and restore test, export, PIN lock, split bill, CI, documents | Done, except the first real restaurant |
| M15 optional modules | Not started |

## Last verified results (2026-11-25, final code)

- `pnpm check`: typecheck, lint, boundaries, unit 67, integration 81, isolation 129 **all pass**. In the last full run 16 integration tests failed because the laptop ran out of memory ("out of memory", "scrypt derivation failed"); run again with the preview stopped, all 81 passed. Stop the preview before running checks.
- `pnpm test:e2e`: golden path 1, flows 12, screens 9 — **all passed**. 144 pictures in `docs/screenshots/m10`; no sideways scrolling, no serious or critical accessibility finding.
- Lighthouse, mobile: guest menu accessibility 100, best practices 100 (hidden from search on purpose). Urdu landing page: accessibility 98 (its one finding was fixed afterwards), best practices 100, SEO 100. Performance is not part of that tool.
- Guest menu on a slow-4G, 4x-slower-CPU profile: first paint 1.2 s, largest paint 1.5 s, layout shift 0.003. Blocking time measured 183 ms and 512 ms on a busy laptop: measure again after deployment.
- `pnpm db:backup` and `pnpm db:restore-test`: passed (70 tables, 21,824 rows, 1,467 bills matched).
- `pnpm audit --prod`: no known vulnerabilities.
- Not verified, because it needs accounts or hardware: Supabase adapters, `pnpm cloud:setup` beyond its settings check, Vercel, CI on GitHub, a real AI key, Sentry, phone alerts, real phones, a real printer.

## 2027-01-01 (late night): every restaurant its own look (D-92)

- New page **Design** for owners (Restaurant → Design, before "Brand and colours"): pick one of ten styles, add logo and colours, write your own words. Under "More options": lettering, menu layout, header, links, cards, table cards, kitchen and staff screens. The preview is the real guest app with the restaurant's own menu; guests see nothing until Save.
- Seen on the guest's phone, receipts, printed table cards, the kitchen and (if wanted) all staff screens. English and Urdu, with a Nastaliq lettering for Urdu titles.
- Onboarding: "Make it look like your restaurant" is the first step of Getting started (optional); the founder picks a style in the create wizard and the 15-minute trial.
- Restaurants that choose nothing, and the Demo Café, look as before. No migration.
- Fixed with it, older than this work: after ordering, the guest's phone could take up to 15 s to show the waiter's approval, because the quiet 15 s wait was still running. Now it looks every 4 s from the order on (seen after 1 to 3 s, before 8 to 10 s).
- **Open, older than this work:** in one full browser run the guest's page stopped answering a few seconds after an order (the same as once after D-90). Not seen again in about 60 repeats of the same steps, with and without the test recorder; the laptop was short of memory both times. Cause not proven. Worth watching on two real phones.
- Checks (2027-01-01, local, final code): typecheck, lint, boundaries, unit 165 (25 new), integration 171 (7 new), isolation 208 pass, run in parts. Browser tests on the final build: golden path 1, flows 19, screens 11, **31 of 31 pass**. The run before it had 2 failures: a colour warning on the style tiles (the dark phone picture ran on, hidden, behind the name; it now ends where it is seen to end) and the freeze below.
- Seen in pictures: all ten styles in both languages, phone sizes from 320 px, every option, the whole owner's way in English and Urdu, guest order, receipt, waiter, kitchen, floor, cashier, table cards, Getting started, create wizard, trial. Not tried: real phones, a real printer. On a 320 px phone a long word in the name can break in two.

- **Live since 2027-01-01** (founder: "put it live once the tests pass"): backup `2027-01-01T17-59-12` (98 tables, 44,339 rows, restore test passed), no migration, commit 8820a58. Checked afterwards, reading only: health, the public, login and demo pages answer, Design asks for a login, only the Design preview may be shown in a frame (and only by our own site), the Demo Café's guest page looks as before in English and Urdu (the banner's dishes are slightly smaller), no page errors, no runtime errors. Not checked on the live site: the Design page signed in, and an order.

**Exact next step:** the founder opens Design on the live site as an owner and tries a full order on two real phones (watch for the freeze above). Then, on the founder's word, a restaurant's own web address (`order.theirsite.com`): details under D-90 below. Waiting on the founder: plan prices abroad (Plans), `RESEND_API_KEY` and `EMAIL_FROM` in Vercel, then a redeploy.

## 2027-01-01 (night): demo reset in about 10 s (D-91) — **live**

- Three resets in a row on this laptop: 36.5, 40.3 and 24.2 s before; 9.7, 9.0 and 8.7 s after. Causes and the idea that did not work are in D-91.
- Migration 0032 only adds or replaces indexes, so it may run before or after the code. Building them holds up new stock and bill rows for a moment; the live tables are small.
- Cancelling an order looks up its stock about ten times faster; taking an order and making a bill cost the same as before.
- Checks (2027-01-01, local): typecheck, lint, boundaries, unit 140, integration 164, isolation 207 (3 new) pass, run in parts and not with one `pnpm check`. On a local production build: Reset through the app 9.7 and 8.3 s, the demo console test (its wait is back to 40 s) and the golden path pass. The other browser tests were not run again.
- Went live 2027-01-01 (founder: "put that live"): backup `backups/2027-01-01T16-07-43.sql.gz` (98 tables, 44,339 rows, restore test passed), migration 0032, then commit 40b1688. No table was open and no real restaurant had an order in the last 24 hours.
- Checked afterwards, reading only: public, demo and login pages answer, no runtime errors, and the live database uses the four new indexes.
- Not done: the live Demo Café was not reset, so the Reset button's time on the live site is unknown (the server stops it after 120 s). Deleting a cancelled restaurant with a year of orders was not tried (KNOWN_LIMITATIONS). The CI run on GitHub was not read.

## 2027-01-01 (evening): table protection (D-90) — **live**

- Each phone waits for the waiter with its own card. A joke order from a photo of the QR no longer blocks the table, shows on the real guest's screen, or gets approved with theirs.
- An open table is closed to new phones: they see "This table is already open" and nothing else (no orders, bill, Wi-Fi) until they type the 4-digit table code or a waiter approves their order. The code is on the first phone (Our orders) and on the waiter, floor and cashier screens.
- Refusing with "Nobody at this table" blocks that phone for 12 hours on every table of the branch; managers can unblock on the floor screen.
- Branch setting "New phones need the table code", on by default, also for existing restaurants.
- Fixed with it: a refused or expired order vanished from the guest's screen (now it stays for 30 minutes with the reason); a guest whose table was moved could not order for the new table.
- QR print sheets have no Urdu lines where the branch's menu has no Urdu.
- The Wi-Fi password shows after the first yes, not while the order still waits.
- Checks (2027-01-01, local): typecheck, lint, boundaries, unit 140, integration 164 (20 new), isolation 204 (1 new) pass. End to end on a local production build: golden path 1 and flows 19 (one new: a friend with the code, a joker refused and blocked). In the full run 17 of these 20 passed; two tests still expected the old rules (a guest at a table the waiter opened now needs the code; Wi-Fi only after approval) and were updated, the third waited 40 s for the demo reset, which takes 28 to 53 s on this laptop, and now waits up to 75 s. Those three passed when run again. Screens in both languages with the accessibility scan: 11, of which 9 passed in the full run; the other two (one test, English and Urdu) also expected the Wi-Fi before approval and passed after the same change.
- One earlier golden run stopped after 2 minutes with the guest's page not answering. It did not come back in 3 later golden runs on a fresh demo, 13 rounds of the same guest steps or the picture runs; the laptop was short of memory. Cause not proven. Worth a look on a real phone.
- Seen in pictures, local build, English and Urdu: waiter, guest, floor, cashier, settings, print sheet.
- Went live 2027-01-01 (founder: "Put it live"): backup `backups/2027-01-01T11-47-09.sql.gz` (98 tables, 44,225 rows, restore test passed), migration 0031, then commit 5bef944. No table was open at that moment.
- Checked on the live Demo Café with headless Chrome as three guest phones and the waiter's commands run from a script: 17 of 17 (separate cards, code, refusal with reason, a blocked phone can neither order nor call, block lifted). No page errors, table left free. Not tried on real phones, and the staff screens themselves were not clicked on the live site.
- `pnpm db:restore-test` could not read a live backup (Supabase's login table has more columns than the local stand-in). Fixed: the throwaway copy gets the extra columns first.

**Next step noted then** (the current one is at the top): the founder tries a full order on two real phones. Then, on the founder's word, a restaurant's own web address (`order.theirsite.com`): guest pages and QR codes of one restaurant, staff pages refused there, its front page sent to the restaurant's website; needs the domain added in Vercel and one DNS record at the restaurant. Press Reset once on the live `/demo`, well before a pitch, and note how long it takes. Waiting on the founder: plan prices abroad (Plans), `RESEND_API_KEY` and `EMAIL_FROM` in Vercel, then a redeploy.

## 2027-01-01 (later): every restaurant in its own currency and time zone (D-89)

- Twelve countries: Pakistan, United Kingdom, Ireland, United States, Canada, Australia, New Zealand, UAE, Qatar, Saudi Arabia, Malaysia, Singapore. Choosing the country (create wizard, trial, or the owner's own sign-up form, which starts with the country of their device) sets the currency; branches pick one of that country's time zones.
- In the restaurant's money and on the branch's clock: guest menu, cart, bill, receipt, assistant, cashier, back office, reports, CSV files, daily summary, loyalty, starter menu, settings. Stamp cards read mobile numbers by country. JazzCash and Easypaisa stay in Pakistan.
- Founder console: a country column, "Country and currency" on each restaurant (changeable until its first order), and plan prices per currency (Plans, "Prices in"). **No prices abroad are filled in**: a restaurant there sees "Ask us".
- Pakistani restaurants and the Demo Café are unchanged: same defaults (tested), same amounts in every older test.
- Fixed on the way, older than this work: four features had no name on the plan and Features screens (takeaway, deals, loyalty, stock). A test now checks that every feature has one.
- **Live since 2027-01-01** (founder: "put that live"): backup `2027-01-01T10-03-26` (98 tables, 44,225 rows, not restore-tested), migration 0030, then commit 7a34d0e. Checked afterwards, reading only: public and login pages answer, the Demo Café's guest page is in rupees, all 6 restaurants are PK/PKR, no runtime errors.
- Checks (2027-01-01): typecheck, lint, boundaries, unit 140, integration 144, isolation 203 pass. End to end on a local production build: golden path 1, flows 18 (one new: a London restaurant from invitation to a bill paid in pounds), screens 11 in both languages, all pass. Integration and isolation ran before the last text and label fixes; one line (small numbers on a chart's scale) came after the browser runs and is covered by a unit test only.
- Seen in pictures, local build: London, Perth and Dubai restaurants, guest, cashier, owner and founder screens, sign-up in English and Urdu, receipts. 75 staff and owner screens searched for rupee or Pakistani wording: none.

## 2027-01-01: international look, trials by invitation (D-88)

- Website: burgers, fries, shakes, pasta and cakes instead of chai and desi dishes; no "Lahore" or rupee wording in the selling text; new product pictures from the Demo Café (`pnpm test:e2e --project=shots`). The Demo Café's menu opens with burgers and keeps every Pakistani dish.
- "Start free" is gone. The website and login page say "Book a demo" (WhatsApp). `/app/signup` opens only with an invitation: founder console, Restaurants, "Invite to a trial" (one email, 14 days, one restaurant).
- Pitch deck and `docs/PITCH_CHECKLIST.md` say the same.
- Selling abroad became possible the same day: see D-89 above.
- Fixed on the way, both only in Urdu on phones and both older than this change: the sign-up form was pushed out of sight by its hidden anti-bot field; and once a guest had called a waiter, the page became 40 px too wide and dishes could no longer be added (the button's shine effect). Each has a test now.
- Checks (2027-01-01): typecheck, lint, boundaries, unit 113, integration 134, isolation 203 pass. End to end on the final build: golden path 1, flows 17, guest and new screens in both languages 5, all pass. The staff, owner and platform screens (6) passed on the build just before the last one-line fix to the guest page and were not repeated after it.
- Live (commit 39088b7): home in both languages, login, the locked sign-up page and the new pictures checked; no runtime errors. The live Demo Café was rebuilt with the new menu order. Not checked live: making an invitation in the founder console (it needs the founder's login; tested in a browser on the local build).

## 2026-12-04: two logins, pitch deck

- D-87: founder login at `/platform/login` (platform staff only), restaurant login at `/app/login`. Live and checked: `/platform` sends logged-out visitors to `/platform/login`, a non-founder founder-login gets 401. `pnpm reset:password` added for lockouts (no reset emails yet).
- The founder's email also owns a self-signed-up test restaurant ("buttg"), so the restaurant login opens it; the founder login opens the console.

## 2026-12-04 (later): founder updates

- Founder login works on the live site (with the authenticator step).
- **Plan prices confirmed** by the founder: Small Rs 3,999, Standard Rs 5,999, Growth Rs 9,999 + Rs 3,999 per extra branch, Chain Rs 6,999 per branch; set-up Rs 5,000 (Rs 10,000 per branch on Growth and Chain). Already in `scripts/lib-plans.ts` (D-81), on the live database (read back 2026-12-04) and on the deck's pricing slide. Nothing to change.
- **Urdu screens read** by the founder: done.
- **Vercel secrets** switched to Sensitive by the founder. Found on reading the settings back: `DATABASE_URL` now exists for **Preview only**, not Production. The running deployment still has it; the next deployment would have no database, and previews would reach live data. Fixed by the founder: read back on 2026-12-24 as Production only.
- **Resend** account set up by the founder; `RESEND_API_KEY` and `EMAIL_FROM` still not in Vercel on 2026-12-24. After they are in and a redeploy: try "Forgot password" on `/app/forgot` with a real address.
- Live check: `/api/health` ok (version 396c075), `pnpm cloud:setup --check` all ok, no runtime errors in 24 hours.
- Parked by the founder: WhatsApp summary, JazzCash/Easypaisa. Paid Vercel plan, legal review and `docs/GO_LIVE_CHECKLIST.md` when the first restaurant signs.
- Still open before a pitch: the checklist on a real phone with mobile data and a printed QR; demo waiter and kitchen logins tried live by the founder.
- `pnpm check`: typecheck, lint, boundaries, unit, isolation 203 pass; integration 129/131 in the full run, the 2 failures were "scrypt derivation failed" from low memory and the file passes alone (20/20). e2e: "people see only their own screens" and "founder: wizard" pass on a fresh build.
- Updated pitch deck (claude.ai artifact "QRServing pitch") and `docs/PITCH_CHECKLIST.md`.

## Pitch rehearsal (2026-11-30)

Whole owner story and every growth feature run against the live Demo Café; all worked. The live sweeper had been refused (401) since the address change, because it still called the old address and the redirect dropped its key; fixed, and `pnpm cloud:setup --check` now catches it (RUNBOOK: "After changing the site's address"). Lighthouse and slow-phone results in `docs/PITCH_CHECKLIST.md`. Still for a person: a real phone on mobile data, a printed QR, a fluent Urdu reader.

## Payment method with the bill request (2026-11-30)

Live (6671338): the guest picks Cash / Card / QR with each method's tax before asking for the bill; the cashier sees it and the bill uses it; the guest can switch until something is paid (D-67). Fixed: a "guest says they paid" task no longer stays in the waiter app when the bill is paid another way (D-66). Checked live at DHA: all six steps passed. With tax-inclusive prices (the demo) the total stays the same and only the tax inside changes; a restaurant that adds tax on top (Settings → Taxes, prices exclude tax) sees different totals per method.

## Back office and tax on top (2026-12-02)

New back office for owners and managers (D-68): profit and loss, expenses with monthly bills and budgets, suppliers with what is owed, supplier bills that bring stock in, a to-buy list sent on WhatsApp, a full stock count, waste with reasons, and stock history. Demo Café tax is now added on top (cash 16 %, card 8 %). Checks before the push: typecheck, lint, boundaries, unit 93, integration 113 (6 new), isolation 161 all pass; end-to-end 23 pass (one new back-office flow). The run at 00:50 found that an expense dated today was refused after midnight (business date vs calendar date): fixed, and two tests that broke during late-night deal hours now work out totals from the prices shown. Live (bfe8d80, migrations 0014–0015 applied first, Demo Café rebuilt): both branches' profit adds up (Gulberg 30 days: sales Rs 3,437,819, food cost 24.9 %, net 14.3 %; DHA net 14.5 %), 6 suppliers, 53 supplier bills, 3 monthly bills each; a test bill at DHA costs Rs 1,077 in cash and Rs 1,006 by card (tax on top); test table tidied. Vercel did not build the push by itself this time; the deployment was started from the Git connection. Not checked by a person: the Urdu text of the new screens, and the back office in a browser on the live site (staff sign-in needs a password).

## Receipt photos (2026-12-02)

Expenses and supplier bills can carry a photo of the bill (private storage, location data removed, five-minute links), and "Fill in from the photo" lets the AI fill the amount, date and payee for the person to check (D-69). Checks: typecheck, lint, boundaries, unit, integration 114, isolation all pass; end-to-end 23 pass (the owner flow now attaches a receipt). Without an AI key the reading is a labelled sample.

## Name: QRServing (2026-12-03)

The founder named the product **QRServing** and owns qrserving.com (to be linked later). The name comes from `NEXT_PUBLIC_PRODUCT_NAME` (rule 15): changed in `.env.example`, `.env.local`, `.env.live`, the code default, the e2e and Vercel settings, CLAUDE.md and the masterplan. Repository, Vercel project and database keep their technical names (`restaurant-order-platform`); the address stays tablefloww.vercel.app until the domain is linked (RUNBOOK: "After changing the site's address").

## Restaurants start on their own (2026-12-03)

Self sign-up with a 14-day trial, Getting started checklist ending in the owner's own Go live, and Forgot password by email (D-70). Checked: typecheck, lint, boundaries, unit, integration (sign-up and reset tests), isolation; end-to-end 24 pass, including: a new restaurant signs up on the marketing page, adds a dish, publishes, goes live and takes a guest order from table 1, and the checklist reaches 4 of 4.

Founder's plan from 2026-12-03, in this order, each end to end (screens, server, Urdu, tests, demo, live): owner daily summary and theft alerts; staff screens that keep working without internet; prep forecast and suggested supplier orders; supplier price tracking and supplier-bill line reading; menu pricing coach; WhatsApp messages for guests and owners; staff shifts, attendance and payroll; food safety checklists. Not now: PRA/FBR POS integration (founder: harder to set up).

## Owner's morning summary and things to check (2026-12-03)

Alerts for tables closed unpaid, voids, unusual discounts, refunds, food cancelled after cooking, missing stock, waste and reopened bills, each with who and how unusual; a morning summary by phone alert and email at each branch's hour, once a day; Daily summary tab and an alerts panel on the Overview (D-71). Checks: typecheck, lint, boundaries, unit, integration, isolation, end-to-end 24 all pass. Checked on the local demo café: the summary for yesterday shows the unpaid table (critical), the discounts (warning, Rs 2,882 against a usual Rs 722) and a void.

## Offline staff screens and Plan ahead (2026-12-03)

Staff screens open and show their last data without internet; safe actions wait on the device and are sent when the connection is back (D-72), checked end to end (a kitchen tablet accepts a ticket offline, it is sent on reconnect). Plan ahead: expected portions, ingredient needs and per-supplier orders for any coming day (D-73). Checks: all pass; end-to-end 25 pass.

## Supplier prices and bill reading (2026-12-03)

Price per kg on every supplier bill, change on the last delivery, cheapest supplier; a rise of 10 %+ is a thing to check; supplier bills can be filled from a photo (D-74).

## Menu coach (2026-12-03)

Advice per dish with suggested prices and what they add a month; one tap to use a price, then publish (D-75). On the demo café: 4 dishes over 35 % food cost, about Rs 35,000 a month.

## Exact next step (2026-12-03 list, done)

The current next step is at the top, under 2027-01-01. Last updated 2026-12-03. The founder's list is built, end to end, each with a branch on/off setting where it is optional:
- [x] Staff attendance and payroll (D-77): clock in from your phone or a shared tablet with PIN, shifts, salaries, advances, payslips; payday books Salaries.
- [x] Food safety (D-78): opening/closing checklists, fridge temperatures, printable record, missed checks in "things to check". Setting `foodSafety`, off by default.
- [x] Guest Wi-Fi, loyalty points, sign-up offer codes with expiry and a Guests list for follow-ups (D-79). Settings `wifi`, `loyalty.mode`, `welcomeOffer`, off by default.
- [x] Games while waiting (D-80). Setting `guestApp.games`, on by default.
- Migrations 0021–0026. Demo seeds all of it (Gulberg stamps, DHA points).
- Checks 2026-12-03: `pnpm check` passed (109 unit, 128 integration, 196 isolation); `pnpm test:e2e` 26/26 passed. Live: migrations 0021–0026 applied, live demo rebuilt, deploy `d33c41e` READY; on the live guest page the Wi-Fi card, sign-up offer and games show after ordering, and the memory game plays.

Done with the founder on 2026-12-03: demo checked; plan prices set (D-81, live); WhatsApp support number live on the website and the forgot-password page; Urdu reviewed for now. Left for later by the founder's choice: online payments (JazzCash/Easypaisa), hardware tests, legal review, domain.

2026-12-04: qrserving.com live as the main address (D-84); .online and .org redirect once their DNS records are in Hostinger. New hero and background (D-84).

Next: watch the live site after this deploy (founder: try the guest Orders tab at a table, the clock-in screen, Back office → Team & pay and Guests, Food safety). Then the founder-only blockers below.

## Earlier next steps (kept for reference)

1. **First deployment, under way with the founder** (`docs/RUNBOOK.md`). Agreed on 2026-11-25: Supabase free plan in "ZaimalOp's Org", Mumbai; private GitHub repository `restaurant-order-platform`; first address `https://tablefloww.vercel.app` (the one without `-psi` belongs to another Vercel account); product name stays TableFlow for now.
   - [x] `.env.live` written with every secret made here (`pnpm cloud:setup --new`); database connections forced to be encrypted.
   - [x] Supabase project `restaurant-order-platform`, in Tokyo (founder's choice, D-49); `.env.live` filled in and saved; `vercel.json` set to `hnd1`.
   - [ ] `pnpm cloud:setup`, then `pnpm db:seed --production` and `pnpm db:seed:demo --production`.
   - [x] Private repository `ZaimalOp/restaurant-order-platform`, `main` pushed 2026-11-26 with the Git login stored on this laptop. [ ] CI result not seen yet (no GitHub login for `gh`).
   - [x] Vercel project `restaurant-order-platform` linked to the repository, `ENABLE_EXPERIMENTAL_COREPACK=1` set. First build passed (Node 26 on Linux); the address is public; `/api/health` answers 503 "database unreachable" because the settings are not there yet.
   - [x] `.env.live` complete; `pnpm cloud:setup` passed on the real Supabase project (tables, row-level security, live updates, file storage, sweeper).
   - [x] New front end (D-50 to D-52).
   - [x] Demo Café shows real food photos, openly licensed and credited on `/credits` (D-56, 2026-11-29). The hero wall and the marketing dishes use them too. Live Demo Café rebuilt with the photos the same day (733 s from Lahore) and checked as a guest on the live site; photos come from the storage CDN with a one-year cache. `pnpm check` and `pnpm test:e2e` (22) passed before the push.
   - [x] Vercel `DATABASE_URL` fixed by the founder; the app now forgives pasting slips (`cleanDatabaseUrl`). `/api/health` 200, database reachable, 115 ms (2026-11-26).
   - [x] Demo Café seeded on the live database with 30 days of history (646 s from Lahore). Its staff logins are in `.env.demo-logins.txt` on the founder's laptop (git-ignored).
   - [x] Checked live as a guest: demo table menu, pictures from Supabase storage, an order placed and waiting for staff. Staff logins were not tried by Claude on the live site (they need passwords).
   - [x] Founder's platform-admin login created on the live database (2026-11-26, `pnpm.cmd db:seed --production` in the founder's terminal; Claude did not read the password).
   - [ ] Founder: log in at `/platform`, set up the authenticator app, change the password.
   - [ ] Founder: log in as a demo waiter and kitchen on the live site (`.env.demo-logins.txt`), approve the waiting order, check it reaches the kitchen live.
   - [ ] GitHub Actions result not checked (no `gh` login).
2. On the live domain: walk through `docs/PITCH_CHECKLIST.md` with a real phone on mobile data, and take a Lighthouse performance score of a guest page. That closes M10 and M13.
3. A fluent reader goes through the Urdu (screens in `docs/screenshots/m10/*-ur-*`).
4. First real restaurant: `docs/GO_LIVE_CHECKLIST.md`. That closes M14.
5. Only then M15, in the masterplan's order.

## Growth features (founder's request, 2026-11-29)

The founder chose seven of the twelve suggested improvements. All seven are built, each behind its own flag, with demo data, en/ur text and tests (D-57 to D-64). **Live since 2026-11-30**: migrations 0002–0010 applied to the live database first, then commit 37f281c deployed, then the live Demo Café rebuilt with all of it (1,862 s from Lahore). Checked live as a guest: menu, pairings in the cart, an order placed (Order 4, table 2, waiting for staff), takeaway link answers with its pickup settings. `pnpm check` passed (unit 92, integration 101, isolation 140) and `pnpm test:e2e` 22 passed before the push.

**What only the founder can do for these:** a JazzCash and an Easypaisa merchant sandbox account to try the payment adapters (they are marked unverified until then); a bank or PSP partner for Raast with automatic confirmation; a Google Business Profile review link per restaurant. Leftovers finished and live on 2026-11-30 (2018ba5, D-65): extras use stock, single cancelled items return stock, food already being made counts as waste, takeaway visits on the floor plan, stamp-card number before the bill. Still not done: payment before cooking for takeaway (needs live online payments).

- [x] 4. Feedback → Google review link for every guest who rates (no review gating: Google forbids asking only happy guests), and a manager alert for low ratings while the guest is still there; comments list for the owner.
- [x] 5. Upselling: "goes well with" pairings, meal deals (bundle price when ordered together), timed deals (happy hour). Server prices everything.
- [x] 7. Loyalty by phone number: stamps per paid visit, reward redeemed by the cashier; phone stored only as a keyed hash + last 4 digits.
- [x] 9. Takeaway and order-ahead: a takeaway QR/link per branch, name + pickup time, approval, "ready for pickup".
- [x] 1. Payments that confirm themselves (built; JazzCash and Easypaisa unverified until a sandbox account is tried): real JazzCash / Easypaisa adapters with each restaurant's own merchant credentials; confirmed only by signed notification or server status check. Cannot be tried without merchant accounts.
- [x] 6. Stock and recipe costing: ingredients, recipes, automatic deduction, low-stock alerts, auto sold-out, food cost %.
- [x] 11. Owner insights: menu engineering, busy hours, speed, feedback, weekly summary to copy into WhatsApp.

## Switching on real AI

- Two adapters: `gemini` (free tier, default `gemini-3.5-flash-lite`, D-55) and `anthropic` (default Claude Haiku 5.5, D-54). Needs the founder's key in Vercel as `AI_API_KEY`, then `AI_PROVIDER` set and a redeploy.
- **Live with Gemini since 2026-11-29**: the founder put the key in Vercel. Checked on the live demo table: "kuch spicy dikhao 900 tak, chicken" got a Roman Urdu answer from the model (not the offline fallback) naming three real menu items under Rs 900, in about 15 s. On Google's free plan Google may read the questions; the privacy page says so. The Anthropic adapter is still untried with a real key.

## Blockers: what only the founder can do

- **Email for password resets** (D-70): a Resend account (free plan) and, once qrserving.com is linked, its DNS records, then `RESEND_API_KEY` and `EMAIL_FROM` (for example `QRServing <noreply@qrserving.com>`) in Vercel. Until then "Forgot password" offers the WhatsApp support number (`NEXT_PUBLIC_CONTACT_WHATSAPP`).
- **WhatsApp summary for owners** (D-76): a WhatsApp Business account, an approved template and a token (RUNBOOK: "Turning on the owner's WhatsApp summary").
- **Domain qrserving.com**: add it to the Vercel project, then follow RUNBOOK "After changing the site's address" (the sweeper address must change too).

1. **Supabase** project (Mumbai): URL, publishable key, secret key, the two connection addresses, all into `.env.live`.
2. **GitHub**: private repository, so CI runs.
3. **Vercel**: import the repository, environment variables, domain.
4. **Domain** and **WhatsApp number** (until then the landing button leads to `/demo`).
5. Optional: AI key, VAPID keys for phone alerts, Sentry DSN.
6. ~~Plan prices~~ confirmed 2026-12-04 (see above). Earlier note: (`/platform/plans`, all 0). Proposed on 2026-11-28 in the sales playbook (claude.ai artifact 2bdA4V1sx3WTm5JE85GJKa): raised on 2026-11-29 at the founder's request: Small Rs 3,999 (new plan), Standard Rs 5,999 (= Starter), Growth Rs 9,999 + Rs 3,999 per extra branch, Chain Rs 6,999 per branch from 4 (new plan); setup Rs 5,000 (Rs 10,000 per branch on Growth and Chain), waived for yearly payment; waiting for the founder to confirm, legal review of privacy and terms, the Urdu reader, real phones and a real printer, the product's final name.

## Run it here

`pnpm preview` (builds the first time; `pnpm preview --build` after changes). Demo at `/demo`; the code is `DEMO_ACCESS_CODE` in `.env.local`. A build worker that "crashed on exit" is a Node 26 bug on Windows and retries by itself.
