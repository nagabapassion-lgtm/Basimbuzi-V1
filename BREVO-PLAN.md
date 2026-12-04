# BREVO-PLAN.md — Connecting Real Email to SC Basimbuzi V1

> Status: **PLAN ONLY — nothing has been built yet.**
> Written 2026-12-05. Execution starts only when the owner says "go".
> This file can be committed to the repo root next to the other docs, or just
> used as the working plan.

---

## 0. Decision confirmed: Brevo next, NOT Apps Script

Checked against our own records before writing this plan:

- **MIGRATION_GUIDE.md** (written at migration time) lists the next step as:
  *"Brevo email — receipt emails + OTP codes by email (the code hooks are
  already in place)."*
- **AGENTS.md §2** architecture table: `Email | Brevo — NOT integrated yet |
  OTP codes are shown on screen (devCode) for now`.
- **Every session log since 2026-11-26** lists "Brevo integration for real
  OTP emails" as an open Next item.
- **Apps Script is the OLD system we already replaced.** The migration to
  Supabase (2026-11-25) was specifically to get away from the Google Apps
  Script backend. The Apps Script mentions still in the code are dead
  leftovers of that old system. Per owner's decision (2026-12-05) they will
  now be **erased from the code and frontend as part of the Phase C build**
  (see the cleanup list there) — folded into the same session so it costs
  one build, not two.

Also recorded per owner's decision on 2026-12-05: **opening balance stays 0 —
the money records are complete and up to date as they are.** No opening
balance task remains.

---

## 1. What Brevo is (60-second version, for someone who has never used it)

Brevo is an email-sending service (like a post office for app-generated
email). Our app hands it a message — "send this 6-digit code to
nagabapassion@gmail.com" — and Brevo delivers it to the inbox. No email
server of our own, nothing to install, free plan is enough:

| Fact | Value (Brevo Free plan) |
|---|---|
| Cost | Free forever, no credit card |
| Daily limit | **300 emails/day**, resets daily, unused sends don't roll over |
| If we exceed 300 | Transactional emails beyond 300 are held in a retry queue (up to 1,000) and delivered the next day |
| Footer | Emails carry a small "Sent with Brevo" sticker (harmless, removable only on paid plans) |
| Users on account | 1 (the owner) — fine, only the app uses it |

**Why 300/day is plenty for us:** we have 4 staff accounts (OTP codes on
demand), 276 members (receipt emails only when a member actually provides an
email address — historically most don't), and the member portal codes.
Realistic volume is single digits per day, worst case a few dozen. Even a
busy registration day fits with ~10x headroom.

Sources: help.brevo.com (Free plan limits, pricing), developers.brevo.com
(Send a transactional email).

---

## 2. What we will wire up (4 features, hooks already exist in the code)

| # | Feature | Today (no Brevo) | After Brevo |
|---|---|---|---|
| 1 | **Staff sign-in codes** (`POST /api/auth/send-otp`) | 6-digit code shown ON SCREEN in the app (`devCode`) | Code arrives in the staff member's email inbox; nothing shown on screen |
| 2 | **Member portal sign-in codes** (`POST /api/me/send-code`) | Code shown on screen | Code emailed to the member |
| 3 | **Receipt emails on creation** (`POST /api/transactions` when an email is filled in) | Email field saved but nothing sent; `email_status` stays NOT_PROVIDED | Formatted receipt email sent automatically; status becomes SENT (or FAILED / QUOTA_EXCEEDED) |
| 4 | **"Resend receipt email" button** (Dashboard / Transactions / Search / Success screens — the buttons already exist) | Returns "Email delivery is queued — Brevo integration pending" (a placeholder message) | Actually sends the email again and updates the status |

The database is already ready for this: the `transactions` table has an
`email` column and an `email_status` column, and the whole UI already
displays SENT / PENDING / FAILED / QUOTA_EXCEEDED badges. **No database
schema changes are needed.**

---

## 3. How it will work (architecture)

```
App (Vercel)                          Brevo (free account)
─────────────                         ───────────────────
staff clicks "Email me a code"  ──►   API call: POST /v3/smtp/email
  api/router.js handler                with api-key header
  lib/backend/email.ts (new)     ◄──   { "messageId": "..." } = delivered
  then: email_status = SENT
                                        ▼
                                   recipient's inbox
```

- We call Brevo's REST API directly with `fetch` — **no SDK, no new npm
  packages**, so the build/bundle process stays exactly as it is.
- New environment variables (live only in Vercel, never in the repo):
  `BREVO_API_KEY`, `BREVO_SENDER_EMAIL`, `BREVO_SENDER_NAME`.
- **Feature flag built in:** if `BREVO_API_KEY` is missing, the app behaves
  exactly like today (codes on screen, placeholder messages). This makes the
  whole thing safe to deploy and trivially reversible.

## 4. Design decisions (locked in now so execution has no judgment calls)

1. **API v3, not SMTP.** One clean HTTPS call; nothing to configure per email.
2. **Send and WAIT inside the request** (await the Brevo call, 10-second
   timeout). Vercel functions can be frozen after responding, so
   fire-and-forget is unreliable. Worst case the receipt takes ~2–4s to
   confirm instead of ~1–2s — only when an email is actually being sent.
3. **A failed email NEVER blocks a receipt.** The money record is sacred:
   receipt is saved first, email is attempted second. If Brevo fails, the
   receipt still exists, status shows FAILED, and staff can hit Resend.
   OTP codes are the exception — if the code email fails, we say so and
   staff use password login instead (all 4 accounts have passwords).
4. **Error mapping to the statuses the UI already knows:** 401/403 (bad key)
   → FAILED + honest error; quota/429 → QUOTA_EXCEEDED; network/timeout →
   FAILED. Every send attempt is written to `audit_log`
   (EMAIL_SENT / EMAIL_FAILED) so there's a paper trail.
5. **Sender identity:** "SC Basimbuzi \<sc.basimbuzi@gmail.com\>" — verified
   once by clicking the link in Brevo's confirmation email. No custom domain
   will be bought (owner's decision, 2026-12-05). See §4b for what that
   means in practice. Replies are always pointed back to
   sc.basimbuzi@gmail.com via the email's Reply-To header.
6. **Vercel env vars go to Production only** — Preview deployments keep
   showing codes on screen, so testing can never email real people by
   accident.
7. **What does NOT change:** receipt numbering (SB-2026 / EXP-2026), dashboard
   math, members data, passwords, database schema, deployment process.

### 4b. Gmail sender without a domain — what Brevo does, and how we stay out of spam

Since Feb 2024 Google / Yahoo / Microsoft enforce new sender rules
(SPF + DKIM + DMARC authentication). Those records can only be set on a
domain you OWN — nobody can add them to `gmail.com`, so the orange warning
Brevo showed when the sender was added **cannot be cleared without a domain**.
That is fine, because:

- The hard, enforced rules apply to **bulk senders — 5,000+ emails/day**.
  We will send single digits per day. We are nowhere near them.
- For free senders like Gmail, Brevo itself keeps us compliant: it
  **automatically replaces the From address with an authenticated one**
  (transactional mail goes out as something like
  `sc.basimbuzi@<account-id>.t-sender-sib.com`) — signed by Brevo's own
  authenticated domain, so it passes Google's technical checks and is not
  rejected outright. The display **name still shows as "SC Basimbuzi"**, and
  the **Reply-To stays sc.basimbuzi@gmail.com**, so replies reach the club's
  real inbox. Source: help.brevo.com, "Comply with Gmail, Yahoo, and
  Microsoft's requirements for email senders".
- The honest trade-off: the raw From address looks technical instead of
  `sc.basimbuzi@gmail.com`. At our volume this matters little; recipients
  judge by display name + content + the fact they were expecting the email.

**The anti-spam playbook at our scale (these matter more than DNS records):**

1. **The 4 staff: first email → click "Not spam" and add the sender to
   contacts.** Staff OTP is the most important email flow; after this
   one-time action per inbox, delivery is effectively guaranteed.
2. **Transactional only, never marketing.** Every email goes to someone who
   just asked for a code or just made a payment. That is exactly what spam
   filters are designed to allow. Bulk announcements to all 276 members
   stay out of scope (§8) — that is the scenario that would get us flagged.
3. **Clean, simple emails.** Short subject ("Your SC Basimbuzi sign-in code:
   123456" / "Receipt SB-2026-00067 — UGX 100,000"), minimal HTML, no
   ALL-CAPS, no marketing language, no unnecessary links or attachments.
4. **One consistent sender identity** — always the same name and address,
   never rotating senders.
5. **Replies are welcome** (replyTo = sc.basimbuzi@gmail.com) — a reply is
   the strongest positive signal a recipient's mailbox can give.

**If deliverability ever actually becomes a problem** (people report emails
in spam or not arriving): the permanent fix is a cheap domain (~US$10–15/year)
with DKIM/DMARC set up in Brevo's Domains page. That can be added ANY time
later with **zero code changes** — only Brevo settings + the sender env var.
The owner decided not to buy one now; that decision is respected and nothing
in this plan depends on it.

---

## 5. Execution plan — phase by phase

### Phase A — YOU: create the Brevo account (~25 min, one time)

Exact clicks, in order. Do this with the nagabapassion@gmail.com inbox open
in another tab.

1. Go to **brevo.com** → **Sign up free** → register with
   `nagabapassion@gmail.com` and a **brand-new password** (do not reuse any
   password you already use — especially not your app one).
2. Brevo sends a confirmation email → open it → click the confirmation link.
3. First-login questionnaire appears (country, company…). Answer roughly
   (Company: "SC Basimbuzi", industry: Sports/Non-profit) — these answers do
   not affect transactional email. Skip whatever is skippable.
4. **If Brevo asks for a phone number to activate the account, that's
   normal** — it's anti-spam verification for new accounts. Enter your phone,
   get the SMS code, verify.
5. **Register the sender** (required before any email can be sent):
   - Bottom-left corner → **Settings** → **Senders, Domains & IPs** →
     **Senders** tab → **Add a sender**.
   - From name: `SC Basimbuzi` · From email: `sc.basimbuzi@gmail.com` → Save.
   - Brevo emails a confirmation link to that address → open it → click it.
   - The sender must show as **verified/active** before you continue.
   - DONE ✓ (2026-12-05). The orange warning that appeared about Google/Yahoo/
     Microsoft compliance is **expected for every Gmail sender** and cannot be
     cleared without owning a domain — it does not stop us from sending.
     Brevo handles compliance for us automatically (see §4b).
6. **Create the API key:**
   - **Settings** → **SMTP & API** → **API Keys (v3)** tab →
     **Generate a new API key (v3)**.
   - Brevo will ask for a verification code (sent to your email/phone) — that
     is their extra security step for sensitive actions. Enter it.
   - Name the key `Basimbuzi Production` → Generate.
   - Copy the key (starts with `xkeysib-`) into a notepad. **It is shown only
     once.** If you lose it, just generate another.
7. You are done in Brevo. Log out. You never need to open it again for this
   integration (no campaigns, no contacts, no templates — our app does
   everything through the API).

### Phase B — YOU: add the keys to Vercel (~5 min)

1. Vercel dashboard → **basimbuzi** project → **Settings** →
   **Environment Variables**.
2. Add these three, and tick **Production only** (leave Preview and
   Development unchecked):
   - `BREVO_API_KEY` = the `xkeysib-...` key
   - `BREVO_SENDER_EMAIL` = `sc.basimbuzi@gmail.com`
   - `BREVO_SENDER_NAME` = `SC Basimbuzi`
3. No redeploy needed yet — the code that reads them arrives in Phase C.

### Phase C — ME: build it (one working session, nothing for you to do)

Files I will touch (then rebuild `api/router.js` per Golden rule #1 and run
the 9/9 smoke test):

| File | Change |
|---|---|
| `lib/backend/email.ts` **(new)** | Brevo client: `isBrevoEnabled()`, `sendBrevoEmail()` (POST `https://api.brevo.com/v3/smtp/email`, api-key header, 10s timeout, error mapping), plus two templates: the 6-digit code email and the receipt email (club colours, UGX amounts formatted like `1,735,000`, receipt number, payer, date, purpose, method, operator) |
| `lib/backend/handlers/auth.ts` | Staff OTP: if Brevo enabled → send email, respond WITHOUT the on-screen code; if the send fails → honest error, "please use password login". If not enabled → today's behaviour, unchanged |
| `lib/backend/handlers/me.ts` | Same pattern for member portal codes |
| `lib/backend/handlers/transactions.ts` | Receipt creation: after save + audit, send email if one is on the receipt, set email_status; resend endpoint: replace the "Brevo integration pending" placeholder with a real send |
| `lib/backend/handlers/misc.ts` | `/api/health` gains a `brevo: configured / not_configured` line (presence check only — no quota used) |
| `.env.example` | Document the 3 new variables |
| `src/views/LoginView.tsx`, `src/views/public/MemberPortalPage.tsx` | Verify the on-screen code box only appears when the API actually returns one (it should already; fix if not) |
| `AGENTS.md` | Session log + §2 email row + data numbers if changed |

Also included: audit-log entries for every send, and a small optional script
`scripts/test-brevo.mjs` for one-shot test emails.

**Apps Script cleanup (same session, same zip — owner decision 2026-12-05).**
Everything below is dead code from the pre-Supabase era; each file is
audited for imports before deletion, and the TypeScript compile + full test
suite + 9/9 router smoke test prove nothing load-bearing was touched:

| Action | Target |
|---|---|
| DELETE | `src/data/gasBackendCode.ts` — the entire old GAS backend (~1,400 lines) embedded in the app; biggest bundle shrink too |
| DELETE | `src/views/SetupGuideView.tsx` — the "Apps Script Backend" settings page that invites staff to configure a backend that no longer exists |
| EDIT | `src/components/Sidebar.tsx` + `src/components/Header.tsx` — remove the "Apps Script Backend" tab and its title |
| EDIT | `src/context/AppContext.tsx` — remove the 'Apps Script Backend' setup label and the GAS-authorization toast branch |
| EDIT | `src/utils/security.ts` — remove `isValidGasUrl` |
| DELETE/EDIT | `src/hooks/usePaymentHistory.ts` — delete if nothing imports it (audit first) |
| EDIT | `src/views/UserManagementView.tsx`, `src/views/TransactionsView.tsx`, `src/services/api.ts` — strip GAS wording from staff-facing text and any dead `VITE_GAS_URL` branches (audit each usage) |
| EDIT | `.env.example` — remove the legacy `VITE_GAS_URL` block |
| EDIT | `tests/critical-logic.test.ts` — drop the `isValidGasUrl` test |

**What deliberately STAYS:** historical mentions in AGENTS.md /
MIGRATION_GUIDE.md / API-CLEANUP-NOTE.md (documentation, not code); the API
wire-field name `coveredGasReceipts` (backend already returns `[]`; renaming
a live API field is a breaking change for zero benefit); and git history
itself — the deleted old code remains recoverable from GitHub forever if a
provenance question ever needs it.

### Phase D — BOTH: verify against the live site (~15 min)

1. I ship the zip → you extract into the clone → commit → push → Vercel
   deploys (same routine as always).
2. Check `/api/health` → line shows `brevo: configured`.
3. **OTP test:** log out → choose "email me a code" → code arrives in the
   nagabapassion@gmail.com inbox (check spam on first ever delivery) → enter
   it → signed in. On-screen code no longer displayed.
4. **Receipt email test:** generate a small test receipt (payer "Email Test",
   UGX 1,000, email = nagabapassion@gmail.com) → formatted receipt email
   arrives → I confirm `email_status = SENT` directly in the database →
   delete the test receipt.
5. **Resend test:** before deleting it, hit the resend button → second email
   arrives, status still SENT.
6. **Cleanup check:** log in → Settings — the "Apps Script Backend" tab is
   gone; click through Dashboard, Transactions, Members, Reports once each to
   confirm the app is unchanged apart from that.

### Phase E — ME: closeout

Update AGENTS.md session log and numbers; record the owner's decision that
opening balance stays 0; update the §2 Legacy row (Apps Script code removed
from the repo); carry forward the standing reminders (rotate the Supabase
service key; Brevo key never needs rotation unless it leaks).

---

## 6. Failure playbook (what to do when something goes wrong)

| Symptom | Cause | Fix |
|---|---|---|
| Code email lands in Spam | First-time sender | Mark "Not spam" once; Gmail learns. The app's message already tells users to do this |
| `/api/health` shows `brevo: not_configured` | Env var missing/typo'd in Vercel | Fix the variable → Deployments → Redeploy |
| Sends fail with FAILED everywhere | API key was regenerated or deleted | Paste the fresh key into Vercel → Redeploy |
| QUOTA_EXCEEDED badge | 300/day cap hit | Extra sends queue at Brevo and deliver next day; realistically impossible at our volume unless bulk features are added later |
| Everything broken, need to go back NOW | — | Delete `BREVO_API_KEY` in Vercel → Redeploy → app returns to today's behaviour exactly (codes on screen, placeholder resend message). Nothing in the database needs undoing |

## 7. Security notes

- The Brevo key lives **only** in Vercel environment variables — never in the
  repo, never in a chat message, never in a file.
- If a key is ever accidentally exposed, regeneration is trivial
  (Settings → SMTP & API → delete the key, generate a new one, update Vercel,
  redeploy) — much easier than the Supabase key rotation.
- The default plan needs **no key sharing at all**: Phase D verifies through
  the real app UI, and I verify statuses directly in the database with the
  access I already have.

## 8. Out of scope for this phase (say the word if you want them later)

- Monthly/weekly summary email to the owner (e.g., "November: in 9,041,000 /
  out 1,735,000").
- Bulk announcements to all members (different Brevo product — campaigns —
  plus 300/day cap planning; also spam-law considerations).
- Expense-notification emails to the owner on every voucher.
- Custom sending domain (only worth it if the club buys a domain).

## 9. What I need from you to start

1. A "go" from you.
2. Phase A done (Brevo account + sender verified + API key in hand).
3. Phase B done (the three env vars in Vercel, Production only).
4. If you get stuck anywhere in Phase A, tell me which screen you're on and
   I'll walk you through it click by click.

**Total effort:** ~30 minutes of your clicks (A+B), one build session from
me, ~15 minutes of joint verification. Same day, start to finish.
