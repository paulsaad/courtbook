-- DRAFT 0150 — existing clubs after the roles migration (0140): first-owner onboarding (WS5, 11 Dec). NOT in
-- supabase/migrations: applied only to local databases by supabase/tests/club090/build.sh. Depends on 0140 (roles,
-- access log, lock_club_members), 0141 (club_ledger) and 0143 (none needed; read only).
--
-- 0140 turns every existing member into a manager. No club has an owner afterwards, and owner-only work (online money,
-- refund settlement, waivers, voiding others' entries, financial reports, managing managers, the access log) has nobody
-- to do it until MatchSlot assigns each club's first owner. This draft makes that step explicit and safe:
--   1. club_ownership_preflight()  (admin, read only): every club, what it holds, and whether it needs an owner decision.
--      It never proposes a person: who owns a club is a business fact MatchSlot confirms outside the database.
--   2. admin_set_club_owner(...)    now assigns the FIRST owner only. A club that already has an owner is refused
--      (owner_exists): adding or replacing an owner is a TRANSFER (request_ownership_transfer → accept → approve, 0140),
--      never a silent second assignment. Assigning the same person again answers 'unchanged' (safe to repeat after an
--      interruption). A receptionist or manager is never promoted unless an admin names exactly that person with a reason.
--   3. club_owner_assignment_report() (admin, read only): every first-owner assignment and transfer, from the access log,
--      with whether that person is still the owner.
-- Booking and reception work does not depend on an owner: ownerless clubs keep every receptionist and manager function
-- (and 0140's safeguard no longer blocks member changes there; see club_keeps_an_owner).

create or replace function admin_set_club_owner(p_club uuid, p_profile uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare old_role text; other_owner uuid;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  -- review of #435 (11 Dec): a platform admin never assigns the first owner role to themselves (that would give admin
  -- status a club's owner rights, money included, indirectly); another admin must assign it, with a reason
  if p_profile is not null and p_profile = auth.uid() then raise exception 'self_assignment'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if not exists (select 1 from clubs where id = p_club) then raise exception 'club_not_found'; end if;
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'not_found'; end if;
  if exists (select 1 from account_deletions where subject_id = p_profile and status not in ('done', 'cancelled')) then raise exception 'account_closing'; end if;
  perform lock_club_members(p_club);                         -- serializes two admins assigning at the same moment
  select role into old_role from club_staff where club_id = p_club and profile_id = p_profile for update;
  if old_role = 'owner' then return 'unchanged'; end if;     -- a repeat after an interrupted or lost answer
  select profile_id into other_owner from club_staff where club_id = p_club and role = 'owner' limit 1;
  if other_owner is not null then raise exception 'owner_exists'; end if;   -- a second owner is a transfer, not this
  insert into club_staff (club_id, profile_id, role, created_by) values (p_club, p_profile, 'owner', auth.uid())
  on conflict (club_id, profile_id) do update set role = 'owner';
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'admin', p_club, p_profile, 'owner_assigned', old_role, 'owner', p_reason);
  return 'assigned';
end $$;
revoke all on function admin_set_club_owner(uuid, uuid, text) from public;
grant execute on function admin_set_club_owner(uuid, uuid, text) to authenticated;

-- One row per club. needs_owner_decision: active (bookable or being prepared) and no owner. 'state' is descriptive:
-- live (active, not a demo) / demo / inactive. Counts only; no names, phones or e-mails of players.
create or replace function club_ownership_preflight()
returns table (club_id uuid, slug text, name text, state text, owners int, managers int, receptionists int,
               future_bookings int, ledger_entries int, online_payments int, contact_complete boolean,
               needs_owner_decision boolean, note text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select c.id, c.slug, c.name,
         case when not c.active then 'inactive' when c.is_demo then 'demo' else 'live' end,
         (select count(*)::int from club_staff s where s.club_id = c.id and s.role = 'owner'),
         (select count(*)::int from club_staff s where s.club_id = c.id and s.role = 'manager'),
         (select count(*)::int from club_staff s where s.club_id = c.id and s.role = 'receptionist'),
         (select count(*)::int from bookings b where b.club_id = c.id and b.status in ('confirmed', 'pending') and b.end_at > now()),
         (select count(*)::int from club_ledger l where l.club_id = c.id),
         (select count(*)::int from payments p where p.club_id = c.id),
         (coalesce(btrim(c.contact_phone), '') <> '' or coalesce(btrim(c.contact_email), '') <> ''),
         c.active and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner'),
         case
           when exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner') then 'has an owner'
           when not c.active then 'inactive: decide before it is published'
           when not exists (select 1 from club_staff s where s.club_id = c.id) then 'no staff: owner to be identified; MatchSlot support runs it meanwhile'
           when (select count(*) from club_staff s where s.club_id = c.id) = 1 then 'one member: confirm whether that person owns the club (never assumed)'
           else 'several members: confirm which person owns the club (never assumed)'
         end
    from clubs c
   order by (c.active and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')) desc, c.name;
end $$;
revoke all on function club_ownership_preflight() from public;
grant execute on function club_ownership_preflight() to authenticated;

create or replace function club_owner_assignment_report()
returns table (at timestamptz, club text, action text, subject text, actor text, reason text, still_owner boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select l.at, c.name, l.action, coalesce(ps.name, '(closed account)'), coalesce(pa.name, 'MatchSlot'), l.reason,
         exists (select 1 from club_staff s where s.club_id = l.club_id and s.profile_id = l.subject and s.role = 'owner')
    from club_access_log l join clubs c on c.id = l.club_id
    left join profiles ps on ps.id = l.subject left join profiles pa on pa.id = l.actor
   where l.action in ('owner_assigned', 'transfer_approved')
   order by l.at;
end $$;
revoke all on function club_owner_assignment_report() from public;
grant execute on function club_owner_assignment_report() to authenticated;
