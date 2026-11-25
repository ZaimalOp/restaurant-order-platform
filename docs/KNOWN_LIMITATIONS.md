# Known limitations

- **Supabase adapters (login, files, realtime) are written but have never run against a real project.** Everything verified so far used local login, local files and server-sent events.
- **Anthropic adapter not tried with a real key.** It asks for server-side model fallbacks. The offline assistant understands set patterns, not free conversation.
- Menu import without an AI key returns a fixed sample.
- Online payment is a mock provider only. A live provider needs a merchant account.
- Error reporting to Sentry is a small sender of our own; tested for format, not against Sentry.
- Urdu interface text is machine-drafted. Privacy and terms are templates awaiting a lawyer.
- Guests poll (4 s with an active order, 15 s otherwise, as the masterplan sets), so "sold out" can take up to 15 s to appear on an idle phone; an order for it is refused at once.
- Kitchen auto-print needs a browser in kiosk-printing mode; printing has no automated test.
- Phone alerts for waiters are best effort (the phone's own rules apply).
- Rate limits trust `x-forwarded-for`, which is correct behind Vercel and spoofable on a server exposed directly.
- `pnpm db:backup` saves data; the schema is the migrations. Uploaded images are not in it.
- On the founder's Windows laptop (Node 26, little free memory) `next build` sometimes dies in a worker; see BUILD_STATUS for the settings that avoid it.
