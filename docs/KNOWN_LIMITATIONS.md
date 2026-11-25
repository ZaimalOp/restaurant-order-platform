# Known limitations

- **Supabase adapters (login, files, realtime) are written but have never run against a real project.** Everything verified so far used local login, local files and server-sent events.
- **Anthropic adapter not tried with a real key.** It asks for server-side model fallbacks. The offline assistant understands set patterns, not free conversation.
- Menu import without an AI key returns a fixed sample.
- A bill has one tax rate, taken from the payment method chosen. A bill paid partly in cash and partly by card is not split between two rates; how that should be taxed was itself disputed in July 2026. Ask the tax adviser.
- Online payment is a mock provider only. A live provider needs a merchant account.
- Error reporting to Sentry is a small sender of our own; tested for format, not against Sentry.
- Urdu interface text is machine-drafted. Privacy and terms are templates awaiting a lawyer.
- Guests poll (4 s with an active order, 15 s otherwise, as the masterplan sets), so "sold out" can take up to 15 s to appear on an idle phone; an order for it is refused at once.
- A printed QR can be photographed. A first order needs staff approval, but while a table is open anyone with its code can add to it or see its running bill. Staff can block a phone, pause the table or replace the QR; "staff open every table" is the strictest setting.
- Kitchen auto-print needs a browser in kiosk-printing mode. What it prints is tested; a real printer is not.
- Phone alerts for waiters are best effort (the phone's own rules apply).
- Rate limits trust `x-forwarded-for`, which is correct behind Vercel and spoofable on a server exposed directly.
- `pnpm db:backup` saves data; the schema is the migrations. Uploaded images are not in it.
- On the founder's Windows laptop (Node 26, little free memory) `next build` sometimes loses a worker as it exits (a Node 26 bug). `pnpm preview` and `pnpm test:e2e` retry by themselves; Node 24 LTS does not have it.
