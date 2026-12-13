-- PROPOSAL (WS10, 13 Dec night; NOT a draft, NOT applied anywhere): F-R1. A club member whose account closure has started
-- (deletion_requested: requested, closing, closed, held, data_removed) keeps every club power while the membership row
-- exists and the access token is valid (up to 1 h after the ban). Today only tables with the 0086 lockout trigger refuse
-- that person's writes; the 0.9.0 club tables (club_ledger, cash_sessions, club_invitations, booking_notes, …) have no
-- such trigger and every club read is open. This makes the club-rank helpers treat that caller as having no club rank.
-- Same signatures, owners, grants and FOR SHARE locking; to be folded into draft 0140 (migration 0136) if Paul accepts.
-- Platform suspension (account_suspensions) is NOT covered: Paul decides (WS10 decision R-2).
create or replace function club_rank(p_club uuid) returns int language sql stable security definer set search_path = public as $$
  select case when deletion_requested(auth.uid()) then 0
              else coalesce((select rank_of(role) from club_staff where club_id = p_club and profile_id = auth.uid()), 0) end $$;
create or replace function club_can(p_club uuid, p_min int) returns boolean language plpgsql volatile security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null or p_club is null then return false; end if;
  select role into r from club_staff where club_id = p_club and profile_id = auth.uid() for share;
  if rank_of(r) >= p_min and not deletion_requested(auth.uid()) then return true; end if;
  if admin_may_change_club() then
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (auth.uid(), 'admin', p_club, 'admin_access', 'rank ' || p_min);
    return true;
  end if;
  return false;
end $$;
create or replace function club_member_can(p_club uuid, p_min int) returns boolean language plpgsql volatile security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null or p_club is null then return false; end if;
  select role into r from club_staff where club_id = p_club and profile_id = auth.uid() for share;
  return rank_of(r) >= p_min and not deletion_requested(auth.uid());
end $$;
create or replace function club_member_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and p_club is not null and not deletion_requested(auth.uid())
     and rank_of((select role from club_staff where club_id = p_club and profile_id = auth.uid())) >= p_min $$;
create or replace function is_staff_of(p_club uuid) returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() or (not deletion_requested(auth.uid()) and exists (
    select 1 from club_staff where club_id = p_club and profile_id = auth.uid())) $$;
-- the website's media routes act for a signed-in member through the service key (p_actor): the same rule
create or replace function assert_club_editor_as(p_actor uuid, p_club uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if p_actor is null then raise exception 'not_authenticated'; end if;
  if deletion_requested(p_actor) then raise exception 'forbidden'; end if;
  if exists (select 1 from club_staff where club_id = p_club and profile_id = p_actor and rank_of(role) >= 2 for share) then return; end if;
  if exists (select 1 from profiles where id = p_actor and 'admin' = any(roles)) and admin_club_changes_allowed() then
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (p_actor, 'admin', p_club, 'admin_access', 'media');
    return;
  end if;
  if club_setup_admin_as(p_actor, p_club, 'photos') then perform club_setup_log(p_actor, p_club, 'photos'); return; end if;
  raise exception 'forbidden';
end $$;
