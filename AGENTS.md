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
| Email | Brevo — **NOT integrated yet** | OTP codes are shown on screen (`devCode`) for now |
| Legacy | Google Apps Script backend | replaced by Supabase; reference code kept in `src/data/gasBackendCode.ts` |

**The build:** `npm run build` bundles `lib/backend/vercel-entry.ts` (+ all of
`lib/backend/`) into a single plain-JS file `api/router.js` with esbuild
(`--packages=external --format=cjs`). Vercel runs that file as the only API
function. `vercel.json` rewrites `/api/(.*)` → `/api/router?_route=$1`.

**Database tables (schema public):** `settings`, `app_users`, `members`,
`transactions`, `audit_log`, `otp_codes`, `receipt_counters`,
`member_submissions`, `site_content`, `inquiries`. Schema in
`supabase/schema.sql`; one-off repair scripts in `supabase/fix-login.sql`,
`supabase/fix-grants.sql`.

**Environment variables (Vercel → Settings → Environment Variables, all
environments):** `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`,
`SESSION_SECRET`. Values live in Vercel — never commit them.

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
code shown on screen until Brevo is connected) → `POST /api/auth/verify-otp`.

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
