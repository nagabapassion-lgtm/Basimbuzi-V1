-- ===========================================================================
-- STAFF INVITES — self-service password setup (2026-12-07)
--
-- What this adds: ONE new table, `user_invites`, backing the "add staff
-- without setting their password" flow. The owner adds a staff member by
-- name/email/role; the staff member gets a single-use, 72-hour link to
-- /set-password and chooses their OWN password. Only the SHA-256 HASH of the
-- link token is stored — never the token itself, never any password.
--
-- Idempotent: safe to re-run.
-- HOW TO RUN: Supabase Dashboard → SQL Editor → paste ALL → Run.
-- ===========================================================================

create table if not exists public.user_invites (
  id          uuid primary key default gen_random_uuid(),
  email       text        not null,              -- staff email the link is for
  token_hash  text        not null,              -- sha256(token) — the raw token lives only in the email
  role        text        not null default '',   -- role at invite time (display only)
  invited_by  text        not null default '',   -- operator email who sent the link
  expires_at  timestamptz not null,              -- 72h after creation
  used_at     timestamptz,                       -- set when the password was saved (single use)
  created_at  timestamptz not null default now()
);

-- Fast token lookup; also guarantees a token hash can only exist once.
create unique index if not exists user_invites_token_hash_key on public.user_invites (token_hash);
create index if not exists user_invites_email_idx on public.user_invites (email);

-- ---------------------------------------------------------------------
-- LOCK IT DOWN (same policy as every table in this project: RLS enabled
-- with ZERO policies — only the service_role key used by the API can
-- touch this table).
-- ---------------------------------------------------------------------
alter table public.user_invites enable row level security;

grant all on public.user_invites to service_role;

-- Done. Verify: add a staff member in the Administrators tab (no password
-- field any more) → the staff member receives "Welcome to SC Basimbuzi — set
-- your password" → they choose their own password → Audit Logs shows
-- INVITE_SENT and PASSWORD_SET.
