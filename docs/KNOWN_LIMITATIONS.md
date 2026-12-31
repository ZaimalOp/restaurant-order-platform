# Known limitations

- **Supabase: the database, migrations, file storage and the sweeper have run against the real project (2026-11-26). Supabase login and realtime have not been tried in a browser yet.** Everything else verified so far used local login and server-sent events.
- **AI adapters (Gemini and Claude) not yet tried against the real services.** On Gemini's free tier the whole platform shares one small daily allowance; past it, guests get the offline answers until the next day (Pacific midnight, 1 pm in Lahore).
- Menu import without an AI key returns a fixed sample.
- A bill has one tax rate, taken from the payment method chosen. A bill paid partly in cash and partly by card is not split between two rates; how that should be taxed was itself disputed in July 2026. Ask the tax adviser.
- Online payment is a mock provider only. A live provider needs a merchant account.
- Error reporting to Sentry is a small sender of our own; tested for format, not against Sentry.
- Urdu interface text is machine-drafted. Privacy and terms are templates awaiting a lawyer.
- Guests poll (4 s with an active order, 15 s otherwise, as the masterplan sets), so "sold out" can take up to 15 s to appear on an idle phone; an order for it is refused at once.
- A printed QR can be photographed. A first order needs staff approval, but while a table is open anyone with its code can add to it or see its running bill. Staff can block a phone, pause the table or replace the QR; "staff open every table" is the strictest setting.
- Back office (D-68): stock used is at today's average cost, not the cost of the batch actually used (no FIFO). Voiding a supplier bill does not undo the average-cost change it made. Receipt photos are read by AI only with a real AI key; without one the reading is a labelled sample. PDF receipts are not accepted, only photos. Budgets are per branch per month only.
- Offline staff screens (D-72): only actions safe to send twice wait on the device; a new bill, discount, void or refund needs the connection. A screen opened for the first time on a device needs the connection once. Kept data lives in the browser's storage, so clearing site data or a private window loses it.
- Kitchen auto-print needs a browser in kiosk-printing mode. What it prints is tested; a real printer is not.
- Phone alerts for waiters are best effort (the phone's own rules apply).
- Rate limits trust `x-forwarded-for`, which is correct behind Vercel and spoofable on a server exposed directly.
- `pnpm db:backup` saves data; the schema is the migrations. Uploaded images are not in it.
- On the founder's Windows laptop (Node 26, little free memory) `next build` sometimes loses a worker as it exits (a Node 26 bug). `pnpm preview` and `pnpm test:e2e` retry by themselves; Node 24 LTS does not have it.
- Movement was judged from screenshots and automated runs, not on a cheap Android phone. The website QR was decoded in software, not with a phone camera. Scroll-linked effects need Chrome, Edge or a recent Safari; elsewhere the same content is simply still.

## Added 2026-12-03 (D-77 to D-80)

- Payroll is a monthly salary pro-rated by days worked. No hourly wages, overtime rates, EOBI or income-tax withholding. Payslips are printed from the browser.
- A shift belongs to the business day it started on; a night shift past the business-day start is one shift, not two.
- Food safety covers opening and closing checklists and temperatures. No HACCP plans, supplier certificates or pest-control contracts are stored. It is a record for the restaurant, not a certificate from the Punjab Food Authority.
- Sign-up offer messages are sent by staff from their own WhatsApp or email (one tap opens a ready message). There is no bulk sending: that needs the WhatsApp Business API (D-76) and approved templates.
- Wi-Fi details are shown as typed; the join-by-camera code assumes WPA/WPA2 (or an open network when the password is empty).

## Added 2027-01-01 (D-88): not ready to be sold outside Pakistan yet

- **Money is rupees only.** `formatPaisa` always prints Rs, new restaurants are created with PKR, and the plans are billed in rupees. A restaurant abroad would see rupee prices on its own menu.
- **Time.** A branch has its own time zone, but dates on several staff, receipt and founder screens are still written in Pakistan time.
- **Languages** are English and Urdu. No Arabic, French or Malay.
- **Phone numbers** for the stamp card and sign-up offer are read as Pakistani numbers.
- **Tax and payment:** one tax profile with free rates works anywhere, but there is no link to any country's fiscal system (Saudi ZATCA, Quebec sales recording and others), and no online card payment outside the Pakistani wallets.
- An invitation link for a trial cannot be taken back before its 14 days end.
