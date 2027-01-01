# Runbook

Written for the founder. Commands are typed in PowerShell inside the project folder.

## If the system is down (print this page)

**Restaurant**
1. Keep serving. Write orders on paper: table, items, time.
2. Kitchen: orders already on the screen stay visible. Work through them.
3. Check the Wi-Fi. Turn on a phone hotspot and connect the kitchen tablet to it.
4. Take payment as usual. Keep the slips.
5. When it is back: reload each screen. Enter missed orders with **Take order** (waiter) or **Add order** (cashier), then bill and close the tables.
6. Phone the founder: what you see, since when, one screen or all.

**Founder**
1. Open `https://YOUR-DOMAIN/api/health`. `"ok": true` means the app and database work; the problem is the restaurant's internet.
2. `503` or no answer: check status.vercel.com and status.supabase.com. If both are green, look at the latest deployment in Vercel and choose **Promote** on the previous one.
3. One restaurant only: `/platform` → the restaurant → Health and Emergency switches. `/platform/system` shows stuck jobs; press **Run again**.
4. Something is sending bad orders: `/platform` → restaurant → **Stop phone orders**. Staff keep working.
5. AI misbehaving or costing too much: **Stop the menu assistant**.
6. Write down what happened and when.

## Run it on this computer

| What | Command |
|---|---|
| Install | `pnpm install` |
| Everything, light on memory | `pnpm preview` (builds the first time; `pnpm preview --build` after changes) |
| For development | `pnpm dev` |
| Demo data | `pnpm db:seed:demo` (prints the staff logins) |
| Refresh the live demo | `pnpm db:reset:demo --production`. It empties the Demo Café first and then rebuilds it, which took 22 minutes from Pakistan on 2027-01-01 (the database is in Tokyo). **Do not stop it halfway, and do not run it shortly before a pitch.** Stopped by accident: run it again. |
| Plans and your founder login | `pnpm db:seed` (prints the password once) |
| All checks | `pnpm check` |
| Browser tests | `pnpm test:e2e` |
| Stop the database | `pnpm db:stop` |

The local database needs nothing installed. Its files are in `%LOCALAPPDATA%\restaurant-platform-pg`.
A build that says it crashed on exit is a Node 26 bug on Windows; it retries by itself. Installing Node 24 LTS removes it.

## First deployment

On the founder's laptop PowerShell refuses `pnpm` ("running scripts is disabled"): type `pnpm.cmd` instead. The security setting stays as it is.

**1. Supabase** (supabase.com): new project, region **South Asia (Mumbai)**, strong database password. Pick it from the *specific* regions: the general "Asia-Pacific" choice lets Supabase decide and may give Tokyo, and a project cannot be moved later.
Use a password of letters and digits only. Copy from *Connect*: the **Transaction pooler** address (port 6543) and the **Session pooler** address (port 5432), and put the password in place of the square brackets and everything in them. `pnpm cloud:password` repairs both addresses (brackets left in, symbols in the password) and tries them; `--copy` puts the finished `DATABASE_URL` on the clipboard for Vercel. Copy from *API keys*: project URL, publishable key, secret key.

**2. Settings file.** `pnpm cloud:setup --new` writes `.env.live` (never committed) with every secret already made. Paste the Supabase values and your email into it. **Never change `GUEST_COOKIE_SECRET` later**: it signs sessions and demo QR codes. Leave `ALLOW_LOCAL_PROVIDERS` empty.

**3. Prepare Supabase**

```powershell
pnpm cloud:setup
```

It checks the settings, applies migrations, creates the file buckets, tests them, and schedules the sweeper. Fix anything marked PROBLEM and run it again. `pnpm cloud:setup --check` only looks.

**4. GitHub**: make an empty private repository in the browser (no README), then `git remote add origin …` and `git push -u origin main`. Git on the founder's laptop already has a GitHub login, so `gh auth login` is not needed. CI runs by itself.

**5. Vercel**: import the repository. Settings → Environment Variables → *Import .env* → choose `.env.live`, Production only (previews must not touch live data). If Vercel gives a different `.vercel.app` address than expected, put it in `NEXT_PUBLIC_APP_URL` first. Set `ENABLE_EXPERIMENTAL_COREPACK=1` so it uses the right pnpm. Deploy, then add the domain.
Use a paid plan for real customers; the free one does not allow commercial use.

**6. Seed** (once). `--production` makes any script read `.env.live`.

```powershell
pnpm db:seed --production
```
```powershell
pnpm db:seed:demo --production
```
The first prints your founder password once. The second prints the demo staff logins.

**7. First login**: `https://YOUR-DOMAIN/platform` → set up the second step with an authenticator app → change the seeded password.

**8. Prove it**: walk through `docs/PITCH_CHECKLIST.md` on the live domain with a real phone on mobile data.

## Every later release
1. `pnpm check`, then push. CI must be green.
2. If there is a new file in `drizzle/`: `pnpm db:backup --production`, then `pnpm cloud:setup`, then deploy. Migrations only add; they never drop in the same release.
3. After deploying: `/api/health`, then one test order in the demo restaurant.

## Backup and restore
- Supabase keeps its own daily backups on paid plans. Also run `pnpm db:backup --production` weekly and copy the file off this computer. It holds staff and sales data: keep it private.
- Prove it monthly: `pnpm db:restore-test` restores the newest file into a throwaway database, compares every row count, checks bills against payments, and deletes it. Last run 2027-01-01 on a live backup: 98 tables, 44,339 rows, 1,598 bills matched.
- **Real restore**: new Supabase project → fill `.env.live` → `pnpm cloud:setup` → `pnpm db:restore backups/<file>.sql.gz --production` (refuses a database that already holds a restaurant) → change the Vercel variables → redeploy. Uploaded photos live in Supabase Storage and are copied separately.

## Regular care
- Weekly: `/platform/system` (no stopped jobs), AI cost, a backup.
- Monthly: restore test, `pnpm audit --prod`, record subscription payments.
- A staff member leaves: their manager switches off the login the same day.
- Joke orders from a photo of a QR: refuse with "Nobody at this table"; that phone is blocked for 12 hours. A mistake: Floor → Blocked phones → **Unblock**. If it goes on: pause the table, or Tables and QR → **Replace QR** and print the new one.
- A friend cannot join a table: the code is on the first phone under **Our orders**, and on the waiter's Tables tab. After too many wrong tries, approve their order instead. A branch that does not want codes: Settings → "New phones need the table code" off.
- A leaked secret: make a new one in Supabase or Vercel, redeploy. A new `CRON_SECRET` also needs `pnpm cloud:setup`.

## A restaurant outside Pakistan (D-89)

1. Founder console, **Plans**: choose the currency under "Prices in" and type the three prices. Without them the restaurant sees "Ask us" instead of a price.
2. Make the restaurant as usual (create wizard, or "Invite to a trial"). Choose its **country**; the currency follows. Where a country has several time zones, choose the one of that branch.
3. Chosen wrongly? Founder console, the restaurant, **Country and currency**: possible until its first order. Check the menu prices afterwards, their numbers stay the same.
4. Set its tax in Admin, Taxes. The product has no ready-made tax rates for any country.

## A restaurant leaves
`/platform` → restaurant → **Export all data** → give them the file → status **Cancelled** → within 7 days of an export, **Delete for ever** by typing its code.

## After changing the site's address

The database calls the site every 15 seconds (`sweep`, pg_cron + pg_net) at the address that was current when `pnpm cloud:setup` ran. An old address that redirects loses the Authorization header, so every sweep is refused (401) and escalations, approval expiry, payment status checks and report rollups stop running on their own. After any domain change: update `NEXT_PUBLIC_APP_URL` in `.env.live` and Vercel, then run `pnpm cloud:setup` again. `pnpm cloud:setup --check` now reports a sweeper that calls the wrong address or gets refused.

## Turning on the owner's WhatsApp summary (D-76)

1. In Meta Business Manager, create a WhatsApp Business account and add a phone number (not one already used on the WhatsApp app).
2. Create a message template, category Utility, language English, named for example `daily_summary`, body:
   `{{1}}` newline `{{2}}` newline `Open: {{3}}`. Wait for approval.
3. Make a permanent access token (System user with `whatsapp_business_messaging`).
4. In Vercel, Production: `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_ID` (the phone number ID, not the number), `WHATSAPP_SUMMARY_TEMPLATE=daily_summary`. Redeploy.
5. Each owner or manager needs their mobile number on their profile (sign-up asks for it). Test from Back office, Daily summary, Send it to me now.

## An owner lost the phone with their authenticator app (D-83)

Another owner or admin can reset it on the Team page (shield icon). If there is no one else: `pnpm reset:two-step <their email> --production`. They log in with their password only and can turn two-step login on again from their menu. The reset is in the audit log.

**Forgot password, and reset emails are not set up yet** (no email provider, so "Forgot password?" says it cannot send): run `pnpm reset:password <their email> --production` on the founder laptop. It prints a new password once; give it to them privately and ask them to change it. Logged in the audit log. After 8 wrong tries in 15 minutes the login refuses even the right password for 15 minutes, so wait that out first.
