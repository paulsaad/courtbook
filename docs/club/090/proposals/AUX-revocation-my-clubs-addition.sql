-- Aux proposal, 13 Dec (for Main's review; NOT applied to any draft): an ADDITION to F-R1
-- (docs/club/090/proposals/F-R1-closing-account-club-powers.sql on #457, sha256 89f4130e658f).
--
-- Why: the app closes the club workspace from my_clubs (lib/desk/context.tsx): a club no longer listed drops every
-- cached screen of it and discards late answers (deskIsolation I1 I2 I11 I13). With F-R1 alone a closing member is
-- refused on every call but still LISTED, so the open desk keeps showing its cached data (customer phones included),
-- and the app cannot tell this from a passing refusal (both answer forbidden).
-- Evidence: mobile/e2e/club090/revocation.mjs (real app source, local DB): drafts 1/5 closing, F-R1 4/5,
-- F-R1 + this 5/5; with R-2 (b) applied the same way to the six helpers AND my_clubs, suspended 5/5 too.
--
-- 1. F-R1 (closing):
create or replace function my_clubs()
returns table (club_id uuid, slug text, name text, role text, rank int, timezone text, payment_mode text, published boolean, is_demo boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, s.role, rank_of(s.role), c.timezone, c.payment_mode::text, c.active, c.is_demo
    from club_staff s join clubs c on c.id = s.club_id
   where s.profile_id = auth.uid() and not deletion_requested(auth.uid())
   order by c.name
$$;

-- 2. If Paul chooses R-2 (b): the same condition everywhere F-R1 uses deletion_requested(caller), i.e.
--    (deletion_requested(x) or exists (select 1 from account_suspensions where profile_id = x))
--    in the six helpers and in my_clubs above. Trialled as /tmp variants; one shared helper would be cleaner.
