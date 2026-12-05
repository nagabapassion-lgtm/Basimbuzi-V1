-- =====================================================================
-- SC BASIMBUZI — PHASE D MIGRATION (Merch, Roles, Squad, Documents, Privacy)
-- Run ONCE in: Supabase Dashboard → SQL Editor → New query → paste → Run
-- Safe to re-run (idempotent: IF NOT EXISTS / OR REPLACE / drop-if-exists).
-- Nothing here destroys existing data — all changes are additive except
-- the app_users role CHECK constraint, which is widened (never narrowed).
-- =====================================================================

-- ---------------------------------------------------------------------
-- 14. MERCH ORDERS (member kit orders with payment-proof verification)
--     id = MER-2026-00001 (atomic via next_receipt_number)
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

-- 15. ORDER TIMELINE (one row per transition — powers the member timeline view)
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

-- ---------------------------------------------------------------------
-- 16. CLUB DOCUMENTS (minutes, contracts, policies, finance records)
--     Private storage bucket + soft delete; downloads are audited.
-- ---------------------------------------------------------------------
create table if not exists public.club_documents (
  id           text primary key,                -- DOC-2026-00001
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

-- ---------------------------------------------------------------------
-- 17. PLAYERS (squad roster — optionally linked to a member record)
-- ---------------------------------------------------------------------
create table if not exists public.players (
  id            text primary key,               -- SB-P-00001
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

-- 18. PLAYER CONTRACTS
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

-- 19. MATCHES / GAMEWEEKS
create table if not exists public.matches (
  id          text primary key,                 -- MT-2026-00001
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

-- 20. MATCHDAY SQUAD SELECTION (unique match+player)
create table if not exists public.match_selections (
  id        bigint generated always as identity primary key,
  match_id  text not null,
  player_id text not null,
  role      text not null default 'BENCH' check (role in ('STARTER','BENCH','RESERVE')),
  unique (match_id, player_id)
);

-- 21. PER-MATCH STATS (career totals are derived from these rows)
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

-- 22. INJURIES (an OPEN injury flags the player unavailable in selection)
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

-- ---------------------------------------------------------------------
-- 23. REGISTRATION UPGRADE — universities, diaspora country, consent
-- ---------------------------------------------------------------------
alter table public.members add column if not exists university text not null default '';
alter table public.members add column if not exists country   text not null default 'Uganda';
alter table public.members add column if not exists consent_version text not null default '';
alter table public.members add column if not exists consent_at timestamptz;

alter table public.member_submissions
  add column if not exists submitted_university text not null default '',
  add column if not exists submitted_country    text not null default 'Uganda',
  add column if not exists consent_accepted     boolean not null default false;

alter table public.inquiries
  add column if not exists consent_accepted boolean not null default false;

-- ---------------------------------------------------------------------
-- 24. NEW STAFF ROLES (widens the existing check constraint)
--     OWNER | ADMIN | ISSUER | MEDIA | TREASURER | PROCUREMENT |
--     SECRETARY | PRESIDENT | VICE_PRESIDENT | SPORTS_DIRECTOR
-- ---------------------------------------------------------------------
alter table public.app_users drop constraint if exists app_users_role_check;
alter table public.app_users add constraint app_users_role_check check (role in
  ('OWNER','ADMIN','ISSUER','MEDIA','TREASURER','PROCUREMENT','SECRETARY',
   'PRESIDENT','VICE_PRESIDENT','SPORTS_DIRECTOR'));

-- ---------------------------------------------------------------------
-- 25. PRIVATE STORAGE BUCKETS
--     public=false → nothing is reachable without a short-lived signed URL
--     issued by authorized API routes only.
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('payment-proofs','payment-proofs', false)
on conflict (id) do nothing;

insert into storage.buckets (id, name, public)
values ('club-documents','club-documents', false)
on conflict (id) do nothing;

-- ---------------------------------------------------------------------
-- 26. LOCK IT DOWN + server privileges (same policy as the base schema:
--     RLS enabled with ZERO policies — only the service_role key used by
--     the API functions can touch these tables).
-- ---------------------------------------------------------------------
alter table public.merch_orders       enable row level security;
alter table public.merch_events       enable row level security;
alter table public.club_documents     enable row level security;
alter table public.players            enable row level security;
alter table public.player_contracts   enable row level security;
alter table public.matches            enable row level security;
alter table public.match_selections   enable row level security;
alter table public.match_stats        enable row level security;
alter table public.injuries           enable row level security;

grant all on public.merch_orders       to service_role;
grant all on public.merch_events       to service_role;
grant all on public.club_documents     to service_role;
grant all on public.players            to service_role;
grant all on public.player_contracts   to service_role;
grant all on public.matches            to service_role;
grant all on public.match_selections   to service_role;
grant all on public.match_stats        to service_role;
grant all on public.injuries           to service_role;

-- Done. Verify in the app: /api/health → all checks ok, then sign in and
-- check the new sidebar tabs appear for the roles you assign.
