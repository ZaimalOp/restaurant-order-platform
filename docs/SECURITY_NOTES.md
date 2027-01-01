# Security notes

## Keeping restaurants apart

1. Every tenant table carries `org_id` (and `branch_id`), `UNIQUE (org_id, id)` and **composite foreign keys**: a row that points at another restaurant cannot be stored.
2. All access goes through `TenantContext` + `authorize`. A context cannot be built without a membership (or an audited support session).
3. Row-level security is on for every table and denies by default. A browser session can read only its own signals, restaurant, branches, membership and profile.
4. The isolation suite (129 tests) calls every operation as restaurant A with restaurant B's ids, swaps guest tokens, reads as each database role, and checks realtime, config failure, suspension, AI budget and demo safety.

## People and sessions

- PINs are scrypt hashes. Passwords are scrypt hashes locally and kept by Supabase Auth in production. Guest and local session tokens are stored only as hashes.
- Guest, founder second-step and demo cookies, and the local staff session, are `HttpOnly`, `SameSite=Lax` or stricter, `Secure` on https. The Supabase staff session is readable by our own pages, because live updates need it; the Content-Security-Policy is what protects it.
- Commands also check `Origin` and `Sec-Fetch-Site`.
- Login limits count failures: 20 per address and 8 per account in 15 minutes. A wrong username fails like a wrong password.
- The founder console needs a second step (TOTP) in production; the secret is sealed with AES-GCM and a code works once. To anyone else the console answers "not found".
- Support sessions need a reason, last 60 minutes, open one restaurant, show a banner, and are in the restaurant's own activity list.
- Idle till and manager screens lock behind a PIN. The lock protects an unattended screen; the server still checks every action.

## Money

- Prices and totals are computed on the server. Values from a browser are only compared, to warn about a change.
- A bill becomes paid only when a cashier records or verifies money, or a provider webhook with a valid signature and the right amount arrives. A guest's "I've paid" is a claim and nothing more.
- Discounts need a permission, a reason and stay under the role's limit. Refunds, voids and force-closes need a reason. All are in an audit log that the database refuses to change or delete.
- No card numbers anywhere.

## Input and output

- The database connection is always encrypted unless the database is on the same machine. Supabase signs with its own authority, so the certificate chain is not checked; add its root certificate if that is ever required.
- Zod on every input. SQL is parameterised; there is no `dangerouslySetInnerHTML` and no `eval`.
- Content-Security-Policy with a nonce on app pages; only demo panes and the Design page's preview (`/app/<org>/admin/look`, D-92) may be framed, only by us.
- Uploads: short-lived signed targets, size and type limits, images decoded and re-encoded (location data is dropped). Private files are served through signed links only.
- CSV export defuses spreadsheet formulas. Redirects after login accept only our own paths.
- Logs are JSON with identifiers; anything that looks like a secret is redacted. Error reports carry no people and no contents.

## AI

It sees one branch's published menu, availability, FAQ and hours, and nothing else. It has no tool that changes anything: it proposes, the guest confirms. Prices it mentions are checked against the menu. Prompt-injection and cross-restaurant attempts are tested. Allergy questions always send the guest to staff.

## Guests and privacy

No name, number or email is asked for. The device code is different per restaurant and lasts 12 hours. Chat is deleted after 30 days.

A QR code is a public address, not a key: assume it was photographed (D-90). Scanning an open table shows that it is open and nothing else. Orders, bill, Wi-Fi password and stamp card need the phone to be let in, by the visit's four-digit code or a waiter's yes. The code is made with `crypto.randomInt`, dies with the visit, opens only its own table, and is never sent to a phone that is not in. Every try counts before the code is compared (6 per phone, 15 per table in ten minutes), so an hour of guessing at one table finds it with a chance of less than 1 in 100. A blocked phone is refused even with the right code. Tested through the real API in `tests/isolation`.

## Pakistani data-protection law (looked up 2026-11-25)

No comprehensive data-protection act was found in force. The Personal Data Protection Bill 2023 was approved by the Cabinet but sources up to August 2026 still call it pending, and the commission it would create does not exist; a separate draft Data Governance Policy went to consultation in June–July 2026. Check again before launch and ask a lawyer. The system already keeps what such a law would ask for: little data, a stated purpose, short retention, separation by restaurant, export and deletion.
Sources: [Recording Law](https://www.recordinglaw.com/world-laws/world-data-privacy-laws/pakistan-data-privacy-laws/), [DLA Piper](https://www.dlapiperdataprotection.com/index.html?t=law&c=PK), [Dawn, August 2026](https://www.dawn.com/news/2021159).

## Demo

Reset and seed refuse any restaurant without `is_demo`, in code **and** in the database function, and the flag cannot be changed after creation. Pane tokens work only inside the demo restaurant they name.

## Dependencies

Versions must be a day old before they can be installed, install scripts are allow-listed, and CI runs `pnpm audit`. On 2026-11-25 there were no known vulnerabilities in production packages.

## Open points

- Rate limits read `x-forwarded-for`. Vercel sets it; a server exposed directly must be behind a proxy that does the same.
- An outside penetration test has not been done.
- Deleting a guest's data on request is manual (by visit), through the founder.

## Stamp-card numbers (D-59)

Guests' mobile numbers are kept only as `HMAC(GUEST_COOKIE_SECRET, "loyalty|<org>|<+92 number>")` plus the last four digits. Changing `GUEST_COOKIE_SECRET` therefore makes every existing stamp card unfindable (guests start again at zero). Do not rotate it casually; if it must change, keep the old value available and re-key the cards first. Sign-ups are rate limited per device (5 per 10 minutes), so a phone cannot be used to probe numbers.

## New tables in later migrations (D-64)

A migration that adds tenant tables calls `SELECT app.adopt_tables();` (RLS on, browser access revoked, tenant keys) and then **must** call `SELECT app.regrant_browser_reads();`, or live updates on staff screens stop. The isolation suite fails if this is forgotten.

## Self sign-up and password resets (D-70)

- Sign-up needs an invitation (D-88): the link carries an end date and two HMACs (keyed with `GUEST_COOKIE_SECRET`), one over the date and one over the date and the invited email. The server checks both before anything else, so strangers cannot create restaurants, learn whether an email has an account, or use up the sign-up limits. Changing `GUEST_COOKIE_SECRET` cancels every open invitation. Behind it: 3 sign-ups a day per address, 40 an hour for the whole site, a hidden bot field. It refuses an email that already has a login, so nobody can attach someone else's account to a restaurant they create. New restaurants start with guest ordering off.
- Reset links: 32 random bytes, only their SHA-256 kept, 30 minutes, one use, and using one cancels every other open link for that person. The request answer is the same whether or not the email has an account. Limits: 10 an hour per address, 3 an hour per email. The reset page sends no referrer, so the token never leaks to another site.
- The `password_resets` table has row-level security on and no browser grants.

## Offline staff screens (D-72)

- The service worker caches only built files and staff page shells, never API answers. Data kept for offline use sits in the browser's localStorage, per restaurant and branch, and is deleted on log-out together with the page copies and any waiting actions (the person is warned first, so nothing is sent later under someone else's login).
- Waiting actions are replayed through the same authorised operations as live ones: the server checks permission, tenancy and state again, and idempotency keys stop a payment or order being recorded twice.

## Sign-up offer contact details (D-79)

`guest_signups` holds a guest's name, mobile, email and birthday in plain text, because the restaurant needs them to follow up. Only guests who ticked the consent box are stored; the box says what the restaurant may do. RLS and composite keys as every tenant table; the list and CSV need `finance.manage`; the device hash is never sent to the browser. "Remove" wipes the details and keeps only that a code existed. Codes are 8 characters from a 31-letter alphabet (about 40 bits), wrong codes are rate-limited per branch, and a code is used with a conditional update so two tills cannot both use it.

## Staff PIN on a shared clock-in screen (D-77)

The clock-in screen runs on a logged-in staff device and asks for the person's own PIN, checked on the server with the same five-try lock as screen unlocking (`checkPinOf`). The screen shows only names and who is in.

## Two-step login for staff (D-83)

The authenticator secret is sealed with the server key on the person's profile; codes are checked server-side with a one-time step (a code cannot be replayed) and rate-limited per user (8 tries in 5 minutes). The `staff_mfa` cookie is HttpOnly, signed with the user's id and an expiry, and cleared at logout. Every staff API request and page checks it. Turning it off needs a current code; a reset by someone else follows the same role rules as resetting a password and is audited.

## The restaurant's own look (D-92)

- Only `org.settings.edit` may read or change it. No free CSS or HTML: every value is a choice from a list, and the page's style sheet is written from our own tables.
- Typed words are shown as text. Links are stored in a tidy form and built by us; other schemes, addresses with a user name in them and look-alike hosts are refused. They open with `noopener noreferrer`.
- The cover photo is re-encoded like every menu photo, from that restaurant's own upload folder; a path sent by the browser is ignored.
- The preview uses no table, no guest session and no guest token, and refuses every command in the browser.
- A restaurant's own website link is not checked for what it contains: it is their address, shown on their own page.
