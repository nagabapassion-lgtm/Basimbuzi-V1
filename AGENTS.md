# AGENTS.md — SC Basimbuzi Club System

> **Read this file first, every session, before changing anything.**
> It is the shared memory for every AI agent (and human) working on this repo.
> When you finish a session, you MUST append to the Session Log at the bottom
> and update the "Current State" numbers if they changed. See
> "Maintenance Protocol" below.

---

## 1. What this project is

Receiving/finance management system + public website for **SC Basimbuzi**, a
football club in Kampala, Uganda. All money is **UGX**. Staff issue receipts
(inflows) and expense vouchers (outflows); the dashboard tracks the club's
liquid balance; members have a directory with dues tracking; there is a public
website with fixtures/news/merch and a member portal.

**Users:** the club treasurer/owner (nagabapassion@gmail.com) and 3 staff
issuers. Non-technical users: every change ships as a zip they extract into
their GitHub Desktop clone, commit, push — Vercel deploys automatically.

## 2. Architecture

| Layer | Tech | Notes |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript SPA | `src/` |
| Backend | Serverless functions on Vercel | source `lib/backend/`, **deployed artifact `api/router.js` (committed!)** |
| Database | Supabase (Postgres + Auth) | project ref `oyuzefarbssrezozenhd` → `https://oyuzefarbssrezozenhd.supabase.co` |
| Hosting | Vercel, Hobby plan | `https://basimbuziv1.vercel.app` |
| Email | Brevo (transactional, API v3) — **integrated 2026-12-05, feature-flagged** | With `BREVO_API_KEY` set: OTP codes + receipt emails are sent for real. Without it: OTP codes are shown on screen (`devCode`) — deleting the key rolls the feature back. **From address is rewritten by Brevo** to `…@<id>.brevosend.com` (free-mail senders cannot carry SPF/DKIM); display name "SC Basimbuzi" + Reply-To stay ours. Templates live in `lib/backend/email.ts`: **table layout + inline styles only**, colours from the club crest (navy `#1e3a8a`, gold `#f59e0b`) + app accent blue `#2563eb`. **The club is BLUE, not green.** |
| Legacy | Google Apps Script backend | replaced by Supabase; ALL GAS code/UI removed from the repo 2026-12-05 (docs keep historical mentions; the `coveredGasReceipts` wire field stays, always `[]`) |

**The build:** `npm run build` bundles `lib/backend/vercel-entry.ts` (+ all of
`lib/backend/`) into a single plain-JS file `api/router.js` with esbuild
(`--packages=external --format=cjs`). Vercel runs that file as the only API
function. `vercel.json` rewrites `/api/(.*)` → `/api/router?_route=$1`.

**Database tables (schema public):** `settings`, `app_users`, `members`,
`transactions`, `audit_log`, `otp_codes`, `receipt_counters`,
`member_submissions`, `site_content`, `inquiries`. Schema in
`supabase/schema.sql`; one-off repair scripts in `supabase/fix-login.sql`,
`supabase/fix-grants.sql`.

**Environment variables (Vercel → Settings → Environment Variables; the
Supabase trio in ALL environments, the Brevo trio in PRODUCTION only):**
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`,
`BREVO_API_KEY`, `BREVO_SENDER_EMAIL` (sc.basimbuzi@gmail.com),
`BREVO_SENDER_NAME` (SC Basimbuzi). Values live in Vercel — never commit
them. The Brevo key is the feature flag: no key → pre-Brevo behaviour.

## 3. Golden rules — things that have already broken production once

1. **`api/router.js` must be committed.** Editing `lib/backend/*.ts` does
   nothing until you re-run `npm run build` (or the esbuild command in
   `package.json`). A push with stale/missing `api/router.js` is a broken
   deployment. After building, smoke-test locally:
   `node scripts/test-generated-router.js` (9/9 must pass).
2. **Never call `signInWithPassword` on the shared `getDb()` client.** supabase-js
   keeps the user session in memory and every later table query would be sent
   with the user's token (role `authenticated` → permission denied). This
   caused login 500s and flapping `/api/health` (fixed 2026-11-26 by
   `getAuthVerifier()` in `lib/backend/db.ts` — see
   `FIX-LOGIN-POISONING.md`). Any new auth code must use `getAuthVerifier()`.
3. **ESM extension bug:** Vercel compiles TS file-by-file and keeps import
   specifiers verbatim; relative imports without `.js` crash at runtime
   (`ERR_MODULE_NOT_FOUND`). That is why everything is pre-bundled into one
   file. Never replace the bundle with multi-file `api/*.ts`.
4. **Tables created in the Supabase SQL editor do NOT get service_role
   grants automatically.** If a new table appears, run the grant block from
   `supabase/fix-grants.sql` (it also sets default privileges for future
   tables). Symptom: `/api/health` reports `permission denied for table X`.
5. **`auth.users.confirmed_at` is a generated column — never UPDATE it**
   (error `428C9`). Use `email_confirmed_at` instead.
6. **Env var changes need a Redeploy** (Deployments → Redeploy) to take
   effect on new function instances.
7. **Diagnose with `/api/health` first.** It reports every layer separately
   (project ref, each table, auth service, owner profile). If it flaps
   between ok/unavailable, suspect the session-poisoning bug (#2) or two
   deployments serving traffic.
8. **RLS:** the backend uses service_role which bypasses RLS. Manual RLS
   policies for `authenticated` in the dashboard are harmless but useless for
   the backend.
9. **A push is not a deploy — verify production actually changed.** On
   2026-12-05 a push to `main` created NO Vercel deployment (the Git⇄Vercel
   hook did not fire for that one push). Deployments looked green because the
   *Current* one was simply an older commit. After every push, confirm the
   **Source** commit of the Current deployment equals `git rev-parse HEAD`,
   and check something only the new code returns (a new `checks.*` field on
   `/api/health`, or the `assets/index-*.js` hash against a fresh local
   build). The next push triggered normally — so re-pushing is the first fix
   to try.

## 4. Current state (verified 2026-12-03)

**Money (transactions table):**
- 377 rows total (verified 2026-12-03): 361 historical inflows (2026-06-01 →
  2026-09-15, UGX 8,385,000, receipt numbers `HIST-NLL17-*`) + 9 recovered
  live receipts (`SB-2026-*`, UGX 651,000 incl. SB-2026-00066 from the CSV,
  see §5) + 7 expense vouchers (`EXP-2026-00001..00007`, UGX 1,735,000,
  imported 2026-12-03 from the old system's CSV export).
- **Total inflow: UGX 9,041,000. Total outflow (expenses): UGX 1,735,000.
  Net (opening balance 0 + inflow − outflow): UGX 7,306,000.** Expenses were
  imported from `SC_Basimbuzi_Transactions_2026-12-03.csv` (the old system's
  export the owner provided); amounts stored positive, type OUTFLOW. The 7
  vouchers were all recorded on 2026-11-21 (URSB registration, pitch hire,
  logo, success cards, turf, procurement).
- Receipt numbering: Postgres function `next_receipt_number(scope)`;
  `receipt_counters` now `SB-2026 → 66` (next receipt `SB-2026-00067`) and
  `EXP-2026 → 7` (next voucher `EXP-2026-00008`).
- **2026-12-05: live count is 378**, consistent with `SB-2026-00067` (UGX
  1,000, payer Nagaba Passion, Mobile Money, 2026-12-04 21:54 UTC), created
  by the owner while testing receipt emails. Not yet confirmed as test or
  real. If it is deleted, every figure above stands unchanged; if it is a real
  contribution, add UGX 1,000 to inflow and net. The next receipt number is
  `SB-2026-00068` either way.

**Members:** 276. Sum of `total_contributed` = UGX 9,041,000 — reconciles
exactly with the transactions INFLOW sum (verified 2026-12-03). Members
`SB-M-0272..0275` were created by live receipts (source `LIVE_RECEIPT`); their
`historical_paid` was corrected to 0 (the old export double-counted their
single payment as both historical and live). `SB-M-0276` (Ninsiima Doran
September, UGX 100,000) was created with SB-2026-00066 on 2026-12-03.

**Accounts (`app_users` + Supabase Auth):**
- nagabapassion@gmail.com — OWNER
- jotham.itungo@gmail.com — ISSUER (Treasurer JIB)
- passionwork94@gmail.com — ISSUER
- hildanamy7@gmail.com — ISSUER
Passwords are set via bcrypt in `supabase/fix-login.sql` and are known to the
club owner; **do not write passwords into the repo or this file.**

**Login system:** password login → `POST /api/auth/login` (verify password via
`getAuthVerifier()`, load `app_users` profile, 12h signed session token).
Email OTP login → `POST /api/auth/send-otp` (requires an `app_users` row;
with Brevo configured the 6-digit code is EMAILED — staff fallback: password
login) → `POST /api/auth/verify-otp`. Member portal codes:
`POST /api/me/send-code` / `POST /api/me/verify-code` (members have NO
password fallback — if the email fails they are asked to retry).
Receipt emails: created with an email address → sent automatically;
`POST /api/transactions/:receiptNumber/resend` re-sends. Every attempt is
logged to `audit_log` (EMAIL_SENT / EMAIL_FAILED) and `email_status` is set
(SENT / FAILED / QUOTA_EXCEEDED). `GET /api/health` reports
`checks.brevo: configured | not_configured`.

## 5. Data provenance & known quirks

- `data/*.json` were the migration sources and are now emptied (data lives in
  Supabase) — **except `data/reconciliation.json`, kept as the migration
  audit record**: 38 live receipts matched historical records (UGX 629,000),
  8 live receipts had no historical record (UGX 556,000) and were imported
  into `transactions` on 2026-11-26.
- Dates of recovered receipts were estimated at import; on 2026-12-03 the
  owner provided the old system's CSV export
  (`SC_Basimbuzi_Transactions_2026-12-03.csv`) with authoritative values. All
  7 recovered `SB-2026-*` rows were updated with true date/time/phone/method
  (Mobile Money)/reference/purpose; the "date unknown" flags in `notes` were
  replaced. True dates: 00034 = 2026-09-23, 00058 = 2026-10-09,
  00059 = 2026-10-09, 00061 = 2026-10-10, 00062 = 2026-10-11,
  00064 = 2026-10-21, 00065 = 2026-11-21. `SB-2026-00066` (Ninsiima Doran
  September, UGX 100,000, 2026-11-23) was in the CSV but never imported —
  inserted 2026-12-03 together with member `SB-M-0276`.
- `generated_by` on the 2026-11-26 recovered rows = "Reconciliation Import
  2026-11-26"; on the 2026-12-03 CSV rows = "CSV Import 2026-12-03". All
  recovered rows now have `payment_method` = "Mobile Money".
- The 361 historical rows come from the Mission NLL XVII fundraiser tracker
  (purposes: Spot Paid / Pre-NLL / Paid After) — they are contributions, not
  expenses.
- **Expense import path:** `scripts/import-to-supabase.mjs` also reads
  `expense_vouchers.json` / `expenses.json` / `vouchers.json` from the export
  dir and maps their rows as OUTFLOW. OUTFLOW rows without a receipt number
  fall back to `voucherNumber`, then synthesize `EXPIMP-<year>-<seq>` (never
  collides with live `EXP-<year>` numbering). It prints an INFLOW/OUTFLOW
  summary and a loud warning when the export has 0 expenses. `--dry-run`
  previews everything without writing.
- The expense pipeline (record voucher → `EXP-YYYY` receipt number → appears
  in dashboard Outflow) was verified end-to-end against production on
  2026-12-03 with a temporary test row that was deleted afterwards.

## 6. Maintenance Protocol — how this file stays alive

**Every agent session MUST do these before finishing:**

1. Append a new entry at the TOP of the Session Log (§7) using the template.
2. If database numbers changed (members/transactions/amounts/accounts),
   update §4 "Current state" with the new verified numbers and the date.
3. If you discovered a new pitfall, add it to §3 Golden rules.
4. If you added a table/endpoint/env var, update §2.
5. Never delete history in the Session Log — only prepend.

**Session Log entry template:**

```
### YYYY-MM-DD — <one-line title>
- Did: <what was changed: files, DB data, config>
- Why: <problem or feature>
- Verified: <how you know it works>
- Deploy: <what the human had to do, e.g. "pushed zip X", "no action">
- Next: <anything left open>
```

## 7. Session Log

### 2026-12-05 (c) — Email templates redesigned in club colours
- Did: rewrote the templates in `lib/backend/email.ts` (presentation only —
  send logic, exported names and handler wiring are unchanged). Table layout
  with inline styles only; navy→blue header with the crest
  (`https://basimbuziv1.vercel.app/logo.png`) in a white badge, gold divider,
  PAID / RECORDED pill, amount callout, right-aligned detail rows. Exported
  `buildOtpEmailHtml/Text` and `buildReceiptEmailHtml/Text` so templates can
  be rendered without sending. Also fixed a pre-existing quirk: the plain-text
  fallback now uses raw values, so an "&" in a purpose is no longer printed
  as `&amp;`. Rebuilt `api/router.js`.
- Why: owner feedback — the first templates were green and "really ugly";
  the club is blue.
- Verified: `npx tsc --noEmit` clean; `npm test` 31/31;
  `node scripts/test-generated-router.js` 9/9; all three templates rendered in
  a browser from the built module with dummy data; 8/8 output assertions
  (hostile payer name and OTP code escaped in HTML, clean text, no old green,
  ~6 kb per email). NOT yet verified by the agent in a real inbox.
- Deploy: agent committed and pushed to `main` after the owner said
  "continue" on the previews. Owner sees it by requesting a sign-in code or
  pressing Resend on a receipt.
- Next: (1) Sender From address — Brevo rewrites free-mail senders to
  `…@<id>.brevosend.com`; no code fix exists without a domain the club owns.
  Options given to the owner: keep as is (free), switch to Gmail SMTP with an
  app password (free, real address, new failure modes, needs 2-step
  verification), or buy a domain later (~US$10–15/yr, zero code changes).
  (2) Unresolved: Gmail shows an "Unsubscribe" link on these emails — not
  verified what Brevo does if it is clicked on a sign-in code.
  (3) `SB-2026-00067` (UGX 1,000) is still in the ledger — owner to delete if
  it was the email test, or confirm it is real.

### 2026-12-05 (b) — Full repo + production audit (no code/DB changes)
- Did: audited everything at owner's request. Git: local == origin/main
  (0e17922), clean tree. Rebuilt `api/router.js` from source — byte-identical
  to the committed bundle (no drift); `scripts/test-generated-router.js` 9/9;
  `npx tsc --noEmit` clean; `npm test` 31/31. Secret scan: no `.env` tracked,
  no real Supabase keys (MIGRATION_GUIDE.md has placeholders only), no Brevo
  `xkeysib-` key anywhere; `signInWithPassword` confined to
  `getAuthVerifier()`; `data/*.json` emptied as documented (users.json
  passwords empty).
- Why: owner asked "go through the project repo and check if everything is
  alright".
- Verified: found TWO live issues. (1) The 0e17922 push (GitHub pushed_at
  20:46 UTC) had NOT reached production after 23+ min: `/api/health` has no
  `checks.brevo` field (misc.ts adds it) and the deployed frontend asset
  (`index-wKSluMxG.js`) does not match a fresh local build
  (`index-CN1JPZ6o.js`) → the Vercel build for 0e17922 is failed/stuck, or
  the GitHub⇄Vercel hook did not fire. Owner must check Vercel → Deployments.
  (2) The GitHub repo is PUBLIC (GitHub API `"private": false`) — code,
  staff emails and financial figures are world-readable; no secrets leaked,
  but it should be made Private.
- Deploy: nothing shipped by the agent. Diagnosis refined with the owner's
  Vercel screenshots: the newest production deployment was still commit
  a8498a5 ("Refactor backend…") — 0e17922 NEVER created a deployment, so the
  GitHub⇄Vercel hook did not fire for that push (no build errors anywhere;
  the owner had also manually Redeployed a8498a5 ~21:06 UTC, which rebuilt
  the old commit and masked the problem). Owner fix path: Vercel → Settings
  → Git → reconnect `nagabapassion-lgtm/Basimbuzi-V1`; GitHub → Settings →
  Applications → Vercel → verify repo access. THIS COMMIT is the pipeline
  test: it ships 0e17922's Brevo code + this log entry, so if production
  health then shows `checks.brevo`, both the pipeline and the Brevo code are
  live. Owner still must add the 3 `BREVO_*` env vars (Production only) and
  optionally set the repo to Private.
- Next: RESOLVED same hour — this push created a deployment that went live
  ~110s later (21:37:55 UTC); health now shows `"brevo": "configured"` and
  the frontend hash matches a fresh local build, so the Git⇄Vercel pipeline
  and the Brevo integration are both confirmed working (owner had already
  added the BREVO_* env vars). Remaining: Phase D email verification (real
  OTP email to all 4 staff inboxes + mark Not-spam, test receipt with
  email_status=SENT then delete it, resend button, confirm setup tab gone);
  make the GitHub repo Private; rotate Supabase keys pasted into chat
  (standing item since 2026-11-26).

### 2026-12-05 — Brevo email integration + Apps Script code removal
- Did:
  - NEW `lib/backend/email.ts`: Brevo API v3 client (direct `fetch`, 10s
    timeout, NO new npm dependencies) + OTP/receipt HTML+text templates +
    `isBrevoEnabled()` / `brevoStatus()` / `describeEmailFailure()`. The
    result type uses a STRING discriminant (`status: 'ok' | 'error'`) —
    boolean-literal unions DO NOT narrow under this repo's non-strict
    tsconfig (no `strictNullChecks`). Do not "simplify" it back to a boolean.
  - Handlers: `auth.ts` + `me.ts` email the OTP when `BREVO_API_KEY` is set
    (response carries NO code; failure → honest 502, staff pointed to password
    login, members asked to retry); `transactions.ts` sends the receipt email
    AFTER saving the money row (email_status SENT / FAILED / QUOTA_EXCEEDED;
    a failed email NEVER blocks the receipt) and `resendReceipt` now really
    re-sends (the legacy PENDING placeholder remains only when Brevo is off);
    `misc.ts` health reports `checks.brevo`. Every send is audited
    (EMAIL_SENT / EMAIL_FAILED).
  - `env.ts` + `.env.example`: `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`,
    `BREVO_SENDER_NAME`. Keys live ONLY in Vercel (Production only) — that
    IS the feature flag and the rollback.
  - Apps Script cleanup (owner decision 2026-12-05): DELETED
    `src/data/gasBackendCode.ts` + `src/views/SetupGuideView.tsx`; removed the
    "Apps Script Backend" tab, its header title, the `#/setup` hash route,
    ActiveTab 'setup', `isValidGasUrl` (+ test), `VITE_GAS_URL`,
    `getGasUrl`/`setGasUrl`/GAS_URL storage key, and the legacy no-op routes
    `/api/config` + `/api/gas/invalidate-cache` (router.ts, server.ts,
    settings.ts, CONTRACT.md, router.test.ts). Renamed
    `api.syncAllUsersToGas` → `syncAllUsers`. De-GAS-ed staff-facing texts
    (UserManagementView banner, TransactionsView quota banner, Sidebar pill →
    "Live Database Connected"). Deliberately KEPT: historical mentions in
    docs, the `coveredGasReceipts` wire field (always `[]`), internal
    variable names that touch live merge logic.
  - Added `scripts/test-generated-router.js`: smoke-tests the GENERATED
    `api/router.js` bundle (9 hermetic checks incl. rewrite path + legacy
    routes gone). Golden rule #1 now refers to a script that really exists.
- Why: MIGRATION_GUIDE's planned next step ("Brevo email — the code hooks are
  already in place"); owner confirmed sender sc.basimbuzi@gmail.com, no
  custom domain will be bought (Brevo rewrites the From to its authenticated
  domain for gmail senders; Reply-To stays sc.basimbuzi@gmail.com — see
  BREVO-PLAN.md §4b for the anti-spam playbook). Owner asked for total Apps
  Script removal from code and frontend.
- Verified: `npx tsc --noEmit` clean; `npm test` 31/31; `npm run build`
  produced a fresh `api/router.js` (187.6 kb); `node
  scripts/test-generated-router.js` 9/9; repo-wide search shows zero GAS
  references in src/lib/server/tests/dist and Brevo present in the bundle.
- Deploy: zip `basimbuzi-brevo-email.zip` → extract into repo root → DELETE
  `src/views/SetupGuideView.tsx` and `src/data/gasBackendCode.ts` if still
  present → commit all → push. Needs the 3 `BREVO_*` env vars in Vercel
  (Production only) BEFORE verifying; without them the deploy is safe but
  email stays in on-screen-code mode. See BREVO-PLAN.md phases A/B (owner
  already did the Brevo account + sender on 2026-12-05).
- Next: Phase D verification — real OTP email to nagabapassion@gmail.com,
  test receipt email + `email_status=SENT` in DB, resend test, confirm the
  setup tab is gone; rotate Supabase keys pasted into chat (standing item);
  later: member-portal OTP deliverability once members start using codes.

### 2026-12-03 (b) — Reconciled owner's CSV export: expenses imported, dates corrected
- Did: the owner provided the old system's CSV export
  `SC_Basimbuzi_Transactions_2026-12-03.csv` (16 rows). Compared against the
  DB (`scripts/compare-csv.mjs`): 8 rows missing, 5 dates estimated. Imported
  via `scripts/reconcile-csv-import.mjs`: inserted `SB-2026-00066`
  (INFLOW 100,000, Ninsiima Doran September + new member `SB-M-0276`) and the
  7 expense vouchers `EXP-2026-00001..00007` (OUTFLOW, UGX 1,735,000 total,
  amounts stored positive); enriched all 7 recovered receipts with true
  date/time/phone/method/reference/purpose from the CSV and replaced the
  stale "date unknown" note flags; bumped counters `SB-2026 → 66`,
  `EXP-2026 → 7`. No repo file changes — DB only.
- Why: the dashboard showed 0 expenses because the old system's expense
  records only existed in this CSV; it also supplied the true dates for the
  receipts whose dates had been estimated during recovery.
- Verified: re-ran the comparison — 16/16 CSV rows now match the DB exactly
  (type, amount, date). New totals: 377 rows, INFLOW 9,041,000, OUTFLOW
  1,735,000, net 7,306,000; members sum 9,041,000 reconciles exactly.
- Deploy: no action for the data (applied directly to Supabase). The repo zip
  `basimbuzi-full-update.zip` from earlier today is unchanged and still needs
  the usual extract → commit → push.
- Next: verify the dashboard in the app shows Total Outflow 1,735,000 and
  balance 7,306,000; set a real opening balance in Settings if needed; Brevo
  integration; rotate Supabase keys pasted into chat.

### 2026-12-03 — Expense pipeline verified + importer hardened for expenses
- Did: verified the full expense (OUTFLOW) flow end-to-end against production
  (test voucher `EXP-2026-00001` created via API, appeared in ledger
  immediately with correct Outflow total, deleted cleanly; DB back to 369
  rows). Hardened `scripts/import-to-supabase.mjs`: reads expense files
  (`expense_vouchers.json` / `expenses.json` / `vouchers.json`), OUTFLOW rows
  without a receipt number fall back to `voucherNumber` then synthesized
  `EXPIMP-<year>-<seq>` instead of being silently dropped by the receipt
  filter, INFLOW/OUTFLOW summary + warning when 0 expenses, new `--dry-run`
  flag (all writes guarded). Added `EXPENSES-EXPLAINED.md` for the owner.
- Why: owner reported "dashboard values are wrong, no expenses". Diagnosis:
  the code is correct — the DB simply contains zero OUTFLOW rows because the
  old AI Studio system never exported expense records (verified: 369 rows all
  INFLOW, no EXP- prefix rows, no voucher_number rows, receipt_counters has no
  EXP scope). Receipt-generated transactions DO save correctly (8 new Oct/Nov
  rows landed post-migration).
- Verified: e2e test `scripts/test-expense-e2e.cjs` (login → create OUTFLOW →
  appears in historical-transactions → dashboard metrics show outflow →
  delete → row count restored); importer dry-run with fake export shows
  correct INFLOW/OUTFLOW mapping, fallback numbering, and both warning paths.
- Deploy: cumulative zip `basimbuzi-full-update.zip` (login-poisoning fix
  files + agent knowledge files + hardened importer + expenses guide) to be
  extracted into the repo root, committed, pushed. No DB changes were made.
- Next: get the club's expense records (June 2026 onward) — either import via
  the hardened script or record them in the app; set a real opening balance in
  Settings if the "Current Balance" KPI should include one; Brevo integration
  for real OTP emails; verify dates of SB-2026-00059/61/62; rotate Supabase
  keys pasted into chat (Settings → API Keys, then update Vercel env +
  Redeploy).

### 2026-11-26 — Login poisoning fix + data repair + agent knowledge files
- Did:
  - `lib/backend/db.ts`: added `getAuthVerifier()` (dedicated password-verification
    client). `lib/backend/handlers/auth.ts`: login uses it; `loadUserRow` /
    `provisionProfile` no longer swallow DB errors. Rebuilt `api/router.js`.
  - Imported 8 unrecorded live receipts (UGX 556,000) into `transactions`;
    fixed double-counted `historical_paid` for members SB-M-0272..0275; added
    missing live amounts to members SB-M-0057/0162/0171; recomputed
    `remaining_ugx`/`dues_status`; seeded `receipt_counters` SB-2026 → 65.
  - Restored `data/reconciliation.json` as migration audit record. Added
    `AGENTS.md` (this file) and `CLAUDE.md`.
- Why: password login returned silent 500s, OTP said "no account", and
  `/api/health` flapped — root cause was supabase-js session poisoning of the
  shared service client. Dashboard money was short by 556,000 UGX and expenses
  were absent (no expense data was ever exported by the old system).
- Verified: local bundle test — owner + issuer login 200 with token, wrong
  password 401, OTP 200 with devCode, health 15/15 ok after logins; DB sums
  reconcile (inflow 8,941,000 = members total 8,941,000).
- Deploy: zip `basimbuzi-login-poison-fix.zip` (code) and
  `basimbuzi-agent-knowledge.zip` (this file, CLAUDE.md, reconciliation.json)
  to be extracted into the repo root, committed, pushed. Data fixes were
  applied directly to Supabase — no SQL needed by the human.
- Next: Brevo integration for real OTP emails; get expense/voucher records
  from the club and import as OUTFLOW; verify dates of SB-2026-00059/61/62
  against paper receipts; rotate Supabase keys that were pasted into chat
  (Settings → API Keys, then update Vercel env + Redeploy).

### 2026-11-25 — Migration to Supabase + Vercel
- Did: migrated from GAS/localStorage to Supabase (members 275, transactions
  361 = UGX 8,385,000, settings, 4 staff accounts); created
  `api/router.js` bundle (fix for ERR_MODULE_NOT_FOUND on Vercel);
  `supabase/fix-login.sql` (bcrypt passwords + OWNER profile) and
  `supabase/fix-grants.sql` (service_role grants).
- Why: replace legacy Google Apps Script backend; live on Vercel Hobby.
- Verified: `/api/health` all layers ok; 4 accounts log in.
- Deploy: pushed by owner via GitHub Desktop.
- Next: see 2026-11-26 entry.
