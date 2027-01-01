# Pitch checklist

## Before leaving
- [ ] Laptop charged, phone hotspot ready, browser at 100% zoom, notifications off.
- [ ] Run `pnpm cloud:setup --check`: every line "ok", including "Sweeper: scheduled, and the site accepts it".
- [ ] Open the site and `/demo`. Press **Reset**. Wait for "Demo is fresh".
- [ ] Press **Scan table 1** and scan with your own phone.
- [ ] Click **Start shift** in the kitchen pane so the sound works.

## The ten-minute story
1. Owner scans table 1 with **their** phone, switches to Urdu, orders a chai and a Zinger. Point out the real photos, "Goes well with" in the cart, and (3–6 pm) the happy-hour price on shakes.
2. Waiter pane: **Approve**. Kitchen pane: Accept, Start, Ready. Waiter pane: Served. The owner's phone follows each step.
   *If they ask "what if someone orders from home with a photo of the QR?"*: scan table 1 with a second phone. It sees "This table is already open" and nothing else. Order on it: the waiter gets a separate card; refuse with "Nobody at this table" and that phone is blocked. Then show the table code on the first phone (Our orders).
3. Owner taps **Call waiter**. Show it arrive with a sound.
4. Ask the assistant: "kuch spicy dikhao 900 tak, chicken".
5. On the bill tab the owner gives their mobile number for the **stamp card**. While waiting: show the Wi-Fi password, sign up for the **welcome offer** (name, number, email, birthday → a code with an end date), and play one round of a game.
6. Owner asks for the bill. Cashier: Make bill, Issue bill. Owner chooses the payment QR and taps "I've paid". Show that the bill is **not** paid until the cashier verifies. After paying the card shows a stamp.
7. Owner rates the visit 2 stars: the waiter app shows "Check on this table". Then show the Google review link (offered to everyone).
8. Open the takeaway link (Tables → Takeaway) on the phone: name, pickup time, the kitchen sees "Takeaway · name · time".
9. Press **Simulate a busy evening**, then show Reports → Insights (stars and dogs, food cost, the WhatsApp summary) and the Stock page (Zinger's cost, mango pulp running low).
10. Design (owner login → Restaurant → Design): ask "what kind of place are you?", tap that style and watch the phone change, then "Match my logo" and type their own greeting. Show a table card and the kitchen in the same look. **Press Undo, not Save**, so the demo keeps its look.
11. Closer: `/platform/trial`. Their café's name, photos of their menu, and they scan their own café. Or send them an invitation: founder console, Restaurants, **Invite to a trial**, their email, then copy the link or send it on WhatsApp (14-day trial). Nobody can start a trial without your link (D-88).

Slides for this story: the "QRServing pitch" deck (claude.ai artifact, December 2026), slide 13 is this run order.

## Say honestly
- Order summaries are not tax invoices; their till stays the official one.
- Money goes to their own account; the platform never holds it.
- JazzCash and Easypaisa online payments are ready to be tried with their merchant sandbox account; until then the cashier confirms QR payments.
- Without an AI key the import shows a sample menu, marked as such.

## Last rehearsal (2026-11-30, live site, Claude)
- Whole story run against the live Demo Café (DHA branch): scan, order, approval, kitchen, serve, call waiter, assistant (answered from the menu in 4.1 s), bill, guest claim not counted as paid, cashier verify, stamp after paying, low rating → task, review link, takeaway with name, stock taken once per order and returned on cancel, insights. All steps worked.
- Found and fixed on the live system: the sweeper was calling the old address and was refused every 15 s (escalations, approval expiry, payment checks and rollups only ran when another request came in). It now calls tablefloww.vercel.app and is accepted.
- Lighthouse (mobile): home page accessibility, best practices, SEO 100. Guest table page accessibility and best practices 100 (SEO low on purpose: table pages are hidden from search).
- Slow phone (Slow 4G, 4× slower CPU): guest menu largest paint 1.9 s, layout shift 0.
- Not done by Claude: a real phone on mobile data, a printed QR, a fluent Urdu reader.
