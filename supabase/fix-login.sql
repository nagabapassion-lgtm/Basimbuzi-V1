-- =====================================================================
-- SC BASIMBUZI — LOGIN FIX
-- Run this ONCE in: Supabase dashboard → SQL Editor → New query → paste
-- everything → Run. It is safe to run more than once (idempotent).
--
-- What it fixes:
--   1. Sets the real password for all 4 staff accounts in Supabase Auth
--      (the import only set passwords on FIRST creation, so users that
--      already existed ended up with no usable password).
--   2. Confirms all 4 email addresses (unconfirmed emails cannot sign in).
--   3. Recreates the missing OWNER row in app_users for
--      nagabapassion@gmail.com (linked to its Supabase Auth UID).
--   4. Re-affirms the ISSUER role + ACTIVE status for the other three.
--
-- Passwords after this script (kept private — known to the club owner;
-- NOT written here. Change them in Supabase Auth if ever needed):
-- =====================================================================

-- 1) Real passwords for all four staff accounts ------------------------
update auth.users
set encrypted_password = '$2b$10$3i3UYKo77kKFf5Tfm2X3zu89uc844vs7dpEVS4Sq.RTWoLHycXUVC',
    updated_at = now()
where email = 'nagabapassion@gmail.com';

update auth.users
set encrypted_password = '$2b$10$zAgx/0RCOYTtVqVErtQz.OHGsgUC1R/tWWVCYRo9Md2V68Zz0UGNy',
    updated_at = now()
where email = 'jotham.itungo@gmail.com';

update auth.users
set encrypted_password = '$2b$10$9/SX9LMnyq30n1NemWZwG.r2oh7wmGxpQu1CImpJwX2CwE9Vq2CVO',
    updated_at = now()
where email = 'passionwork94@gmail.com';

update auth.users
set encrypted_password = '$2b$10$lWKiO7QyyAJJn11m.vzsve2qxQUZrp3SsvTupCvftiVFEwGX9bB4y',
    updated_at = now()
where email = 'hildanamy7@gmail.com';

-- 2) Confirm all four email addresses (required for sign-in) -----------
-- NOTE: auth.users.confirmed_at is a GENERATED column on current Supabase
-- projects (it maintains itself), so only email_confirmed_at is set here.
update auth.users
set email_confirmed_at = coalesce(email_confirmed_at, now()),
    updated_at         = now()
where email in (
  'nagabapassion@gmail.com',
  'jotham.itungo@gmail.com',
  'passionwork94@gmail.com',
  'hildanamy7@gmail.com'
);

-- 3) Recreate the missing OWNER profile in app_users -------------------
insert into public.app_users (id, email, name, role, status, permissions)
select u.id, u.email, 'Passion', 'OWNER', 'ACTIVE', null
from auth.users u
where u.email = 'nagabapassion@gmail.com'
on conflict (email) do update
  set name = 'Passion',
      role = 'OWNER',
      status = 'ACTIVE',
      id = excluded.id;

-- 4) Re-affirm the other three staff profiles --------------------------
update public.app_users
set role = 'ISSUER', status = 'ACTIVE'
where email in (
  'jotham.itungo@gmail.com',
  'passionwork94@gmail.com',
  'hildanamy7@gmail.com'
);

-- =====================================================================
-- VERIFICATION — run the whole script; the results shown at the bottom
-- should list 4 users, all confirmed, all with a password, all ACTIVE.
-- =====================================================================
select u.email,
       (u.email_confirmed_at is not null) as email_confirmed,
       (length(coalesce(u.encrypted_password, '')) > 0) as has_password,
       p.role,
       p.status
from auth.users u
left join public.app_users p on p.email = u.email
where u.email in (
  'nagabapassion@gmail.com',
  'jotham.itungo@gmail.com',
  'passionwork94@gmail.com',
  'hildanamy7@gmail.com'
)
order by u.email;
