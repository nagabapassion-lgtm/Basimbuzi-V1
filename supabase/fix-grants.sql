-- =====================================================================
-- SC BASIMBUZI — TABLE ACCESS FIX (service_role grants)
-- Run ONCE in: Supabase dashboard → SQL Editor → New query → paste → Run.
-- Safe to run any number of times.
--
-- Why: tables created in the SQL Editor on newer Supabase projects do NOT
-- get table privileges for the `service_role` key that the app and the
-- import script use — they fail with "permission denied for table X".
-- (The same trap hit `members` during the import; this fixes it for every
-- table at once, including `settings`, `app_users`, `transactions`, etc.)
-- =====================================================================

-- Access to everything that exists right now:
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- The same access for anything created in the future:
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant all on functions to service_role;

-- =====================================================================
-- VERIFICATION — the run output should show the grant commands applied.
-- Then:
--   1. Open https://YOUR-SITE.vercel.app/api/health  →  expect
--      "status": "ok"
--   2. Log in with the owner account (password kept private, not in this repo)
--   3. Check Supabase Table Editor row counts: members = 275,
--      transactions = 361, app_users = 4  (import anything missing —
--      see MIGRATION_GUIDE.md Step 3; re-running never duplicates)
-- =====================================================================
