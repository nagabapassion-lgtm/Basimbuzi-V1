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

**Users:** the club owner (nagabapassion@gmail.com) + 3 staff issuers + Phase D
role holders (see IMPLEMENTATION-GUIDE.md STEP 4). Roles:
`OWNER / ADMIN / ISSUER / MEDIA / TREASURER / PROCUREMENT / SECRETARY /
PRESIDENT / VICE_PRESIDENT / SPORTS_DIRECTOR` — permission defaults mirrored
in `src/types.ts` + `lib/backend/permissions.ts`, per-user overrides in
`app_users.permissions` jsonb. Non-technical users: every change ships as a
zip they extract into their GitHub Desktop clone, commit, push — Vercel
deploys automatically.

## 2. Architecture

| Layer | Tech | Notes |
|---|---|---|
| Frontend | React 19 + Vite + TypeScript SPA | `src/` |
| Backend | Serverless functions on Vercel | source `lib/backend/`, **deployed artifact `api/router.js` (committed!)** |
| Database | Supabase (Postgres + Auth) | project ref `oyuzefarbssrezozenhd` → `https://oyuzefarbssrezozenhd.supabase.co` |
| Hosting | Vercel, Hobby plan | Canonical domain `https://www.scbasimbuzi.site`; Vercel default `https://basimbuziv1.vercel.app` |
| Email | Apps Script Gmail relay (PRIMARY) + Brevo API v3 (STANDBY) | Relay = emails leave the club's real Gmail (sc.basimbuzi1925@gmail.com), setup in EMAIL-RELAY-GUIDE.md. Route = `EMAIL_PROVIDER` env; on failure/quota the other provider takes over automatically (`EMAIL_FALLBACK`). No provider configured → OTP codes shown on screen (`devCode`) |
| Legacy | Google Apps Script backend | replaced by Supabase; ALL legacy GAS backend code/UI removed from the repo 2026-12-05 (docs keep historical mentions; the `coveredGasReceipts` wire field stays, always `[]`). `EMAIL-RELAY-Code.gs` is a NEW one-file email relay (2026-12-05 b) — unrelated to the old backend, hosted in the owner's Gmail |

**The build:** `npm run build` bundles `lib/backend/vercel-entry.ts` (+ all of
`lib/backend/`) into a single plain-JS file `api/router.js` with esbuild
(`--packages=external --format=cjs`). Vercel runs that file as the only API
function. `vercel.json` rewrites `/api/(.*)` → `/api/router?_route=$1`.

**Database tables (schema public):** `settings`, `app_users`, `members`,
`transactions`, `audit_log`, `otp_codes`, `receipt_counters`,
`member_submissions`, `site_content`, `inquiries`, `user_invites` (staff
invite links, 2026-12-07 h — apply `supabase/migration-staff-invites.sql`) +
**Phase D (2026-12-05 e):**
`merch_orders`, `merch_events`, `club_documents`, `players`,
`player_contracts`, `matches`, `match_selections`, `match_stats`, `injuries`;
private storage buckets `payment-proofs` + `club-documents`. Apply
`supabase/migration-phase-d.sql` (idempotent, also merged into schema.sql).

**Environment variables (Vercel → Settings → Environment Variables; the
Supabase trio in ALL environments, the email vars in PRODUCTION only):**
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY`, `SESSION_SECRET`; email:
`EMAIL_PROVIDER` (`apps_script` default | `brevo` — the >100/day switch),
`APPS_SCRIPT_EMAIL_URL`, `APPS_SCRIPT_EMAIL_SECRET`,
`APPS_SCRIPT_SENDER_NAME`, `EMAIL_FALLBACK` (default on), `BREVO_API_KEY`,
`BREVO_SENDER_EMAIL` (sc.basimbuzi@gmail.com), `BREVO_SENDER_NAME`
(SC Basimbuzi), and `PUBLIC_SITE_URL` (`https://www.scbasimbuzi.site`).
Values live in Vercel — never commit them. With no provider
configured the app falls back to on-screen devCodes.

## 3. Golden rules — things that have already broken production once

1. **`api/router.js` must be committed.** Editing `lib/backend/*.ts` does
   nothing until you re-run `npm run build` (or the esbuild command in
   `package.json`). A push with stale/missing `api/router.js` is a broken
   deployment. After building, smoke-test locally:
   `node scripts/test-generated-router.js` (14/14 must pass).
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
9. **Private/incognito storage can be unavailable:** Android Chrome
   Incognito/private mode may deny `localStorage`. Staff auth tokens therefore
   use an in-memory fallback in `src/utils/apiFetch.ts`; `api.ts` must set that
   fallback before writing to `localStorage`. Never remove it or rely only on
   persistent browser storage for `/api/bootstrap` authorization.
10. **Never await a DB query per row in a list endpoint.** Cost scales with
   the ledger: bootstrap classified 384 transactions with 1–3 queries per
   row until the call outgrew the 8.5 s guard and every device fell back to
   offline data (2026-12-13). Bulk-load reference data once
   (`loadPayerEmailContext()` in `lib/backend/store.ts`) and classify in
   memory.

## 4. Current state (verified 2026-12-13)

**Money (transactions table):**
- 384 rows total (verified 2026-12-13 via `/api/health`): 361 historical
  inflows (2026-06-01 → 2026-09-15, UGX 8,385,000, receipt numbers
  `HIST-NLL17-*`) + 9 recovered
  live receipts (`SB-2026-*`, UGX 651,000 incl. SB-2026-00066 from the CSV,
  see §5) + 7 expense vouchers (`EXP-2026-00001..00007`, UGX 1,735,000,
  imported 2026-12-03 from the old system's CSV export) + 7 additional rows
  that have not yet been reconciled to an owner-provided export.
- **Total inflow: UGX 14,424,000. Total outflow (expenses): UGX 1,735,000.
  Net (opening balance 0 + inflow − outflow): UGX 12,689,000.** Verified
  2026-12-13 via `/api/health` + a live `/api/export/ledger.csv` pull (384
  rows). Expenses were
  imported from `SC_Basimbuzi_Transactions_2026-12-03.csv` (the old system's
  export the owner provided); amounts stored positive, type OUTFLOW. The 7
  vouchers were all recorded on 2026-11-21 (URSB registration, pitch hire,
  logo, success cards, turf, procurement).
- Receipt numbering: Postgres function `next_receipt_number(scope)`;
  `receipt_counters` now `SB-2026 → 75` (next receipt `SB-2026-00076`;
  SB-2026-00067 was deleted 2026-12-04 and the counter does not roll back) and
  `EXP-2026 → 7` (next voucher `EXP-2026-00008`).

**Members:** 296 (verified 2026-12-13 via `/api/health`). The exact
`total_contributed` reconciliation was last verified for 276 members /
UGX 9,041,000 — exactly with the transactions INFLOW sum (verified
2026-12-03). Members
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
with an email provider configured the 6-digit code is EMAILED — route chosen
by `chooseEmailRoute()` in `lib/backend/email.ts`: Gmail relay primary,
Brevo standby, automatic failover — staff fallback: password login) →
`POST /api/auth/verify-otp`. Member portal codes:
`POST /api/me/send-code` / `POST /api/me/verify-code` (members have NO
password fallback — if the email fails they are asked to retry).
**Staff passwords are self-set (2026-12-07 h):** adding a staff member takes
name/email/role only and emails a single-use 72 h link → public
`/set-password` → `POST /api/public/accept-invite` sets their OWN password
(tokens stored hashed in `user_invites`; `POST /api/users/invite` re-sends).
Guest merch ordering (2026-12-07 h): anyone can order at /merchandise without
an account; the MER reference is shown once and EVERY stage change is emailed
to the buyer — there is deliberately NO public order-search endpoint.
Receipt emails: created with an email address → sent automatically;
`POST /api/transactions/:receiptNumber/resend` re-sends. Every attempt is
logged to `audit_log` (EMAIL_SENT / EMAIL_FAILED) and `email_status` is set
(SENT / FAILED / QUOTA_EXCEEDED). `GET /api/health` reports `checks.email`
(e.g. `apps_script (fallback: brevo)` or `not_configured`) plus
`checks.brevo`.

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

### 2026-12-15 — Executive committee pages + Brevo member broadcasts (branch work, owner request)
- Did (ALL built on the owner's "cool features" brief — deployed via a GitHub
  Desktop branch `cool-features`, see DEPLOY-NOTES.txt):
  **1) Executive committee** — new `CommitteeMember`/`CommitteeSeat`
  (`PRESIDENT|VICE_PRESIDENT|MEMBER`) stored in `site_content.content.committee`
  (no DB migration). Backend: defaults + `normalizeSiteShape` + sanitizer
  (max 40 members, name/position/photo/bio sanitized, seat allow-list) in
  `lib/backend/handlers/publicSite.ts`; edited by `canManageWebsite` staff
  (CMS manager = Media Desk) via the existing POST /api/public-site flow.
  Public: About page shows President/VP tap-through cards (hidden until
  content exists) → new standalone page `/committee` (CommitteePage.tsx,
  route in PublicSiteView.tsx) shows ONLY the roster — owner requirement.
  CMS: new "Executive Committee" tab in WebsiteCmsView.tsx (list, add/edit
  modal with portrait upload + seat select enforcing one President/one VP,
  short bio).
  **2) Brevo member broadcasts** — new permission `canBroadcastMessages`
  (defaults: OWNER true, everyone else false; granted per user in the
  Administrators tab checkboxes; mirrored in lib/backend/permissions.ts),
  new ActiveTab `broadcast` + sidebar entry gated by it, new BroadcastView
  (compose: subject + markdown-lite body with toolbar, 4 accent themes,
  optional "Dear <first name>," greeting + `{{name}}` token, optional CTA
  button, LIVE preview rendered by the SAME renderer as the backend;
  recipients: quick filters (dues/gender/profile/country/school chips) +
  manual pick with search; server-verified count via preview endpoint).
  Backend: `lib/backend/handlers/broadcast.ts` — POST
  `admin/broadcast/preview` + `admin/broadcast/send` (route table additions).
  Recipients re-resolved server-side from member IDs (UI counts can't
  drift), members without a plausible email skipped + counted, deduped by
  email, cap 120/send, chunked concurrency 8, ONE email per recipient via
  `sendBrevoEmail` — deliberately NOT `sendViaAnyProvider`: broadcasts are
  Brevo-only, all existing email (receipts/OTP/invites/merch) keeps
  Apps-Script-first + Brevo fallback. No BREVO_API_KEY → clean 503 telling
  the operator broadcasts need Brevo. Audited as BROADCAST_SENT.
  New shared renderer `src/utils/broadcastMarkdown.ts` (pure; imported by
  BOTH BroadcastView preview and `lib/backend/broadcastEmail.ts` — escapes
  HTML first, https-only links, javascript: never becomes an href).
- Verified: `npx tsc --noEmit` clean (only the parked/security-hardening
  pre-existing error); `npm test` 81/81;
  `npx tsx scripts/test-broadcast-and-committee.ts` 14/14 (markdown,
  security escaping, personalization, CTA guard, accents, plain-text twin);
  `node scripts/test-generated-router.js` 14/14 (NEW checks 12–14:
  broadcast endpoints 401-guarded without a token, public-site payload
  carries `committee: []`). SMOKE-TEST GOTCHA discovered: postgrest-js
  2.119.2 retries rejected fetches 3× with 1s/2s/4s backoff ≈ 7s per call,
  which blew the hermetic run's 8.5s safety net (public-site awaits two DB
  calls sequentially). The smoke test now stubs `globalThis.fetch` with an
  immediate NON-retryable HTTP 404 Response — production retry behavior
  (good for transient PostgREST 503s) untouched in db.ts. `npm run build`
  regenerated api/router.js (337.5 kb).
- Deploy: zip `basimbuzi-committee-broadcast.zip` → owner creates branch
  `cool-features` in GitHub Desktop → extract → commit → push → test on the
  Vercel preview → merge to main when happy (full steps in DEPLOY-NOTES.txt).
  No DB changes, no new env vars.
- Next: verify production after merge (committee page live, test broadcast
  to self); consider a broadcast history panel if the owner wants to review
  past sends (currently audit-log only); pending: confirmation that the
  2026-12-14 b fix zip was pushed (production /news status recheck).

### 2026-12-19 (later) — Assistant upgraded to STREAMING: live thoughts, slimmer snapshot, ~4½-min limit (owner request)
- Owner, after the 90s fix was live and STILL timed out once: asked for (1)
  optimisation so it replies faster, (2) an even longer limit, (3) to SEE the
  thought process. All three shipped.
- Streaming: `aiAsk` now opens Gemini `:streamGenerateContent?alt=sse` and
  returns a `ReadableStream` in HandlerResult (NEW optional `stream` field in
  lib/backend/types.ts). vercel-entry pipes it with `Readable.fromWeb` +
  `res.on('close')` destroy (no wasted pump after a phone disconnect). Events
  normalized to `{type:'status'|'thought'|'answer'|'done'|'error'}`; thought
  summaries enabled via thinkingConfig `{thinkingLevel:'low',includeThoughts:
  true}` (think-related 400s still retry without the config; regex widened to
  /think/i). Usage + audit now recorded when a non-empty answer finishes
  streaming. Abort chain: overall 280s (GEMINI_TIMEOUT_MS) < 300s vercel.json
  maxDuration (schema-validated) with a 120s idle watchdog (AI_STREAM_IDLE_MS).
  The 105s wrapper now only bounds the pre-stream phase (auth+snapshot+
  discovery) — the handler resolves as soon as the stream is created.
- Faster: snapshot slimmed — compactMemberLine (12 labelled fields → short
  form, zero/empty omitted, profile_status dropped; paid members shrink to
  one short line), top-10 largest inflows pre-computed for "biggest
  contributions" questions, MAX_SNAPSHOT_CHARS 140000 → 90000. Same DB rows
  and .select() columns (schema guard unchanged).
- Frontend: ClubAssistantView rewritten to read the SSE stream (fetch +
  getReader, JSON content-type fallback for error replies). Live "Thought
  process (live)" panel with auto-scroll while busy; each answer card gains
  a collapsible "Show thought process" section; AUTH_TOKEN_STORAGE_KEY
  bearer header replicated from apiFetch.
- Tests: assistant suite now 20/20 — #16 rewritten for the streaming budget
  chain, #18 extractPartsFromChunk thought/answer separation, #19
  compactMemberLine compression guarantees, #20 SSE wire contract (view must
  handle every event type the handler sends + sample wire parse). smoke
  15/15, broadcast 16/16, share-card green, tsc only the parked error.
- Files: lib/backend/handlers/ai.ts, lib/backend/vercel-entry.ts,
  lib/backend/types.ts, vercel.json, src/views/ClubAssistantView.tsx,
  scripts/test-club-assistant.ts, api/router.js(+map). Deploy: zip
  `basimbuzi-assistant-streaming.zip`.

### 2026-12-19 — AI answer timeout raised 40s→90s + sidebar first-tap bounce fixed (owner reports)
- Owner: "time is still not enough" (screenshot = the 504 'did not respond in
  time' message) and "for the two latest features (assistant and broadcast),
  their sidebar tabs don't work on the 1st tap — works on the 2nd try".
- Timeout root cause: THREE stacked ceilings — vercel.json maxDuration 60s,
  vercel-entry AI wrapper 55s, ai.ts Gemini clock 40s. Gemini 3 thinking +
  free-tier queuing legitimately exceed 40s. Raised to a consistent chain:
  Gemini GEMINI_TIMEOUT_MS 90s (now exported) < AI_INVOCATION_TIMEOUT_MS
  105s < vercel.json maxDuration 120s (validated against the official Vercel
  schema; Vercel Fluid default allows up to 300s, so 120s is safe on Hobby).
  ClubAssistantView got a "may take up to ~1.5 minutes" waiting note.
- First-tap root cause: TAB_HASH_MAP (AppContext) had NO 'broadcast'/'assistant'
  entries → setActiveTab wrote #/assistant, the hashchange handler read it
  back, did not recognize it, and reset the tab to dashboard (bounce); second
  tap worked only because the hash was already set and no hashchange fired.
  Fix: map + getTabFromHash moved to NEW src/tabHash.ts with broadcast/
  broadcasts/messages → broadcast, assistant/ai → assistant (also fixes
  browser refresh on those tabs). Regression guards added to
  scripts/test-club-assistant.ts: check 16 (timeout chain 10s margins) and
  check 17 (every ActiveTab value must exist in TAB_HASH_MAP) — now 17/17.
- Files: src/tabHash.ts (NEW), src/context/AppContext.tsx, lib/backend/
  handlers/ai.ts, lib/backend/vercel-entry.ts, vercel.json, src/views/
  ClubAssistantView.tsx, scripts/test-club-assistant.ts, api/router.js(+map).
  Suites: assistant 17/17, smoke 15/15, broadcast 16/16, share-card green,
  tsc only the known parked error. Deploy: zip `basimbuzi-timeout-tabs-fix.zip`.

### 2026-12-18 — Club Assistant Phase A: READ-ONLY Gemini AI (owner request, planned then approved same day)
- Owner confirmed scope: Phase A ONLY (social-media studio = Phase B, deferred);
  permission owner-only at first, grantable per user; the assistant may see
  member NAMES and NUMBERS ("anything except privacy breaches") but can NEVER
  edit. Matches the 2026-12-08 parked idea's guardrails.
- Did: `lib/backend/handlers/ai.ts` — POST `admin/ai/ask` (route table +
  router import). Design: server gathers a FIXED read-only snapshot (settings
  org fields; members 13 real columns capped 1000; transactions 10 real
  columns capped 1500 with computed inflow/outflow/net + top purposes; site
  content fixtures/news/committee; merch_orders aggregate; ALL column lists
  verified against supabase/schema.sql) → ONE Gemini generateContent call
  (system instruction forbids edits/fabrication, UGX formatting, ≤300 words)
  → answer back. NO grounding (club data only in Phase A). NO write path.
  NEVER selects app_users / claim_token / password (unit-tested). Audit entry
  AI_ASSISTANT_QUERY per question. Soft daily cap 15/user (Google free tier is
  ~20 generateContent RPD on flash models per the owner's 2026-12-18 AI Studio
  quota table). Model picked automatically per key: ListModels discovery
  (cached ~6h) scored by scoreGeminiModelName (newest non-preview flash wins;
  tts/image/embedding/live/gemma/pro filtered) + GEMINI_MODEL_CHAIN fallback +
  per-candidate 404 skip. Lesson 2026-12-18: hardcoded gemini-2.5-flash 404'd
  for new keys after Google retired it. GEMINI_MODEL env = optional override.
- Frontend: `canUseAiAssistant` permission (src/types.ts UserPermissions +
  both getDefaultPermissions mirrors, backend permissions.ts), ActiveTab
  'assistant', Sidebar tab (Sparkles icon, assistantOnly gate), App case,
  ClubAssistantView (examples chips, Ctrl+Enter, renderMarkdownLite answers,
  thread in-memory only, restricted-state card), UserManagementView checkbox
  in BOTH create+edit modals, AppContext document-title map entry.
- Bugs caught during build: (1) aiAsk returned the requireStaff WRAPPER
  (`{ok:false,response}`) instead of `.response` — smoke test 15 (401 probe)
  caught it; (2) AppContext Record<ActiveTab,string> needed 'assistant'.
  Tests: NEW scripts/test-club-assistant.ts 10/10 (incl. generalized
  schema-column guard for members/transactions/merch_orders selects — the
  members.member_id lesson), smoke now 15/15, broadcast 16/16, share-card
  green, tsc only the known parked error.
- Deploy: zip `basimbuzi-club-assistant.zip` (21 files; SUPERSET — also
  carries the 2026-12-15 b broadcast fixes so the tree stays consistent
  however the owner pushes). Key config in Vercel (Production AND Preview).
  No SQL, no new tables.
- Next: Phase B social-media studio once owner provides voice-pack posts +
  Ntare Lions League data source; consider persisting answers/feedback later.

### 2026-12-15 b — LIVE FIX: broadcast send failed with "column members.member_id does not exist"
- Symptom: on the owner's branch PREVIEW (they pushed the committee-broadcast
  zip to a branch), a real broadcast failed in Review & send with
  "Broadcast not sent — column members.member_id does not exist" (Back to
  review). Verify-on-server would fail identically (same code path).
- Root cause: `resolveRecipients()` in `lib/backend/handlers/broadcast.ts`
  selected `id, member_id, name, email` from `public.members`, but in this
  schema the member code IS `members.id` (SB-M001 / PAYER-0001) — there is NO
  `member_id` column on members (that name belongs to OTHER tables:
  transactions, merch orders, squad rosters, profile submissions). Postgres
  rejects the whole select → every preview/send failed. All hermetic tests
  passed because they mock the DB and never hit real Postgres. LESSON: every
  new `.select('...')` column list must be cross-checked against
  supabase/schema.sql before shipping.
- Did: select is now `id, name, email` (all the broadcast needs; the
  composer sends `m.id || m.memberId` and API member objects carry
  `id` = row.id, so resolution still matches). Added regression test #15 in
  scripts/test-broadcast-and-committee.ts: parses the public.members block of
  supabase/schema.sql and FAILS if any column named in the handler's members
  `.select(...)` is not a real column. `npm run build` regenerated
  api/router.js (337.4 kb); the string `id, member_id, name, email` no longer
  exists in the bundle. Tests: router 14/14, broadcast+committee 15/15,
  share-card suite all green, tsc clean except the known parked
  security-hardening error.
- Deploy: zip `basimbuzi-broadcast-db-fix.zip` (7 files incl. notes) → extract over the
  repo on the SAME branch, commit, push — Vercel rebuilds the branch preview;
  retry the broadcast there. No SQL, no env vars.
- Also in this zip (owner asked about the "Dear Aisha," in the composer):
  the live preview used a hardcoded SAMPLE name; now it greets the FIRST
  SELECTED recipient by their real first name (sample 'Aisha' only while
  nothing is selected) and `{{name}}` body tokens are substituted in the
  preview exactly like buildBroadcastEmail does (firstName || 'member').
  Change is preview-only (BroadcastView.tsx); sent emails were already
  correct.
- Also in this zip: BROKEN CREST FIX. First real broadcast delivered (owner
  screenshot) but the crest image was broken: settings.logoUrl is '/logo.png'
  (RELATIVE) and broadcastEmail used it as-is — email clients have no site
  context. Fix: crest now goes through resolveShareImageUrl(env.PUBLIC_SITE_URL,
  logoUrl) (the WhatsApp-card helper; fallback stays /logo-email.png when no
  logo set). Production https://www.scbasimbuzi.site/logo.png verified 200 via
  curl. Regression test 16 (relative → absolute, absolute untouched, fallback).
  SENDER not code-fixable: Brevo rewrote From to sc.basimbuzi1925@13026249.brevosend.com
  because the gmail sender is unverified — owner instructed to verify the
  sender in Brevo (Senders & Domains) and set the Google account profile
  photo for the Gmail avatar; Unsubscribe header is Gmail bulk-sender
  compliance, keep. Tests now 16/16 + router 14/14 + share-card green.

### 2026-12-14 b — FIX: middleware.ts broke every /news/:id page (500) + WhatsApp showed the link twice
- Symptom: after deploying the article-photos zip, EVERY /news/:id page
  returned `500 MIDDLEWARE_INVOCATION_FAILED` (phone browser + WhatsApp
  crawler). Vercel logs: `Failed to load the ES module /var/task/middleware.js`
  — Vercel compiled `middleware.ts` to an ES module but this project is
  CommonJS (no `"type": "module"` in package.json, and setting it would break
  the CJS api/router.js — golden rule 1), and the middleware's relative
  import `./lib/backend/newsShareCard` was not bundled. ALSO reported: the
  WhatsApp share showed the article link TWICE (Web Share API received the
  URL inside `text` AND in the `url` field). THEN the first fix attempt
  failed to DEPLOY: `vercel.json` schema error — `rewrites[1].has[0]` does
  NOT accept a `regex` property.
- Did: (1) DELETED `middleware.ts` — a root middleware.ts can never load on
  this CJS/Vite setup; do not re-add one. (2) Moved the per-article share
  card INTO the proven api/router.js path: new public handler
  `newsShareCardHandler` (in `lib/backend/handlers/publicSite.ts`, route
  `news-share-card/:id` registered in `lib/backend/router.ts`) + a
  conditional rewrite in `vercel.json`: `/news/:id` with a link-preview-bot
  user-agent (`has` header condition) and `missing` `?from=card` rewrites to
  `/api/router?_route=news-share-card/:id`. SCHEMA GOTCHAS (validated against
  the official https://openapi.vercel.sh/vercel.json draft-04 schema with
  jsonschema): has/missing conditions take `type` + `key` + `value`, where a
  STRING `value` is itself a RE2 regex (there is NO `regex` property); the
  card's meta-refresh redirect is `/news/:id?from=card`, the `missing` guard
  uses `^card$`, and the card now carries `<link rel="canonical">` so the
  redirect path can never loop or double-index. Humans and any
  `?from=card` request fall through to the SPA catch-all. Unknown/draft
  article or DB error → generic logo card (og:image = /logo.png), never a
  crash. (3) `PublicSiteView.tsx` WhatsApp share: URL now lives in the Web
  Share `url` field only; the wa.me fallback text still carries it once.
- Verified: `npx tsx scripts/test-news-share-card.ts` 26/26 (new checks:
  loop guard in refresh target, canonical og:url, canonical link, generic
  logo card); `npm run build` + `node scripts/test-generated-router.js`
  11/11 (added checks 10–11 for the new card route incl. graceful
  DB-failure fallback); `npx tsc --noEmit` clean (pre-existing parked-file
  error only); `vercel.json` VALID against the official Vercel schema
  (python jsonschema Draft4Validator — rerun after ANY vercel.json edit).
- Deploy: NEW zip `basimbuzi-whatsapp-share-fix.zip` (rebuilt) — extract,
  DELETE the old `middleware.ts` from the repo folder if still present,
  commit, push. After deploy verify:
  `curl -A "WhatsApp/2.23.24.14" https://www.scbasimbuzi.site/news/news-1`
  → 200 text/html og:image card (NOT 500, NOT the SPA index.html); and the
  same URL in a normal browser → the SPA article page.

### 2026-12-14 — Article photo slideshows (max 3) + shares carry the top image
- Did: news articles now hold up to THREE photos in the same slot.
  (1) Data: `ClubNewsPost.extraImages` (optional, max 2 entries) added in
  `src/types.ts`; `savePublicSite` sanitizer in
  `lib/backend/handlers/publicSite.ts` sanitizes them via `sanitizeMediaUrl`
  and caps at 2 (cover = slot 1, total ≤ 3). No DB migration — `site_content`
  is a JSON blob. (2) CMS: `WebsiteCmsView.tsx` "Photos (up to 3)" editor
  (cover keeps preset select + upload; slots 2-3 add upload/URL/remove),
  photo-count badge on news cards, "Add Photo N of 3" button capped at 3.
  (3) Article page: new `src/components/ArticleSlideshow.tsx` — same
  aspect-[16/9] slot, auto-advances every 3 s, pauses on hover/focus and for
  `prefers-reduced-motion`, prev/next arrows + dots + "1 / 3" counter; single
  photo renders exactly like before. News list/"More from" cards keep using
  the cover (top) image. (4) Sharing carries the TOP image:
  `src/utils/shareImage.ts` + `PublicSiteView.tsx` — WhatsApp share attaches
  the photo as a file via Web Share API level 2 (mobile) or copies it to the
  clipboard as PNG for pasting (desktop), falling back to text-only;
  "Copy Story Link" now copies text + image together when the browser allows.
  Link previews: new `lib/backend/newsShareCard.ts` (shared pure helpers) +
  new `middleware.ts` (Vercel Edge Middleware, matcher `/news/:path*`) —
  link-preview crawlers (WhatsApp etc.) get a per-article OG card whose
  og:image is the article's top image; humans pass through to the SPA
  unchanged. Preset/legacy images resolve to NEW stable static paths
  `/presets/{hero,matchday,supporters,jersey}.webp` (files copied into
  `public/presets/`); uploaded (Supabase) images pass through as-is.
  `server.ts` serves the same card locally for crawler UAs. New test:
  `scripts/test-news-share-card.ts` (22 checks).
- Why: owner asked for up to 3 photos per article as a 3-second slideshow in
  the same slot, and for every share of an article to carry its top image.
- Verified: `npx tsc --noEmit` clean (pre-existing parked-file error only);
  `npm run build` + `node scripts/test-generated-router.js` 9/9; share-card
  unit tests 22/22; dev-server preview-check ready; browser-verified
  slideshow (auto-advance 1→2→3, pause on hover, arrows/dots/counter), CMS
  editor (3 slots, counter, cap, POST payload contains `extraImages`), share
  button opens the correct wa.me message URL and copy button shows the note.
  Local OG card falls back to SPA HTML when Supabase env vars are absent
  (by design; production has them).
- Deploy: zip handed to the human (GitHub Desktop → commit → push → Vercel
  auto-deploy). After deploy, verify with
  `curl -A "WhatsApp/2.23.24.14" https://www.scbasimbuzi.site/news/news-1`
  — must return the og:image card, not the generic index.html.
- Next: none open. (WhatsApp caches preview cards aggressively — after
  changing an article's top photo, the card may take a while to refresh.)

### 2026-12-13 — Bootstrap N+1 timeout: every device fell back to saved offline data
- Did: diagnosed why BOTH the owner's PC and phone showed the amber
  "central database cannot be reached" banner with the offline-data popup.
  Live probes: `/api/health` 200 (~1.3 s) and `/api/auth/login` 200, but
  `/api/bootstrap` returned 503 ("The request took too long...") on 4/4
  attempts at ~8.8–9.1 s — the 8.5 s invocation guard in `vercel-entry.ts`
  tripping. Root cause: the bootstrap handler classified each of the 384
  transactions through `isPlaceholderMemberEmail`, which fires one `members`
  ilike query per email-bearing receipt (66 of 384 rows per the live CSV
  export) plus two UNCACHED `app_users` queries per miss — roughly 100–160
  sequential roundtrips at ~150–250 ms each. The call grew slower with every
  receipt issued until it could not finish inside the guard; the honest-sync
  UI then correctly (but confusingly) reported offline mode on every device.
  `/api/historical-transactions` had the identical per-row loop. Fix:
  `lib/backend/store.ts` adds `loadPayerEmailContext()` (member emails +
  staff lists loaded once, in parallel with the data queries) and the sync
  `isPlaceholderMemberEmailFromContext()`;
  `lib/backend/handlers/misc.ts` (bootstrap) and
  `lib/backend/handlers/transactions.ts` (historical) now classify in memory.
  Added `tests/payer-email-context.test.ts` (4 tests) pinning the classifier
  semantics (empty/synthetic → strip; member emails case-insensitive → keep;
  staff email as another person's payer → strip; self-receipt → keep).
  §4 totals refreshed to the verified 2026-12-13 numbers.
- Why: the sync-honesty banner worked as designed, but its trigger was a
  real server-side timeout — with perfect connectivity the dashboard still
  looked offline, and the phone kept its stale 12,700,000 ledger.
- Verified: `npx tsc --noEmit` clean except the parked rate-limit baseline;
  `npm test` 81/81; router rebuilt (315.8 kb, contains
  `loadPayerEmailContext`, no stray identifiers);
  `node scripts/test-generated-router.js` 9/9; live `/api/health` 200,
  `/api/export/ledger.csv` 200 (72 KB, 384 rows). Post-deploy re-probe of
  `/api/bootstrap` still pending.
- Deploy: zip `basimbuzi-bootstrap-timeout-fix.zip` → extract → commit →
  push → Vercel deploys. No database or environment-variable changes. After
  deploy: reload `/admin` on the PC and the phone with internet — the amber
  banner clears and both devices show 12,689,000 straight from the central
  database (the phone's phantom 11,000 leaves with its first real sync).
- Next: bootstrap now costs ~6 parallel queries; its payload (384 txs +
  500 audit rows) is the remaining weight — acceptable today, but if mobile
  sync ever struggles again, slim the audit slice or add `?since=` deltas.
  Parked work unchanged (security hardening, Google Form importer).

### 2026-12-13 — Honest sync: the dashboard can no longer silently show stale saved data
- Did: diagnosed the owner's PC-vs-phone mismatch (PC net 12,689,000 vs phone
  12,700,000). A direct live Supabase query confirms the PC is correct
  (384 txs: inflow 14,424,000, outflow 1,735,000). The phone was rendering its
  localStorage ledger: its last full sync was on Dec 4 before receipt
  SB-2026-00067 (UGX 11,000) was deleted (audit_log id 29, Dec 4 22:33), and
  the Dec-8 receipts SB-00068–00075 (+5,394,000) were issued from that phone
  and appended locally — giving exactly 12,700,000. Root cause:
  `getInitialData()` silently fell back to the cached ledger whenever
  `/api/bootstrap` failed, while `loadDataForUser` still stamped "synced" and
  the refresh toast claimed success. Fix: new `src/utils/syncStatus.ts` stamps
  a freshness time (`sc_basimbuzi_last_sync_v2`) on every successful full
  central sync; `getInitialData` now returns `source: 'live' | 'cached'` plus
  `lastSyncAt`; AppContext tracks `dataSource`/`cachedSince`, sets
  `lastSyncedAt` only on live data, and the refresh toast tells the truth; the
  header shows an amber "Saved data" chip and the dashboard an amber
  stale-data banner with a sync button; the app auto re-syncs when
  connectivity returns while cached.
- Why: the owner's phone displayed a deleted receipt for 9 days without any
  indication that it was looking at saved offline data.
- Verified: `npx tsc --noEmit` clean; `npm test` 77/77 including 5 new tests
  in `tests/sync-status.test.ts` (stamp utils + cached/live bootstrap
  reporting); `npm run build` passed with the existing large-chunk warning;
  `node scripts/test-generated-router.js` 9/9; Playwright visual check — stale
  state shows banner + chip + 12,700,000, after a successful sync the banner
  clears and the dashboard shows 12,689,000. NOTE: an orphaned
  `tests/security-hardening.test.ts` from the PARKED (unshipped) 2026-12-09
  security pass was failing against the deployed `auth.ts` (which still falls
  back to the public `sc-basimbuzi-dev-session-secret` constant); it moved to
  `parked/security-hardening.test.ts` and must not be re-enabled until that
  pass ships.
- Deploy: zip `basimbuzi-honest-sync-fix.zip` → extract → commit → push. No
  database or environment-variable changes. After deploy, open `/admin` on the
  phone with internet and tap sync (or simply reload): the totals drop to
  12,689,000 when the phantom SB-2026-00067 finally leaves the cache — that
  11,000 drop is EXPECTED, the receipt was deleted on Dec 4.
- Next: parked work still pending — 2026-12-09 security hardening (derived
  SESSION_SECRET fallback, rate limiting; see `parked/` + SECURITY-AUDIT.md)
  and the Google Form member importer (`scripts/import-google-form.mjs`).
  Optional follow-up: slim the `/api/bootstrap` payload (384 txs + 296 members
  + full audit log) to reduce big-response failures on mobile networks.

### 2026-12-13 — Fixed fresh-incognito Supabase session loading
- Did: added an in-memory bearer-token fallback for API requests when
  `localStorage` is unavailable, so a successful staff login can still authorize
  `/api/bootstrap` and load the live Supabase ledger. Replaced stale Google
  Sheets sync labels with central-database wording in refresh, staff sync, and
  access-diagnostic UI.
- Why: Android Chrome Incognito/private mode can deny persistent browser
  storage; without a token, `/api/bootstrap` returns 401 and the app silently
  falls back to an empty fresh-browser cache, which displays zero amounts.
- Verified: live `/api/health` reports 384 transactions and 296 members;
  `npm.cmd run lint` passed; `npm.cmd test` passed 72/72 including the new
  unavailable-localStorage auth-token test; `npm.cmd run build` passed with
  the existing large-chunk warning; `node scripts/test-generated-router.js`
  passed 9/9; `git diff --check` passed.
- Deploy: commit/push and redeploy. No database migration or environment
  variable change is required.
- Next: after deployment, sign in from a fresh Android Chrome Incognito window
  and confirm the dashboard loads the live Supabase totals instead of zero.

### 2026-12-11 — Persisted member sessions across app switching
- Did: changed the member portal and member merchandise sign-in state from
  React-memory-only storage to a shared, expiry-aware local-storage session.
  The session is restored on page reload/app resume, rejected when the signed
  token has expired, and cleared on sign-out or server authorization failure.
  Added focused persistence tests.
- Why: members were logged out whenever the browser page was suspended or
  terminated by switching apps because the 12-hour token existed only in React
  state.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 71/71 including
  two new member-session persistence tests; `npm.cmd run build` passed with
  the existing large-chunk warning; `node scripts/test-generated-router.js`
  passed 9/9; `git diff --check` passed.
- Deploy: commit/push and redeploy. No database migration or environment
  variable change is required.
- Next: after deployment, sign in to `/me`, switch to another app and return,
  then confirm the member remains signed in until the 12-hour token expires.

### 2026-12-11 — Added explicit Home fixture/result selection
- Did: added a `featured` flag to club fixtures, a “Show this fixture or result
  on the Home page” checkbox in the Website CMS fixture editor, and a
  “Shown on Home page” label in the fixture list. Home now prefers the
  explicitly featured fixture/result and falls back to the nearest future
  fixture or latest completed result when none is selected. The backend
  sanitizes the field and keeps only one featured fixture.
- Why: the owner wanted to choose exactly which fixture or result appears on
  the public Home page instead of relying only on date/status automatic
  selection.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 69/69 including
  two new fixture-selection tests; `npm.cmd run build` passed with the existing
  large-chunk warning; `node scripts/test-generated-router.js` passed 9/9;
  `git diff --check` passed.
- Deploy: commit/push and redeploy. No database migration or environment
  variable change is required.
- Next: edit a fixture/result in Website CMS, select “Show this fixture or
  result on the Home page,” save, and verify the public Home card.

### 2026-12-10 — Replaced public reachout details with approved contact
- Did: changed active public/admin reachout fallbacks and displayed contacts to
  `sc.basimbuzi1925@gmail.com` and `0703643759`. Updated frontend settings
  fallbacks, backend settings defaults, receipt/WhatsApp fallbacks, privacy
  text, authentication administrator messages, email reply/sender defaults,
  environment example, and static settings data. Rebuilt `api/router.js` and
  its source map.
- Why: owner asked to replace every active reachout detail other than the two
  approved contacts.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67;
  `npm.cmd run build` passed with the existing large-chunk warning;
  `node scripts/test-generated-router.js` passed 9/9; `git diff --check`
  passed.
- Deploy: commit/push and redeploy. In Vercel, set
  `BREVO_SENDER_EMAIL=sc.basimbuzi1925@gmail.com` if the existing Production
  environment variable still uses the old sender address.
- Next: verify the deployed public contact details and email sender/reply
  address.

### 2026-12-10 — Audited reachout details across the workspace
- Did: searched source, data, public assets, backend, generated bundle, and
  documentation for email addresses and phone numbers. Found active fallback
  or displayed contact conflicts: `info@scbasimbuzi.org`,
  `sc.basimbuzi@gmail.com`, `+256 700 123456`, and administrator contact
  `nagabapassion@gmail.com`. Also found staff account emails and historical
  member phone/email records; those are account or reconciliation data, not
  public club reachout details.
- Why: owner asked to find any reachout details other than
  `sc.basimbuzi1925@gmail.com` and `0703643759`.
- Verified: searched source and data paths, then checked exact matches in
  active frontend/backend fallback paths and generated runtime bundle.
- Deploy: no action. Audit only; no code or data was changed.
- Next: replace the active conflicts with the two approved reachout details,
  then rebuild `api/router.js` if backend files change.

### 2026-12-10 — Switched favicons to the static square PNG
- Did: replaced the SVG, legacy ICO, and logo-based icon links in `index.html`
  with `/favicon.png` links for the standard favicon and Apple touch icon.
  Reused the existing 256x256 square `public/favicon.png`.
- Why: the owner requested a static 1:1 square PNG favicon and hosted static
  paths instead of the previous mixed icon sources.
- Verified: confirmed `public/favicon.png` is 256x256 and the icon markup now
  uses `/favicon.png` for both favicon and Apple touch icon.
- Deploy: no action. Frontend-only change; commit/push when ready.
- Next: verify the favicon in a deployed browser after the next push.

### 2026-12-09 — Aligned the app to the new scbasimbuzi.site domain
- Did: updated canonical public URLs in SEO metadata, JSON-LD, server-side
  OpenGraph fallback, settings defaults, staff invite links, email crest links,
  and email footer text to `https://www.scbasimbuzi.site`. Added
  `PUBLIC_SITE_URL` as an optional Vercel environment variable and rebuilt
  `api/router.js` plus its source map.
- Why: the owner bought `scbasimbuzi.site`; old invite and email links still
  pointed to the Vercel host, and SEO/settings defaults still included an old
  placeholder domain.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67;
  `npm.cmd run build` passed with the existing large-chunk warning;
  `node scripts/test-generated-router.js` passed 9/9; `git diff --check` passed.
- Deploy: add `www.scbasimbuzi.site` and `scbasimbuzi.site` in Vercel Domains,
  set `PUBLIC_SITE_URL=https://www.scbasimbuzi.site` in Vercel Production,
  configure apex-to-www redirect in Vercel, then commit/push and redeploy.
- Next: verify HTTPS, both domain variants, `/set-password`, email crest/image
  rendering, Google Search Console, DNS, and Google-Apps sender/domain settings.

### 2026-12-09 — Removed admin backend labels; retained status dot
- Did: removed the backend status badge from the admin header and the
  connection text/icon from the sidebar. The sidebar keeps its glowing status
  dot, now green when `/api/health` reports healthy and red otherwise; checks
  run at startup, every 60 seconds, and after the browser comes back online.
- Why: owner wanted a cleaner admin header and popup menu without losing the
  at-a-glance connection indicator.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67;
  `git diff --check` passed.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview and push when ready.

### 2026-12-08 — Slightly enlarged Home fixture team names
- Did: increased both team names on the Home fixture/result card from 12px to
  13px and explicitly applied the sans font utility.
- Why: owner wanted the names slightly larger and in a sans-serif style.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67;
  `npm.cmd run build` passed with the existing large-chunk warning. Browser
  computed styles confirmed 13px DM Sans for both names.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview and push when ready.

### 2026-12-08 — Removed team badges from Home fixture card
- Did: removed the club crest and opponent shield placeholder from the Home
  fixture/result card; team names remain, with the score or VS and status.
- Why: owner requested a cleaner fixture card showing team names without badges.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67; browser
  snapshot confirmed both teams render as names only. Local preview API still
  returned 401/500, so production fixture data was not validated here.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview and push when ready.

### 2026-12-08 — Diagnosed stale live Home fixture card
- Did: checked the production `/api/health` and `/api/public-site` endpoints.
  Health is OK and both return HTTP 200. The CMS content was last updated
  2026-12-06 and contains upcoming fixtures dated 2026-11-28 and 2026-12-05,
  both in the past, with the newest completed match dated 2026-11-15 (3–4).
  No application code or production data was changed.
- Why: owner reported that the live site was not reflecting the expected
  current fixture/result.
- Verified: bypassed this machine's failing DNS resolver using Vercel's
  published IPs; production API responses were healthy and contained the
  stale fixture list. The Home selector correctly falls back to the newest
  completed fixture when no future upcoming fixture exists.
- Deploy: no push or deploy.
- Next: update the real match statuses, scores, and next fixture in Website
  CMS; do not invent match data.

### 2026-12-08 — Confirmed Home card uses CMS fixture results
- Did: traced the Home match card to `siteContent.fixtures`, the same data
  source used by Fixtures & Results. It prioritizes the nearest future fixture,
  then falls back to the newest completed result. No app-code change was
  needed.
- Why: owner wanted match-card stats to come from maintained fixtures/results
  rather than static display values.
- Verified: CMS saves fixtures through `/api/public-site` to `site_content`;
  local preview API calls returned 401/500, causing cached/default fixtures
  to display. Live database content could not be verified from this preview.
- Deploy: no push or deploy. Documentation only.
- Next: update fixtures/results in the Website CMS and verify with a working
  API connection or the deployed site.

### 2026-12-08 — Removed Home hero CTAs and whitened match-card links
- Did: removed the Home hero's Latest stories and About the club buttons and
  changed the latest-result label and match-report link text to white.
- Why: owner requested a cleaner hero with white match-card labels.
- Verified: TypeScript validation passed; tests passed 67/67; production build
  passed with the existing large-chunk warning; generated-router smoke tests
  passed 9/9. Browser check confirmed both buttons are gone, both requested
  texts render white, the mobile About tab remains, and there is no horizontal
  overflow. Local API requests returned 401/500, so live data was not validated.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview the simplified Home hero before pushing.

### 2026-12-08 — Simplified Home hero and compacted match card
- Did: removed the Home hero subheadline and location caption, removed the
  venue/competition line from the match card, and tightened the card spacing,
  logos, and score size.
- Why: owner requested a cleaner hero and smaller latest-result card.
- Verified: TypeScript validation passed; tests passed 67/67; production build
  passed with the existing large-chunk warning; generated-router smoke tests
  passed 9/9. Browser preview confirmed the requested text is gone, the latest
  result remains visible, and mobile has no horizontal overflow. Local API
  requests returned 401/500, so live backend data was not validated.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview the refined mobile and desktop layout.

### 2026-12-08 — Added glass matchday card and mobile section navigation
- Did: restyled the Home hero with gold accents and glassmorphism, changed the
  default hero photo to the supporters image, and made the fixture card show
  the nearest future fixture or latest completed result. Added a fixed,
  translucent Home / Merchandise / About navigation bar on mobile.
- Why: follow the owner's visual reference and keep the main site sections
  accessible in a mobile-first layout.
- Verified: TypeScript validation passed; tests passed 67/67; production build
  passed with the existing large-chunk warning; generated-router smoke tests
  passed 9/9. Browser preview showed the latest 3-4 result and confirmed
  desktop/mobile navigation and no horizontal overflow at 375px. Local API
  requests returned 401/500, so live backend data was not validated.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview the updated mobile and desktop layouts before pushing.

### 2026-12-08 — Built the Home, Merchandise, About public-site layout
- Did: updated `src/views/PublicSiteView.tsx` with Home, Merchandise, and
  About as the primary navigation, a matchday hero, three latest-news cards,
  and a compact About callout. Kept the existing dedicated pages and routes;
  the Home fixture card now ignores past or invalid fixture dates.
- Why: implement the approved public-site prototype using the existing
  application styling and retain the established pages and flows.
- Verified: TypeScript validation passed; tests passed 67/67; production build
  passed with the existing large-chunk warning; generated-router smoke tests
  passed 9/9. Browser-checked navigation, existing routes, and no horizontal
  overflow at 320, 375, 768, and 1280px. Local API requests returned 401/500,
  so live backend data was not validated in the preview.
- Deploy: no push or deploy. Frontend and session-log changes only.
- Next: owner can preview the updated public site before pushing.

### 2026-12-08 — Reworked public-site prototype around Home, Merchandise, and About
- Did: replaced the rejected layout prototype with
  `prototypes/public-site-tabs-home-editorial-about.html`: Home as the default
  tab, with separate Merchandise and About tabs. Matchday details and news
  highlights remain on Home. Production website components were not changed.
- Why: owner clarified the desired top-level sections and where merchandise
  should appear; Editorial is not a top-level tab.
- Verified: browser-tested tab switching at desktop and 375px mobile widths;
  no horizontal overflow.
- Deploy: no push or deploy. Standalone prototype only.
- Next: owner reviews the revised navigation before the live site is changed.

### 2026-12-08 — Added email filter to Members directory; deferred AI assistant idea
- Did: added a Members directory filter for members with a non-blank email and
  recorded the requested AI helper idea under §8 for future discussion.
- Why: owner wants to quickly find members who can be contacted by email and
  to defer the AI assistant proposal until they ask to revisit it.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 67/67;
  `git diff --check` passed.
- Deploy: no push or deploy. Frontend and documentation changes only.
- Next: AI helper remains deferred until the owner asks to revisit it.

### 2026-12-06 — Added separate public News and About pages
- Did: added dedicated `/news` and `/about` routes and pages; the About page
  includes the Join Club inquiry form. Updated public navigation and Join Club
  links, removed the “Official Supporter Hub” hero eyebrow and tightened the
  hero top spacing, simplified the Fixtures & Results and Official Merchandise
  cards, and removed the home-page member login card. Member login remains
  available from the navigation and hero. No backend or database changes.
- Why: owner requested distinct public pages, a combined About/Join Club
  destination, and a cleaner home page.
- Verified: browser preview confirmed News, About, Fixtures, and home routes;
  verified three news cards, the About inquiry form, no hero eyebrow, and no
  member login card. `npm.cmd run lint` passed, `npm.cmd test` passed 67/67,
  `npm.cmd run build` passed (with the existing large-chunk warning), and
  `git diff --check` passed.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can preview locally and push after review.

### 2026-12-07 (h) — Guest ordering WITHOUT order search (privacy) + staff self-set passwords
- Did: SYNCED to the owner's GitHub state first (17 new commits since the last
  zip: PrivacyPage, the reusable Modal + scroll lock from (f) applied as
  commit 22cd152, the local assistant's simplification passes — glass login,
  simplified dashboard/ledger/receipt-entry/members — and React type fixes;
  their AGENTS.md entries preserved below). Then:
  (1) GUEST ORDERING re-applied from the un-used 2026-12-06 (g) zip, with the
  PUBLIC ORDER SEARCH REMOVED per the owner's privacy call (a reference +
  contact lookup would let anyone fish for other people's orders). Kept:
  `POST /api/public/merch-orders` (name/email/phone + item/size/print/
  location/optional proof/consent; member_id='GUEST'; 5-open-orders cap per
  contact), GUEST chip in MerchOrdersView, and EMAIL NOTIFICATION AT EVERY
  STAGE (placed / proof received / approved+SB receipt / rejected-with-reason /
  ready / delivered) — guests are told to keep the MER reference and reply to
  the confirmation email if they need to send a late payment proof. Removed:
  the public /track page + `GET /api/public/merch-orders/:id` +
  `POST …/:id/proof` + `POST …/:id/cancel` endpoints, verifyOrderContact +
  its tests, track links in emails, "Track my order" UI everywhere.
  (2) EMAIL DUPE (owner asked to understand, then leave it): cause = a staff
  member ordering with their OWN inbox received TWO emails because the buyer
  confirmation AND the staff alert both targeted the same address. The (g)
  one-line guard (notifyStaffRoles excludeEmails) ships in this zip — the
  dispatcher itself was verified clean (primary → fallback only on error).
  (3) STAFF INVITES (owner: "I can't be setting their passwords"): NEW table
  `user_invites` (`supabase/migration-staff-invites.sql`, idempotent, also
  merged into schema.sql) storing only SHA-256 token hashes. NEW endpoints
  `POST /api/users/invite` (staff-gated; emails a single-use 72 h link) and
  `POST /api/public/accept-invite` (token IS the authorization; atomic
  used-marking; sets the real password via the service-key auth admin API).
  Adding a staff member now takes name/email/role ONLY and auto-emails the
  invite (link also returned as a copyable fallback). NEW public
  /set-password page (SetPasswordPage.tsx) + crest-branded
  sendStaffInviteEmail. UserManagementView: password column replaced by a
  "Password link" action, add/edit password fields removed, the plaintext
  show/copy-password UI is GONE, syncAllUsers strips stale cached passwords
  (could silently reset real ones). api.addUser no longer injects the
  'Staff@2026' default. Audit actions INVITE_SENT / PASSWORD_SET added.
- Why: owner's 2026-12-07 message — guest ordering must not leak privacy
  (no order search; email notifications only), understand-then-drop the
  double email, staff must set their own passwords, phishing/Search-Console
  review deferred (PHISHING-REVIEW-GUIDE.md already in their hands).
- Verified: `npx tsc --noEmit` clean; `npm test` **67/67** (56 base + 7
  guest validation + 6 new invite-logic tests − 2 removed track tests);
  `npm run build` OK, api/router.js 314.2 kb; `scripts/test-generated-router.js`
  **9/9**; bundle probes: invite email + accept-invite + guest order route
  present, zero /track dead code, excludeEmails guard present.
- Deploy: zip `basimbuzi-privacy-and-staff-invites.zip` → extract into the
  GitHub Desktop clone → **run `supabase/migration-staff-invites.sql` in the
  Supabase SQL Editor FIRST** (one new table; nothing else touched) → commit
  → push. No new env vars.
- Next: owner adds the next staff member in the Administrators tab to see the
  invite flow live; custom-domain decision still open; rotate Supabase
  service key + SESSION_SECRET (standing item); PDPO registration (legal).

### 2026-12-06 — Restored glass login panel
- Did: restored the login form's card-sized layout as a translucent, blurred
  glass panel in `src/views/LoginView.tsx`; added compact spacing below 360px
  to keep narrow screens usable. Login behavior is unchanged.
- Why: owner clarified that the login content should stay in the card's
  original space and the card should be glass rather than removed.
- Verified: browser preview showed the glass panel; password and OTP views
  have no vertical overflow at 208x624, 320x568, 375x667, and 893x623;
  `npm.cmd run lint` passed, `npm.cmd test` passed 56/56, and
  `git diff --check` passed.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can push after review.

### 2026-12-06 — Adjusted subtle login background
- Did: darkened the light-theme login background to a soft slate-blue gradient
  so the existing ambient color glows read clearly; kept the dark theme and
  login behavior unchanged. Footer text remains readable on the darker
  background.
- Why: owner requested a minimal, slightly darker login background.
- Verified: `npm.cmd run lint` passed; `git diff --check` passed; browser preview
  showed the updated background with the footer and form still fitting on one
  screen.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can push after review.

### 2026-12-06 — Simplified staff login layout
- Did: `src/views/LoginView.tsx` removes the enclosing white login card, reduces
  vertical spacing, anchors the copyright and Privacy Policy link at the bottom,
  and changes the password sign-in button to solid blue. Login behavior is
  unchanged.
- Why: owner requested a non-scrollable staff login page with a simpler form.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 56/56;
  `git diff --check` passed. Browser checks showed no vertical overflow for the
  password view at 893x623 and the OTP view at 375x667.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can push after review.

### 2026-12-06 — Simplified transaction ledger and member directory
- Did: `src/views/TransactionsView.tsx` removes the ledger summary line, reduces
  the three totals to headings and figures, and removes the Net Ledger strip
  above search. `src/views/MembersView.tsx` keeps only Member Directory,
  Export CSV, and Add Member in the header; simplifies the member and
  contribution cards; removes the /me-login wording; and removes the merge,
  CSV-import, and ledger-reconciliation controls and their page UI flows as
  confirmed by the owner. Backend APIs and database were not changed.
- Why: owner requested a simpler ledger and member directory.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 56/56;
  `git diff --check` passed.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can push after review.

### 2026-12-06 — Simplified receipt payer details and suggestions
- Did: `src/views/GenerateReceiptView.tsx` removes the inflow intro copy,
  payer-instructions copy, WhatsApp delivery note, and selected-payer summary;
  simplifies the payer phone and email labels. `src/components/SmartMemberAutofill.tsx`
  now waits for typed name input, shows only matching payer names and available
  phone/email details, and removes search/status/history/autofill pills while
  retaining contact autofill on selection. No database or backend changes.
- Why: owner requested a cleaner receipt-entry flow without exposing backend
  keys for local preview.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 56/56;
  `git diff --check` passed. No keys were accessed or changed.
- Deploy: no push or deploy. Local frontend changes only.
- Next: owner can push after review.

### 2026-12-06 — Simplified dashboard header, actions, KPI cards, and chart
- Did: updated `src/views/DashboardView.tsx` to remove the ledger subtitle;
  simplify receipt/expense action labels; rename Net Treasury Balance to Net
  Balance; remove KPI badges, extra descriptions, and UGX suffixes; and leave
  the cash-flow graph without its heading, legend, description, or Reports
  button. Simplified the now-unneeded daily KPI calculations. No database or
  backend changes.
- Why: owner requested a cleaner dashboard with only key amounts and the
  chart.
- Verified: `npm.cmd run lint` passed; `npm.cmd test` passed 56/56;
  `git diff --check` passed. Port 3000 was already occupied, but the existing
  Vite server served the edited dashboard module and the admin login opened in
  the browser. The authenticated dashboard was not visually confirmed.
- Deploy: no push or deploy. Local frontend changes only.
- Next: review the dashboard locally after signing in; push only when approved.

### 2026-12-06 — Added missing React typings and resolved TS diagnostics
- Did: added `@types/react` / `@types/react-dom` to `package.json` and `bun.lock`;
  explicitly typed motion variants in DashboardView and GenerateReceiptView;
  made the OTP input ref callback return void.
- Why: VS Code reported missing `react` and `react/jsx-runtime` declarations,
  leading to hundreds of cascading JSX errors. Installing the declarations
  exposed animation variant and ref callback typing errors that were also fixed.
- Verified: `npm.cmd run lint` passed, `npm.cmd test` passed 56/56,
  `npm.cmd run build` passed, and generated-router smoke tests passed 9/9.
- Deploy: standard commit/push; no database or environment changes.
- Next: reload the VS Code TypeScript server if stale diagnostics remain.

### 2026-12-05 (f) — Modal scroll fixes: shared Modal, body scroll lock, always-reachable action bars
- Did: NEW `src/components/ui/Modal.tsx` (overlay + viewport-capped panel + internally
  scrolling ModalBody + pinned ModalFooter, Esc closes top-most modal only, optional
  overlay-click close) and NEW `src/utils/scrollLock.ts` (ref-counted html/body scroll
  lock with scrollbar compensation + `useBodyScrollLock(active)` hook; coexists with the
  Sidebar's own lock). Refactored 22 hand-rolled overlays onto the shared Modal:
  MembersView (add/edit member, CSV import, claim link, merge), UserManagementView
  (delete confirm, add, edit, quick password, access diag), SquadView (player, contract,
  fixture, injury), MerchOrdersView (proof viewer, reject, deliver, cancel, supplier
  payment), ClubDocumentsView (upload), WebsiteCmsView (article + fixture editors),
  TransactionsView + SearchReceiptView (delete confirms), public MerchandisePage order
  sheet (Place order button now pinned). Print-styled modals kept their own DOM but
  gained the scroll lock: ReceiptModal, ExpenseVoucherModal, ExecutiveReportModal,
  WhatsAppShareModal, DashboardView delete confirm. Unused `X` imports removed.
- Why: owner reported (1) on tall popups (e.g. editing a member's details) the bottom of
  the form — the Save button — was unreachable; (2) while any modal was open the page
  behind it scrolled badly (no scroll lock, scroll chaining).
- Verified: `npx tsc --noEmit` clean; `npm test` **56/56**; `npm run build` OK and
  `api/router.js` rebuilt (backend untouched — byte-level re-bundle only); grep confirms
  only Modal.tsx itself + the 4 print modals + the Dashboard motion dialog keep raw
  overlays, and all of them lock the body scroll now.
- Deploy: frontend-only zip `basimbuzi-modal-scroll-fix.zip` → extract into the GitHub
  Desktop clone → commit → push (Vercel auto-deploys). No DB, no env, no backend
  changes; run nothing in Supabase.
- Next: guest (non-member) merch ordering recommendation delivered in chat — awaiting
  owner decision before building anything.

### 2026-12-05 (e) — Phase D BUILT: merch desk, 10 roles, club documents, squad, exec summary, privacy
- Did: FULL build in one pass (owner asked for everything at once).
  BACKEND: merch order lifecycle (`merch_orders`/`merch_events`, MER-2026
  numbering via next_receipt_number) with member endpoints
  (`/api/me/merch-orders*`: create+proof / list / proof / cancel) and staff
  endpoints (`/api/admin/merch/*`: list, detail, proof signed-URL,
  approve/reject/ready/deliver/cancel, analytics, supplier-payment locked to
  category "Merchandise Production"). Approve AUTO-ISSUES the SB receipt
  (category "Merchandise", excluded from member dues totals in mePayments).
  Emails: sendMerchMemberEmail (placed/proof_received/approved/rejected/ready/
  delivered) + buildMerchStaffAlert → notifyStaffRoles (TREASURER/OWNER or
  PROCUREMENT). Club documents (upload/list/soft-delete/signed download,
  canManageDocuments; read = secretary/president/VP/admin). Squad (players/
  contracts/matches/selection/stats/injuries, canManageSquad). Exec summary
  (`/api/admin/exec-summary`, aggregates only, canViewExecSummary). 6 new
  roles + 5 new permission flags (both mirrors + ALLOWED_ROLES + UI),
  university/diaspora-country/consent fields (claim, profile, admin upsert,
  review), /privacy public page, consent on claim + join-club + merch order,
  merchPaymentInfo CMS field. PRIVATE buckets payment-proofs/club-documents
  via lib/backend/storage.ts (data-URL ≤4MB, signed 5-min URLs, audited).
  FRONTEND: MerchOrdersView, ClubDocumentsView, SquadView, ExecSummaryView,
  PrivacyPage; MerchandisePage rewritten (member OTP sign-in → order sheet:
  shirt name/number/location/reference/proof/consent → MER number + My orders
  w/ timeline, re-upload, cancel); MemberPortalPage gains university/country/
  consent + claim lookup; MembersView university/country fields + directory
  chip (exec roles read-only via canEditMembers=false); UserManagementView 10
  roles + Phase D permission checkboxes; WebsiteCmsView payment-instructions
  textarea; GenerateReceiptView adds "Merchandise Production" category;
  Sidebar/App routing for merch/documents/squad/exec tabs. DB:
  `supabase/migration-phase-d.sql` (idempotent; also merged into schema.sql).
- Why: owner's Phase D request (manual payment-proof merch flow ending at
  DELIVERED, treasurer approval, procurement fulfilment + profit analytics,
  new roles incl. read-only execs, documents office, squad management,
  universities-only registration w/ diaspora, DPPA/CMA compliance).
- Verified: `npx tsc --noEmit` clean; `npm test` **56/56** (was 38; +merch
  logic + Phase D RBAC); api/router.js rebuilt 293 kb (grep-verified markers);
  `scripts/test-generated-router.js` **9/9**.
- Deploy: zip `basimbuzi-phase-d.zip` → extract into repo root → owner runs
  `supabase/migration-phase-d.sql` in Supabase SQL Editor FIRST → commit →
  push. No new env vars. See IMPLEMENTATION-GUIDE.md (10 steps) +
  BREACH-RUNBOOK.md; PHASE-D-PLAN.md is the design reference.
- Next: owner assigns the 6 new roles; fills merch payment info + kit
  prices; rotate Supabase service key + SESSION_SECRET (standing item);
  PDPO registration (legal, owner); later: chapters field, retention job,
  member data-export/anonymize, player photos.

### 2026-12-05 (d) — Phase D plan written (merch, roles, squad, documents, privacy) — NO code yet
- Did: full codebase exploration (roles/registration/merch/expenses/email/DB)
  + Uganda DPPA 2019 / Computer Misuse Act research → wrote `PHASE-D-PLAN.md`
  (repo root). Covers: manual payment-proof merch flow (order → treasurer
  approval → procurement delivery, statuses ending at DELIVERED, MER-2026
  numbering via next_receipt_number), auto SB receipt on approval, supplier
  payments through the existing EXP ledger ("Merchandise Production"
  category), 6 new roles (TREASURER, PROCUREMENT, SECRETARY, PRESIDENT,
  VICE_PRESIDENT, SPORTS_DIRECTOR) + 5 new permission flags + tab visibility
  matrix, Club Documents tab, Squad tab (players/contracts/matches/stats/
  injuries), Executive Summary spec, registration chapter/university/country
  + consent, DPPA compliance checklist (incl. PDPO registration action),
  UI direction, 4-phase delivery on `feature/phase-d-merch-roles`.
- Why: owner requested planning-first for the heavy Phase D expansion; plan
  must be approved and 5 open questions answered before building.
- Verified: plan file 602 lines, facts cross-checked against schema.sql,
  permissions.ts, handlers, router smoke docs (no code changed in this step).
- Deploy: nothing deployed. Next: owner reviews PHASE-D-PLAN.md §12, then
  Phase 0 begins on the new branch (migration + role matrix + registration +
  consent/privacy page + key rotation).

### 2026-12-05 (c) — Email templates restyled to the club crest brand (navy/gold)
- Did: `lib/backend/email.ts` templates redesigned to the owner's receipt
  inspo: white card on grey page, gold ribbon, crest header (real crest via
  NEW `public/logo-email.png`, a 144px transparent copy of public/logo.png,
  referenced as https://basimbuziv1.vercel.app/logo-email.png with alt-text
  fallback — data URIs are stripped by Gmail, so the file ships in public/),
  blue PAID / PAID OUT pill (app primary #2563eb), cream amount block (big
  UGX amount + purpose + RECEIPT/VOUCHER chip), clean label/value rows with
  pretty dates ("5 Dec 2026, 14:32"), Status row from `paymentStatus`,
  "Received from / Paid to" labels, footer band with the crest's three gold
  stars. OTP email: navy VERIFICATION pill + dashed-gold code box on cream.
  Table-based inline styles only (email-client safe); subject lines, text
  fallbacks, tags, dispatcher/transports/result types untouched. NEW
  `scripts/preview-emails.ts` captures the REAL rendered HTML by posing as
  the relay (see download/email-previews/ for the captured previews).
- Why: owner redesigned the app's receipt screens on a separate branch and
  wants the emails to match ("clean and authentic").
- Verified: Playwright screenshots of the captured HTML (inflow, outflow,
  OTP all render correctly); `npx tsc --noEmit` clean; `npm test` 38/38;
  `api/router.js` rebuilt; `scripts/test-generated-router.js` 9/9.
- Deploy: zip `basimbuzi-email-restyle.zip` → extract into the repo root (on
  the owner's working branch) → commit → push. No env vars, no DB changes.
- Next: owner merges the branch; verification steps from entry (b) still
  apply once the relay vars are set; rotate Supabase keys (standing item).

### 2026-12-05 (b) — Dual-provider email: Gmail relay primary, Brevo standby
- Did:
  - Owner feedback: Brevo rewrites the From address to its own authenticated
    domain for gmail senders; owner wants emails FROM the club's real Gmail
    (sc.basimbuzi1925@gmail.com — the settings organizationEmail). Decision:
    Apps Script Gmail relay = PRIMARY, Brevo stays = STANDBY (automatic
    fallback + the >100 emails/day switch). Brevo account and env vars stay
    untouched.
  - `lib/backend/email.ts`: added `sendViaAppsScript` (POSTs to the relay,
    15s timeout; maps secret-mismatch → AUTH, quota → QUOTA, login-page HTML
    → UNKNOWN with a hint, abort → NETWORK), `chooseEmailRoute()`
    (`EMAIL_PROVIDER` env, auto-detect prefers apps_script),
    `sendViaAnyProvider()` dispatcher (primary → automatic standby retry
    unless `EMAIL_FALLBACK=false`), `isEmailEnabled()` / `emailStatus()`.
    `sendOtpEmail` / `sendReceiptEmail` now dispatch. Result type gained
    `provider` (+ `fallbackUsed` on ok) — still the string 'ok' | 'error'
    discriminant; do not turn it into a boolean.
  - Handlers: `auth.ts` / `me.ts` / `transactions.ts` gates
    isBrevoEnabled → isEmailEnabled; EMAIL_SENT audits record "(via
    apps_script …)"; `misc.ts` health reports `checks.email` (checks.brevo
    kept for continuity).
  - NEW `EMAIL-RELAY-Code.gs` (ready-to-paste relay, SHARED_SECRET already
    filled = the Vercel value), NEW `EMAIL-RELAY-GUIDE.md` (owner setup:
    script.google.com → web app Anyone → Vercel vars → verify → switch
    table), `.env.example` rewritten, NEW `tests/email-provider.test.ts`
    (7 route-selection tests).
- Why: owner disliked Brevo's From rewriting; wants the real Gmail sender
  now and Brevo only as hidden standby for >100 emails/day or relay failure.
- Verified: `npx tsc --noEmit` clean; `npm test` 38/38 (31 + 7 new);
  `api/router.js` rebuilt (193.5 kb) and `scripts/test-generated-router.js`
  9/9; dual-provider code confirmed present in the bundle (16 marker hits).
- Deploy: zip `basimbuzi-gmail-relay.zip` → extract into repo root → commit
  → push. Owner then follows EMAIL-RELAY-GUIDE.md: create the relay in
  script.google.com as sc.basimbuzi1925@gmail.com, add the 3 new Vercel vars
  (EMAIL_PROVIDER / APPS_SCRIPT_EMAIL_URL / APPS_SCRIPT_EMAIL_SECRET,
  Production only), Redeploy. Until those vars exist the app keeps today's
  Brevo-only behaviour — safe either way.
- Next: guide Part 3 verification (relay ping in browser, OTP email from the
  real address, test receipt + email_status=SENT + audit "via apps_script",
  resend, delete test receipt); rotate Supabase keys pasted into chat
  (standing item).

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

## 8. Deferred ideas

- **Admin AI helper (owner-requested, 2026-12-08):** revisit when the owner
  asks. Desired scope: an assistant that can answer questions about transactions,
  members, and the wider app. Initial recommendation was read-only, with
  server-side allowlisted data tools, a dedicated permission flag, minimal data
  sent to the model, and explicit human confirmation before any future changes.
  Gemini was suggested for a synthetic-data prototype; review provider privacy,
  retention, and pricing terms before sending real member or financial data.
