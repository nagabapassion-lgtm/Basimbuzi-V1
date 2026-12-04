# CLAUDE.md

**Read [`AGENTS.md`](./AGENTS.md) first — it is the shared memory for every AI
agent working on this repo** (architecture, golden rules, current verified
numbers, data provenance, and the Session Log).

Before finishing any session you must follow the Maintenance Protocol in
AGENTS.md §6: prepend an entry to the Session Log (§7), update the Current
State numbers (§4) if data changed, and add any new pitfall to the Golden
Rules (§3).

Short orientation if you are in a hurry:

- Stack: React 19 + Vite + TS SPA (`src/`), serverless backend
  (`lib/backend/` bundled into the committed `api/router.js`), Supabase
  (project `oyuzefarbssrezozenhd`), Vercel (`basimbuziv1.vercel.app`).
- After editing anything in `lib/backend/`: `npm run build`, commit the
  rebuilt `api/router.js` (+ `.map`), then run `node scripts/test-generated-router.js`.
- Never `signInWithPassword` on the shared `getDb()` client — use
  `getAuthVerifier()` (see AGENTS.md §3 rule 2).
- Human workflow: changes ship as a zip → extracted into the GitHub Desktop
  clone → commit → push → Vercel auto-deploys. Nothing runs on their machine.
- Diagnostics: `/api/health` reports every layer; verify numbers against
  AGENTS.md §4 before trusting the dashboard.
