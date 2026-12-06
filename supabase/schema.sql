-- =====================================================================
-- SC BASIMBUZI — SUPABASE SCHEMA (single source of truth)
-- Run this ONCE in: Supabase Dashboard → SQL Editor → New query → paste → Run
-- Safe to re-run (idempotent: uses IF NOT EXISTS / OR REPLACE).
-- Region recommendation for the project itself: eu-central-1 (Frankfurt)
-- =====================================================================

-- ---------------------------------------------------------------------
-- 1. STAFF ACCOUNTS (mirrors Supabase Auth users)
--    Passwords NEVER live here — they live in Supabase Auth (hashed).
-- ---------------------------------------------------------------------
create table if not exists public.app_users (
  id          uuid primary key references auth.users(id) on delete cascade,
  email       text unique not null,
  name        text not null default '',
  role        text not null default 'ISSUER' check (role in ('OWNER','ADMIN','ISSUER','MEDIA','TREASURER','PROCUREMENT','SECRETARY','PRESIDENT','VICE_PRESIDENT','SPORTS_DIRECTOR')),
  status      text not null default 'ACTIVE' check (status in ('ACTIVE','INACTIVE')),
  permissions jsonb,
  created_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 2. ORGANIZATION SETTINGS (single row, id = 1)
-- ---------------------------------------------------------------------
create table if not exists public.settings (
  id         int primary key default 1 check (id = 1),
  data       jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ---------------------------------------------------------------------
-- 3. TREASURY TRANSACTIONS (receipts + expense vouchers)
--    receipt_number is the primary key: SB-2026-00042 / EXP-2026-00003
-- ---------------------------------------------------------------------
create table if not exists public.transactions (
  receipt_number   text primary key,
  transaction_id   text,
  member_id        text,
  type             text not null default 'INFLOW' check (type in ('INFLOW','OUTFLOW')),
  date             text not null default '',           -- YYYY-MM-DD (client format kept verbatim)
  time             text not null default '',           -- HH:mm:ss
  payer_name       text not null default '',           -- payer (inflow) or payee (outflow)
  payee            text,
  category         text,
  voucher_number   text,
  approved_by      text,
  phone            text not null default '',
  email            text not null default '',
  amount           numeric(14,2) not null default 0 check (amount >= 0),
  payment_purpose  text not null default '',
  payment_method   text not null default '',
  payment_reference text not null default '',
  notes            text not null default '',
  generated_by     text not null default '',
  operator_email   text not null default '',
  payment_status   text not null default 'COMPLETED',  -- COMPLETED|PENDING|REFUNDED|CANCELLED
  email_status     text not null default 'NOT_PROVIDED',
  sync_status      text,
  created_at       timestamptz not null default now()
);

create index if not exists idx_transactions_date   on public.transactions (date desc, time desc);
create index if not exists idx_transactions_member on public.transactions (member_id);
create index if not exists idx_transactions_email  on public.transactions (lower(email));
create index if not exists idx_transactions_phone  on public.transactions (phone);

-- ---------------------------------------------------------------------
-- 4. ATOMIC RECEIPT NUMBERING (no duplicate receipt numbers, ever)
--    scope is e.g. 'SB-2026' (inflow) or 'EXP-2026' (outflow)
-- ---------------------------------------------------------------------
create table if not exists public.receipt_counters (
  scope      text primary key,
  last_seq   int not null default 0,
  updated_at timestamptz not null default now()
);

create or replace function public.next_receipt_number(p_scope text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_seq int;
begin
  insert into receipt_counters (scope, last_seq) values (p_scope, 1)
  on conflict (scope) do update
    set last_seq = receipt_counters.last_seq + 1,
        updated_at = now()
  returning last_seq into v_seq;
  return p_scope || '-' || lpad(v_seq::text, 5, '0');
end;
$$;

-- ---------------------------------------------------------------------
-- 5. MEMBERS DIRECTORY
-- ---------------------------------------------------------------------
create table if not exists public.members (
  id                  text primary key,             -- memberId (SB-M001 / PAYER-0001)
  name                text not null,
  phone               text not null default '',
  email               text not null default '',
  address             text not null default '',
  gender              text not null default '',
  school              text not null default '',
  house               text not null default '',
  university          text not null default '',
  country             text not null default 'Uganda',
  consent_version     text not null default '',
  consent_at          timestamptz,
  role                text not null default '',     -- player / supporter / exec etc.
  status              text not null default '',
  last_payment_date   text not null default '',
  total_contributed   numeric(14,2) not null default 0,
  pre_nll_paid        numeric(14,2) not null default 0,
  spot_paid           numeric(14,2) not null default 0,
  paid_after          numeric(14,2) not null default 0,
  historical_paid     numeric(14,2) not null default 0,
  live_paid           numeric(14,2) not null default 0,
  expected_target_ugx numeric(14,2) not null default 0,
  remaining_ugx       numeric(14,2) not null default 0,
  dues_status         text not null default '',
  profile_status      text not null default '',
  payment_count       int not null default 0,
  last_purpose        text not null default '',
  source              text not null default '',
  claim_token         text not null default '',
  claim_token_expires_at timestamptz,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now()
);

create index if not exists idx_members_email on public.members (lower(email));
create index if not exists idx_members_phone on public.members (phone);
create index if not exists idx_members_name  on public.members (lower(name));

-- ---------------------------------------------------------------------
-- 6. MEMBER PROFILE SUBMISSIONS (claim/self-service updates)
-- ---------------------------------------------------------------------
create table if not exists public.member_submissions (
  id                text primary key,
  member_id         text not null,
  member_name       text not null default '',
  submitted_name    text not null default '',
  submitted_email   text not null default '',
  submitted_phone   text not null default '',
  submitted_address text not null default '',
  submitted_gender  text not null default '',
  submitted_school  text not null default '',
  submitted_house   text not null default '',
  submitted_university text not null default '',
  submitted_country    text not null default 'Uganda',
  consent_accepted  boolean not null default false,
  pre_nll_paid      numeric(14,2) not null default 0,
  spot_paid         numeric(14,2) not null default 0,
  paid_after        numeric(14,2) not null default 0,
  total_paid        numeric(14,2) not null default 0,
  submitted_at      timestamptz not null default now(),
  status            text not null default 'PENDING', -- PENDING|APPROVED|REJECTED
  reviewed_by       text,
  reviewed_at       timestamptz,
  review_notes      text
);

create index if not exists idx_submissions_email on public.member_submissions (lower(submitted_email));
create index if not exists idx_submissions_status on public.member_submissions (status);

-- ---------------------------------------------------------------------
-- 7. AUDIT LOG (append-only)
-- ---------------------------------------------------------------------
create table if not exists public.audit_log (
  id             bigint generated always as identity primary key,
  date           text not null default '',
  time           text not null default '',
  user_name      text not null default '',
  user_email     text not null default '',
  action         text not null default '',
  receipt_number text,
  transaction_id text,
  description    text not null default '',
  created_at     timestamptz not null default now()
);

create index if not exists idx_audit_created on public.audit_log (created_at desc);

-- ---------------------------------------------------------------------
-- 8. PUBLIC WEBSITE CONTENT (single row, id = 1; news/fixtures/merch jsonb)
-- ---------------------------------------------------------------------
create table if not exists public.site_content (
  id         int primary key default 1 check (id = 1),
  content    jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by text
);

-- ---------------------------------------------------------------------
-- 9. SUPPORTER INQUIRIES (public "Join the Club" form)
-- ---------------------------------------------------------------------
create table if not exists public.inquiries (
  id         text primary key,
  full_name  text not null default '',
  phone      text not null default '',
  email      text not null default '',
  interest   text not null default 'General',
  message    text not null default '',
  status     text not null default 'NEW',          -- NEW|CONTACTED
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 10. LOGIN / MEMBER OTP CODES (hashed, expiring — never stored plain)
-- ---------------------------------------------------------------------
create table if not exists public.otp_codes (
  email      text primary key,
  code_hash  text not null,                        -- sha256(code + salt)
  purpose    text not null default 'STAFF_LOGIN',  -- STAFF_LOGIN|MEMBER_LOGIN
  expires_at timestamptz not null,
  attempts   int not null default 0,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- 10b. STAFF INVITE LINKS (self-service password setup, 2026-12-07)
--      Only the SHA-256 hash of the single-use link token is stored; the
--      staff member chooses their own password on the public /set-password
--      page. Full definitions in migration-staff-invites.sql.
-- ---------------------------------------------------------------------
create table if not exists public.user_invites (
  id          uuid primary key default gen_random_uuid(),
  email       text        not null,
  token_hash  text        not null,
  role        text        not null default '',
  invited_by  text        not null default '',
  expires_at  timestamptz not null,
  used_at     timestamptz,
  created_at  timestamptz not null default now()
);
create unique index if not exists user_invites_token_hash_key on public.user_invites (token_hash);
create index if not exists user_invites_email_idx on public.user_invites (email);

-- ---------------------------------------------------------------------
-- 11. STORAGE BUCKET for site images (logo, hero, news, merch photos)
--     Public read; uploads happen only through the app's API functions.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('site-media', 'site-media', true)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 12. LOCK IT DOWN (Row Level Security)
--     The Vercel/AI-Studio API functions use the service_role key, which
--     bypasses RLS. With NO policies below, the anon/public key can touch
--     NOTHING directly. The browser never holds any Supabase key at all.
-- ---------------------------------------------------------------------
alter table public.app_users           enable row level security;
alter table public.settings            enable row level security;
alter table public.transactions        enable row level security;
alter table public.receipt_counters    enable row level security;
alter table public.members             enable row level security;
alter table public.member_submissions  enable row level security;
alter table public.audit_log           enable row level security;
alter table public.site_content        enable row level security;
alter table public.inquiries           enable row level security;
alter table public.otp_codes           enable row level security;
alter table public.user_invites        enable row level security;

-- ---------------------------------------------------------------------
-- 14. MERCH ORDER LIFECYCLE (Phase D) — full definitions in
--     migration-phase-d.sql (identical, idempotent).
-- ---------------------------------------------------------------------
create table if not exists public.merch_orders (
  id                text primary key,
  member_id         text not null,
  member_name       text not null default '',
  member_email      text not null default '',
  member_phone      text not null default '',
  item_id           text not null default '',
  item_name         text not null default '',
  size              text not null default '',
  shirt_name        text not null default '',
  shirt_number      int not null default 0,
  price_ugx         numeric(14,2) not null default 0 check (price_ugx >= 0),
  status            text not null default 'PLACED' check (status in
                    ('PLACED','PAYMENT_SUBMITTED','PAYMENT_APPROVED','READY','DELIVERED','REJECTED','CANCELLED')),
  payment_reference text not null default '',
  location          text not null default '',
  notes             text not null default '',
  proof_path        text not null default '',
  proof_uploaded_at timestamptz,
  rejection_reason  text not null default '',
  approved_by       text,
  approved_at       timestamptz,
  ready_by          text,
  ready_at          timestamptz,
  delivered_by      text,
  delivered_at      timestamptz,
  delivery_note     text not null default '',
  cancelled_by      text,
  cancel_reason     text not null default '',
  receipt_number    text,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create index if not exists idx_merch_orders_status  on public.merch_orders (status);
create index if not exists idx_merch_orders_member  on public.merch_orders (member_id);
create index if not exists idx_merch_orders_created on public.merch_orders (created_at desc);

create table if not exists public.merch_events (
  id          bigint generated always as identity primary key,
  order_id    text not null,
  actor_email text not null default '',
  from_status text not null default '',
  to_status   text not null default '',
  note        text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists idx_merch_events_order on public.merch_events (order_id, created_at);

-- 15. CLUB DOCUMENTS (private bucket, soft delete)
create table if not exists public.club_documents (
  id           text primary key,
  title        text not null,
  category     text not null default 'OTHER' check (category in ('MINUTES','CONTRACT','POLICY','FINANCE','OTHER')),
  meeting_date text not null default '',
  file_path    text not null default '',
  file_name    text not null default '',
  file_size    int not null default 0,
  notes        text not null default '',
  uploaded_by  text not null default '',
  uploaded_at  timestamptz not null default now(),
  deleted_at   timestamptz
);
create index if not exists idx_club_docs_uploaded on public.club_documents (uploaded_at desc);

-- 16. SQUAD (players, contracts, gameweeks, selection, stats, injuries)
create table if not exists public.players (
  id            text primary key,
  member_id     text,
  full_name     text not null,
  position      text not null default '' check (position in ('GK','DF','MF','FW','')),
  jersey_number int,
  dob           text not null default '',
  status        text not null default 'ACTIVE' check (status in ('ACTIVE','INJURED','SUSPENDED','LEFT')),
  joined_at     timestamptz,
  left_at       timestamptz,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index if not exists idx_players_name on public.players (full_name);

create table if not exists public.player_contracts (
  id          bigint generated always as identity primary key,
  player_id   text not null,
  kind        text not null default 'SIGNING' check (kind in ('SIGNING','TRIAL','RENEWAL')),
  signed_on   text not null default '',
  expires_on  text not null default '',
  notes       text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists idx_player_contracts_player on public.player_contracts (player_id);

create table if not exists public.matches (
  id          text primary key,
  gameweek    int,
  opponent    text not null default '',
  competition text not null default '',
  kickoff_at  timestamptz,
  venue       text not null default '',
  our_score   int,
  their_score int,
  status      text not null default 'SCHEDULED' check (status in ('SCHEDULED','COMPLETED','CANCELLED')),
  created_by  text not null default '',
  created_at  timestamptz not null default now()
);
create index if not exists idx_matches_kickoff on public.matches (kickoff_at desc);

create table if not exists public.match_selections (
  id        bigint generated always as identity primary key,
  match_id  text not null,
  player_id text not null,
  role      text not null default 'BENCH' check (role in ('STARTER','BENCH','RESERVE')),
  unique (match_id, player_id)
);

create table if not exists public.match_stats (
  id        bigint generated always as identity primary key,
  match_id  text not null,
  player_id text not null,
  goals     int not null default 0 check (goals >= 0),
  assists   int not null default 0 check (assists >= 0),
  yellow    int not null default 0 check (yellow >= 0),
  red       int not null default 0 check (red >= 0),
  minutes   int not null default 0 check (minutes >= 0),
  note      text not null default '',
  unique (match_id, player_id)
);
create index if not exists idx_match_stats_player on public.match_stats (player_id);

create table if not exists public.injuries (
  id                  bigint generated always as identity primary key,
  player_id           text not null,
  description         text not null default '',
  started_on          text not null default '',
  expected_return_on  text not null default '',
  cleared_on          text,
  status              text not null default 'OPEN' check (status in ('OPEN','CLEARED')),
  created_at          timestamptz not null default now()
);
create index if not exists idx_injuries_player on public.injuries (player_id, status);

-- 17. PRIVATE STORAGE BUCKETS (payment proofs + club documents)
insert into storage.buckets (id, name, public)
values ('payment-proofs','payment-proofs', false)
on conflict (id) do nothing;
insert into storage.buckets (id, name, public)
values ('club-documents','club-documents', false)
on conflict (id) do nothing;

alter table public.merch_orders       enable row level security;
alter table public.merch_events       enable row level security;
alter table public.club_documents     enable row level security;
alter table public.players            enable row level security;
alter table public.player_contracts   enable row level security;
alter table public.matches            enable row level security;
alter table public.match_selections   enable row level security;
alter table public.match_stats        enable row level security;
alter table public.injuries           enable row level security;

-- ---------------------------------------------------------------------
-- 13. SERVER PRIVILEGES (service_role)
--     The app's API server (Vercel functions / Express / the import
--     script) connects with the service_role key. On newer projects,
--     tables created via the SQL Editor do NOT automatically receive
--     table-level privileges for service_role, which shows up as
--     "permission denied for table ..." during the data import.
--     These grants make it explicit and cover future tables too.
--     (Safe to re-run — GRANT statements are idempotent.)
-- ---------------------------------------------------------------------
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on function public.next_receipt_number(text) to service_role;
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;

-- Done. Next step: import your data (see MIGRATION_GUIDE.md).
