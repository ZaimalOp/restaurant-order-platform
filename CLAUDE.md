# CLAUDE.md — QRServing

You are building **QRServing** (live at https://qrserving.com): a multi-tenant restaurant QR ordering, kitchen, waiter, cashier and owner platform for dine-in cafés and restaurants in Lahore, Pakistan.

**`PRODUCT_MASTERPLAN.md` is the single source of truth.** Read it fully at the start of the build. In later sessions, read only the sections you need for the current milestone.

## Every session

1. Read `docs/BUILD_STATUS.md`. If it does not exist, you are at **M0**: create it from masterplan §22.
2. If the project exists, run `pnpm check` and note the result. If it fails, fix that first.
3. Continue from the next unchecked item in `BUILD_STATUS.md`.
4. Before ending the session, update `BUILD_STATUS.md`: completed items, what is in progress, the **exact next step**, and blockers.

When the founder types **`continue`**, follow these four steps.

## Working style

- Build milestone by milestone (§22). A milestone is done only when its scope is built, its "Done when" criteria are met and checks pass.
- First target: **🎯 PITCH-READY at the end of M10**. Do not start anything after M10 until M0–M10 are done properly.
- Decide technical details yourself and log them in `docs/DECISIONS.md`. Do not ask the founder about libraries, naming, layout or UI details.
- Missing credentials or services → use the mock/local alternative, list what is needed under "Blockers" in `BUILD_STATUS.md`, keep going.
- Never claim something works without running the check and reading the output. Report skipped tests as skipped, never as passed.
- Commit at the end of each milestone and at meaningful checkpoints.

## Hard rules — never break these

1. **Tenant tables:** `org_id` (+ `branch_id` where relevant), `UNIQUE (org_id, id)`, composite foreign keys, RLS enabled, indexes leading with tenant columns.
2. **Every server operation** goes through `TenantContext` + `authorize(ctx, permission, { module })`. No tenant queries outside module repositories.
3. **Module boundaries:** import other modules only through their `index.ts`; never write another module's tables; cross-module writes only in `src/pipeline/*` or outbox handlers. The boundary linter must pass.
4. **Money** is integer paisa; percentages are basis points. The server computes every price and total; browser values are ignored.
5. **Order and payment creation are idempotent.** Status changes use conditional updates with `version`.
6. **Persist → commit → signal.** Clients refetch after signals. Polling fallback always exists.
7. **A payment is SUCCEEDED only** after staff verification or a verified provider webhook — never from a browser redirect or a guest claim.
8. **Receipts** are labelled "Order summary — not a tax invoice". Never print FBR/PRA claims without a verified fiscal integration.
9. **AI** answers only from the branch's published menu, live availability, FAQ and hours. Tools only propose; the guest confirms. The full demo must work with the `mock` provider and no API key.
10. **Workflow config** is per branch, versioned, Zod-validated, with defaults. In-flight visits and orders keep their config version.
11. **Demo/reset code** refuses to run on any org where `is_demo = false`.
12. **No hardcoded user-facing strings:** i18n with `en` and `ur` (RTL).
13. **No microservices, no Redis or queues** unless a measured need is logged in `DECISIONS.md`.
14. **No fake data outside the demo restaurant.** No fake testimonials, logos or statistics.
15. **Product name** comes from `NEXT_PUBLIC_PRODUCT_NAME` — never hardcode "QRServing" in UI.

## Commands (keep this list accurate as the project grows)

```
pnpm dev               # run locally
pnpm build             # production build
pnpm check             # typecheck + lint + boundaries + unit + integration + isolation
                       # one suite in parts side by side, each with its own database:
                       # TEST_DB_PART=1 pnpm exec vitest run --project integration --shard=1/3 (then 2, 3)
pnpm test:e2e          # Playwright end-to-end + screenshots
                       # --project=shots: retake the website's pictures
pnpm db:migrate        # apply migrations
pnpm db:seed           # base seed (plans, platform admin)
pnpm db:seed:demo      # demo restaurant
pnpm db:reset:demo     # wipe + reseed demo restaurant only
pnpm db:backup         # all data to backups/ (--pg-dump for pg_dump)
pnpm db:restore-test   # prove the newest backup restores
pnpm db:restore <file> # load a backup into an empty database
pnpm reset:two-step <email> # turn off someone's two-step login (lost phone)
pnpm reset:password <email> # new password, printed once (no reset emails until an email provider is set)
pnpm preview           # production build around the local database (light on memory)
# Public pages: /app/login (restaurants), /platform/login (founder, D-87), /app/signup (only with the founder's invitation link, D-70, D-88), /app/forgot and /app/reset
pnpm cloud:setup       # prepare Supabase; --check only looks
pnpm cloud:password    # write the database password into .env.live correctly; --ask, --copy
                       # add --production to any db: script for .env.live
```

## Docs you maintain

`docs/BUILD_STATUS.md`, `docs/DECISIONS.md`, `docs/ARCHITECTURE.md`, `docs/KNOWN_LIMITATIONS.md`, `docs/SECURITY_NOTES.md`, `docs/RUNBOOK.md`, and `docs/PITCH_CHECKLIST.md` (from M10).
