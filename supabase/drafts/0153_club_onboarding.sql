-- 0153 (DRAFT, 11 Dec, campaign III WS5 + WS6) — onboarding a newly approved club, and the read-only overview of every
-- club's onboarding. NOT in supabase/migrations; local databases only. Depends on 0081 (readiness, publish guard),
-- 0089/0092 (readiness rows as they are today), 0140 (roles, club_access_log), 0143 (weekly and date hours), 0150.
--
-- Kept deliberately small for the pilot (no self-service sign-up, no review queue): Paul (a platform admin) creates the
-- club, the club or Paul fills it in with the existing screens, Paul approves it with a written reason once every
-- required item is in place and its first owner is assigned (0150), and then publishes it. A state is DERIVED from the
-- club's real configuration and three recorded facts; nothing is typed by hand:
--
--   draft            created; nothing required beyond the name is in place yet
--   incomplete       some required items are in place, not all
--   ready_for_review every required item is in place, not yet approved by MatchSlot
--   approved         approved by MatchSlot (who, when, why recorded), not yet visible to players
--   published        visible to players and bookable
--   unpublished      approved and published before, now hidden (temporarily; bookings already made stay valid)
--
-- A club that is approved but has since lost a required item (a court removed, prices gone) reports 'incomplete' with
-- the item named; it cannot be published again until fixed (the 0081 guard already refuses it).
--
-- Bookings: players can only book a published club (0081/0129, unchanged), and the desk's pricing reads only published
-- clubs too. New here, as a database guarantee whatever the path: a booking written by a signed-in caller at a club
-- MatchSlot has not approved is refused ('club_not_approved'). Demo clubs and server work are not affected.
--
-- Existing clubs (WS6): approved at migration time with the reason "in service before 0.9.0 onboarding (0153)", and the
-- ones visible now are recorded as published since their creation. Nothing about their courts, prices, bookings,
-- customers, money, staff or visibility changes. Their missing owner is shown, never chosen automatically.

alter table clubs add column if not exists approved_at timestamptz;
alter table clubs add column if not exists approved_by uuid;
alter table clubs add column if not exists approval_reason text;
alter table clubs add column if not exists first_published_at timestamptz;
alter table clubs add column if not exists unpublished_at timestamptz;
alter table clubs add column if not exists unpublished_reason text;
do $$ begin
  alter table clubs add constraint clubs_approval_complete check ((approved_at is null) = (approval_reason is null));
exception when duplicate_object then null; end $$;
-- the access log learns three MatchSlot actions
alter table club_access_log drop constraint if exists club_access_log_action_check;
alter table club_access_log add constraint club_access_log_action_check check (action = any (array['invited', 'invitation_revoked',
  'accepted', 'confirmed', 'role_changed', 'removed', 'left', 'transfer_requested', 'transfer_accepted', 'transfer_approved',
  'transfer_refused', 'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
  'club_approved', 'club_published', 'club_unpublished']));

-- The new columns are MatchSlot's record. authenticated holds table-level UPDATE on clubs (the admin page writes the
-- table directly under the "admin update" policy), so a column revoke would not hold: a trigger refuses any signed-in
-- change to them unless one of the functions below set the transaction-local flag.
create or replace function clubs_onboarding_columns_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or current_setting('club090.onboarding_write', true) = 'on' then return new; end if;
  if (new.approved_at, new.approved_by, new.approval_reason, new.unpublished_at, new.unpublished_reason)
     is distinct from (old.approved_at, old.approved_by, old.approval_reason, old.unpublished_at, old.unpublished_reason)
     or (new.first_published_at is distinct from old.first_published_at and not (new.active and not old.active)) then
    raise exception 'onboarding_record_read_only';
  end if;
  return new;
end $$;
revoke all on function clubs_onboarding_columns_guard() from public, anon, authenticated;

-- Server work (no signed-in caller: seeds, the SQL editor, fixtures) stays trusted, as 0081 does for publishing: a club
-- inserted that way is approved by that act, and says so. A club created by a signed-in caller (the admin page) starts
-- unapproved: clubs_publish_guard below clears these on INSERT.
alter table clubs alter column approved_at set default now();
alter table clubs alter column approval_reason set default 'created by server work (no signed-in caller)';

-- WS6 backfill: every club that exists when this draft is applied is "in service" (approved), never re-reviewed silently
update clubs set approved_at = created_at, approval_reason = 'in service before 0.9.0 onboarding (0153)'
 where approved_at is null;
update clubs set first_published_at = created_at where active and first_published_at is null;

-- D-A1 (decided 11 Dec: read-only) keeps onboarding a platform duty: 0140's club_in_onboarding now answers from the
-- approval record. A club MatchSlot has not approved yet is being set up, and a platform admin may fill in its
-- non-money data (audited, as before); from approval on, the admin only reads it. Clubs in service before 0153 are
-- approved by the backfill above, so the admin is read-only there from the start.
create or replace function club_in_onboarding(p_club uuid) returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from clubs where id = p_club and approved_at is null) $$;
revoke all on function club_in_onboarding(uuid) from public, anon, authenticated;

-- The onboarding checklist: 0081's readiness rows (required, unchanged) plus what 0.9.0 adds. section groups the items
-- the way the onboarding page shows them. Internal (no permission check): club_onboarding_status wraps it.
create or replace function club_onboarding_rows(p_club uuid)
returns table (section text, item text, required boolean, ok boolean, detail text)
language plpgsql stable security definer set search_path = public as $$
declare c clubs%rowtype; n int; s text;
begin
  select * into c from clubs where id = p_club;
  if not found then return; end if;
  return query
  select case r.item when 'name' then 'identity' when 'location' then 'identity' when 'contact' then 'identity'
                     when 'hours' then 'hours' when 'courts' then 'courts' when 'prices' then 'prices'
                     when 'prices_unambiguous' then 'prices' when 'staff' then 'staff' when 'payment' then 'payment'
                     else 'other' end,
         r.item, true, r.ok, r.detail
    from club_readiness_rows(p_club) r;
  -- 0.9.0: a real club needs its first owner before MatchSlot approves it (OD-1, OD-2); 0150 assigns it
  section := 'staff'; item := 'owner'; required := not c.is_demo;
  ok := exists (select 1 from club_staff where club_id = p_club and role = 'owner');
  detail := case when ok then null else 'assign the first owner (MatchSlot, with a written reason)' end; return next;
  section := 'rules'; item := 'cancellation'; required := true; ok := c.cancel_cutoff_hours between 0 and 168;
  detail := case when ok then c.cancel_cutoff_hours || ' h before the start' else 'set a cancellation cut-off between 0 and 168 hours' end; return next;
  section := 'rules'; item := 'grid'; required := true; ok := true;   -- slot and lengths are database constraints already
  detail := c.slot_minutes || '-minute grid, bookings ' || c.min_booking_minutes || '–' || c.max_booking_minutes || ' min'; return next;
  -- recommended: the club can open without them, the page is poorer
  section := 'identity'; item := 'description'; required := false; ok := nullif(btrim(coalesce(c.description, '')), '') is not null;
  detail := case when ok then null else 'a few lines players read before booking' end; return next;
  select count(*) into n from club_media where club_id = p_club;
  section := 'photos'; item := 'photos'; required := false; ok := c.cover_url is not null or n > 0;
  detail := case when ok then null else 'a cover photo or a gallery photo' end; return next;
  section := 'identity'; item := 'facilities'; required := false; ok := c.facilities_confirmed_at is not null;
  detail := case when ok then null else 'confirm the facilities (parking, showers, …), even if none' end; return next;
  select string_agg(distinct k.sport, ', ' order by k.sport) into s from courts k where k.club_id = p_club and k.active;
  section := 'courts'; item := 'sports'; required := false; ok := s is not null; detail := coalesce(s, 'no active court yet'); return next;
  select count(*) into n from club_weekly_hours where club_id = p_club;
  section := 'hours'; item := 'weekly_schedule'; required := false; ok := n > 0;
  detail := case when ok then n || ' weekly intervals' else 'one daily opening (' || to_char(c.open_time, 'HH24:MI') || '–' || to_char(c.close_time, 'HH24:MI') || ') for every day' end; return next;
  select count(distinct on_date) into n from club_date_hours where club_id = p_club and on_date >= (now() at time zone c.timezone)::date;
  section := 'hours'; item := 'special_dates'; required := false; ok := true;
  detail := case when n > 0 then n || ' upcoming special dates' else 'none planned' end; return next;
end $$;
revoke all on function club_onboarding_rows(uuid) from public, anon, authenticated;

create or replace function club_onboarding_state(p_club uuid) returns text
language sql stable security definer set search_path = public as $$
  with c as (select * from clubs where id = p_club),
       r as (select * from club_onboarding_rows(p_club) where required),
       m as (select count(*) filter (where not ok) missing,
                    count(*) filter (where ok and item not in ('name', 'hours', 'payment', 'prices_unambiguous', 'cancellation', 'grid')) done from r)
  select case
           when (select active from c) then 'published'
           when (select missing from m) > 0 then case when (select done from m) = 0 then 'draft' else 'incomplete' end
           when (select approved_at from c) is null then 'ready_for_review'
           when (select first_published_at from c) is not null then 'unpublished'
           else 'approved' end
    from c
$$;
revoke all on function club_onboarding_state(uuid) from public, anon, authenticated;

-- One club's onboarding (its managers and owners, or a platform admin): the state, and every item.
create or replace function club_onboarding_status(p_club uuid)
returns table (state text, section text, item text, required boolean, ok boolean, detail text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from clubs where id = p_club) or not club_rank_at_least(p_club, 2) then raise exception 'not_found'; end if;
  return query select club_onboarding_state(p_club), r.* from club_onboarding_rows(p_club) r;
end $$;
revoke all on function club_onboarding_status(uuid) from public, anon;
grant execute on function club_onboarding_status(uuid) to authenticated;

-- MatchSlot approves a club once every required item is in place (owner included for a real club). One call, a written
-- reason, an access-log row. Approving an approved club again answers its existing approval (idempotent).
create or replace function admin_approve_club(p_club uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype; missing text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select * into c from clubs where id = p_club for update;
  if not found then raise exception 'not_found'; end if;
  if c.approved_at is not null then
    return jsonb_build_object('approved_at', c.approved_at, 'replayed', true);
  end if;
  select string_agg(item, ', ' order by item) into missing from club_onboarding_rows(p_club) where required and not ok;
  if missing is not null then raise exception 'club_not_ready' using detail = missing; end if;
  perform set_config('club090.onboarding_write', 'on', true);
  update clubs set approved_at = now(), approved_by = auth.uid(), approval_reason = btrim(p_reason) where id = p_club;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'admin', p_club, null, 'club_approved', null, null, btrim(p_reason));
  return jsonb_build_object('approved_at', now(), 'replayed', false);
end $$;
revoke all on function admin_approve_club(uuid, text) from public, anon, authenticated;
grant execute on function admin_approve_club(uuid, text) to authenticated;

-- Publish or hide (platform admin). Publishing needs MatchSlot's approval and every required item (0081's guard checks
-- the readiness rows again). Hiding needs a reason; bookings already made stay valid and are not touched.
create or replace function admin_set_club_published(p_club uuid, p_published boolean, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype; missing text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() then raise exception 'forbidden'; end if;
  select * into c from clubs where id = p_club for update;
  if not found then raise exception 'not_found'; end if;
  if p_published is null then raise exception 'bad_value'; end if;
  if p_published = c.active then return club_onboarding_state(p_club); end if;              -- already so: nothing changes
  perform set_config('club090.onboarding_write', 'on', true);
  if p_published then
    if c.approved_at is null and not c.is_demo then raise exception 'club_not_approved'; end if;
    select string_agg(item, ', ' order by item) into missing from club_onboarding_rows(p_club) where required and not ok;
    if missing is not null then raise exception 'club_not_ready' using detail = missing; end if;
    update clubs set active = true, first_published_at = coalesce(first_published_at, now()), unpublished_at = null, unpublished_reason = null where id = p_club;
  else
    if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
    update clubs set active = false, unpublished_at = now(), unpublished_reason = btrim(p_reason) where id = p_club;
  end if;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'admin', p_club, null, case when p_published then 'club_published' else 'club_unpublished' end, null, null,
          coalesce(nullif(btrim(p_reason), ''), 'published'));
  return club_onboarding_state(p_club);
end $$;
revoke all on function admin_set_club_published(uuid, boolean, text) from public, anon, authenticated;
grant execute on function admin_set_club_published(uuid, boolean, text) to authenticated;

-- The 0081 guard, extended: a signed-in caller can make a club visible only once MatchSlot approved it (demo clubs
-- excepted) and its readiness rows pass (unchanged). The admin's direct table update (the 0.8.0 admin page) meets the
-- same rule, so the old switch cannot skip approval.
create or replace function clubs_publish_guard() returns trigger
language plpgsql security definer set search_path = public as $$
declare missing text;
begin
  if auth.uid() is null then return new; end if;
  if tg_op = 'INSERT' then
    new.active := false;                    -- a new club cannot be ready: it has no courts, prices or staff yet
    new.approved_at := null; new.approved_by := null; new.approval_reason := null; new.first_published_at := null;
    return new;
  end if;
  if new.active and not old.active then
    if new.approved_at is null and not new.is_demo then raise exception 'club_not_approved'; end if;
    select string_agg(item, ', ') into missing from club_readiness_rows(new.id) where not ok;
    if missing is not null then raise exception 'club_not_ready: %', missing; end if;
    new.first_published_at := coalesce(new.first_published_at, now());
  end if;
  return new;
end $$;
revoke all on function clubs_publish_guard() from public, anon, authenticated;
drop trigger if exists clubs_onboarding_columns_guard on clubs;
create trigger clubs_onboarding_columns_guard before update on clubs for each row execute function clubs_onboarding_columns_guard();

-- A desk booking at a club MatchSlot has not approved is refused (a half-configured club takes no bookings at all).
-- Signed-in callers only, as the guard above; demo clubs excepted.
create or replace function bookings_need_approved_club() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  if exists (select 1 from clubs where id = new.club_id and approved_at is null and not is_demo) then
    raise exception 'club_not_approved';
  end if;
  return new;
end $$;
revoke all on function bookings_need_approved_club() from public, anon, authenticated;
drop trigger if exists bookings_need_approved_club on bookings;
create trigger bookings_need_approved_club before insert on bookings for each row execute function bookings_need_approved_club();

-- The website's way to assign the first owner (0150 takes an account id): by the email the owner signed up with.
-- Same rules as admin_set_club_owner (MatchSlot only, a written reason, first owner only, access log).
create or replace function admin_set_club_owner_by_email(p_club uuid, p_email text, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() then raise exception 'forbidden'; end if;
  select id into v from auth.users where lower(email) = lower(btrim(coalesce(p_email, '')));
  if v is null then raise exception 'user_not_found'; end if;
  return admin_set_club_owner(p_club, v, p_reason);
end $$;
revoke all on function admin_set_club_owner_by_email(uuid, text, text) from public, anon, authenticated;
grant execute on function admin_set_club_owner_by_email(uuid, text, text) to authenticated;

-- WS6: every club's onboarding at a glance, for MatchSlot (read only). Owner-only work that waits while a club has no
-- owner is named, so Paul sees what each missing owner holds up.
create or replace function admin_clubs_onboarding()
returns table (club_id uuid, slug text, name text, is_demo boolean, state text, owner_count int, staff_count int,
               missing_required text, missing_recommended text, upcoming_bookings int, ledger_entries int,
               waiting_for_an_owner text)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select c.id, c.slug, c.name, c.is_demo, club_onboarding_state(c.id),
         (select count(*)::int from club_staff s where s.club_id = c.id and s.role = 'owner'),
         (select count(*)::int from club_staff s where s.club_id = c.id),
         (select string_agg(r.item, ', ' order by r.item) from club_onboarding_rows(c.id) r where r.required and not r.ok),
         (select string_agg(r.item, ', ' order by r.item) from club_onboarding_rows(c.id) r where not r.required and not r.ok),
         (select count(*)::int from bookings b where b.club_id = c.id and b.status in ('confirmed', 'pending') and b.start_at > now()),
         (select count(*)::int from club_ledger l where l.club_id = c.id),
         case when exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner') then null
              else 'refunds handed back, waivers and adjustments; 93-day money reports; staff roles; the access log' end
    from clubs c
   order by (c.is_demo), c.name;
end $$;
revoke all on function admin_clubs_onboarding() from public, anon, authenticated;
grant execute on function admin_clubs_onboarding() to authenticated;
