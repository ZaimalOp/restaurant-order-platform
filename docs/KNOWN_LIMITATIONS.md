# Known limitations

- **Supabase: the database, migrations, file storage and the sweeper have run against the real project (2026-11-26). Supabase login and realtime have not been tried in a browser yet.** Everything else verified so far used local login and server-sent events.
- **AI adapters (Gemini and Claude) not yet tried against the real services.** On Gemini's free tier the whole platform shares one small daily allowance; past it, guests get the offline answers until the next day (Pacific midnight, 1 pm in Lahore).
- Menu import without an AI key returns a fixed sample.
- A bill has one tax rate, taken from the payment method chosen. A bill paid partly in cash and partly by card is not split between two rates; how that should be taxed was itself disputed in July 2026. Ask the tax adviser.
- Online payment is a mock provider only. A live provider needs a merchant account.
- Error reporting to Sentry is a small sender of our own; tested for format, not against Sentry.
- Urdu interface text is machine-drafted. Privacy and terms are templates awaiting a lawyer.
- Guests poll (4 s with an active order, 15 s otherwise, as the masterplan sets), so "sold out" can take up to 15 s to appear on an idle phone; an order for it is refused at once.
- A printed QR can be photographed (D-90 limits what that is worth). What remains: someone at home can still send an order that a waiter must refuse, and can press Call waiter until blocked; a block is tied to the browser, so a private window or cleared cookies is a new phone; a waiter who approves without looking lets the order through; a guest who leaves keeps access until the visit is closed; someone who keeps typing wrong codes can use up the table's 15 tries in ten minutes, and friends then need the waiter's yes. Pause the table or replace the QR if it goes on.
- Back office (D-68): stock used is at today's average cost, not the cost of the batch actually used (no FIFO). Voiding a supplier bill does not undo the average-cost change it made. Receipt photos are read by AI only with a real AI key; without one the reading is a labelled sample. PDF receipts are not accepted, only photos. Budgets are per branch per month only.
- Offline staff screens (D-72): only actions safe to send twice wait on the device; a new bill, discount, void or refund needs the connection. A screen opened for the first time on a device needs the connection once. Kept data lives in the browser's storage, so clearing site data or a private window loses it.
- Kitchen auto-print needs a browser in kiosk-printing mode. What it prints is tested; a real printer is not.
- Phone alerts for waiters are best effort (the phone's own rules apply).
- Rate limits trust `x-forwarded-for`, which is correct behind Vercel and spoofable on a server exposed directly.
- `pnpm db:backup` saves data; the schema is the migrations. Uploaded images are not in it.
- Resetting the demo restaurant takes 9 to 10 s on the founder's laptop (measured 2027-01-01; 24 to 53 s before D-91). Not measured on the live site. `pnpm db:reset:demo --production` from Pakistan is still slow for another reason: thousands of small statements, each waiting for the database in Tokyo (RUNBOOK). Deleting a cancelled restaurant gained from the same indexes, but one with a year of real orders has not been tried: kitchen tickets and visits also have foreign keys without an index that fits, which the demo's history is too small to show.
- On the founder's Windows laptop (Node 26, little free memory) `next build` sometimes loses a worker as it exits (a Node 26 bug). `pnpm preview` and `pnpm test:e2e` retry by themselves; Node 24 LTS does not have it.
- Movement was judged from screenshots and automated runs, not on a cheap Android phone. The website QR was decoded in software, not with a phone camera. Scroll-linked effects need Chrome, Edge or a recent Safari; elsewhere the same content is simply still.

## Added 2026-12-03 (D-77 to D-80)

- Payroll is a monthly salary pro-rated by days worked. No hourly wages, overtime rates, EOBI or income-tax withholding. Payslips are printed from the browser.
- A shift belongs to the business day it started on; a night shift past the business-day start is one shift, not two.
- Food safety covers opening and closing checklists and temperatures. No HACCP plans, supplier certificates or pest-control contracts are stored. It is a record for the restaurant, not a certificate from the Punjab Food Authority.
- Sign-up offer messages are sent by staff from their own WhatsApp or email (one tap opens a ready message). There is no bulk sending: that needs the WhatsApp Business API (D-76) and approved templates.
- Wi-Fi details are shown as typed; the join-by-camera code assumes WPA/WPA2 (or an open network when the password is empty).

## Selling outside Pakistan (D-88, D-89; 2027-01-01)

- Restaurants in the United Kingdom, Ireland, United States, Canada, Australia, New Zealand, UAE, Qatar, Saudi Arabia, Malaysia and Singapore work in their own currency and time zone. Any other country needs adding to `src/core/region`. **Oman, Kuwait and Bahrain are not possible yet**: their money has three decimals.
- **Plan prices abroad are not set.** Until the founder types them in the console (Plans), a restaurant abroad sees "Ask us". The public website shows rupee plan prices only.
- **Cash rounding to 5 cents** (Canada, Australia, New Zealand, Singapore) is not built; bills there are exact to the cent and the cashier rounds the change by hand.
- **A mixed-country chain** (one owner, branches in two countries) needs two restaurants: one restaurant has one currency.
- Correcting a restaurant's country before its first order keeps the menu's price numbers: 250 rupees becomes 250 pounds until somebody changes it.
- Stamp cards and the sign-up offer take mobile numbers of the restaurant's own country only; a tourist's foreign number is refused.
- **Languages** are English and Urdu. No Arabic, French or Malay.
- **Tax and payment:** one tax profile with free rates works anywhere, but there is no link to any country's fiscal system (Saudi ZATCA, Quebec sales recording and others), and no online card payment outside the Pakistani wallets.
- Founder totals of AI use are counted by Pakistan's day.
- An invitation link for a trial cannot be taken back before its 14 days end.
