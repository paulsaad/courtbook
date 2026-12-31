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
-- the access log learns three MatchSlot actions (and keeps 0151's customer_details_removed and text_redacted)
alter table club_access_log drop constraint if exists club_access_log_action_check;
alter table club_access_log add constraint club_access_log_action_check check (action = any (array['invited', 'invitation_revoked',
  'accepted', 'confirmed', 'role_changed', 'removed', 'left', 'transfer_requested', 'transfer_accepted', 'transfer_approved',
  'transfer_refused', 'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
  'club_approved', 'club_published', 'club_unpublished', 'customer_details_removed', 'text_redacted', 'drawer_closed_by_owner']));

-- The new columns are MatchSlot's record. authenticated holds table-level UPDATE on clubs (the admin page writes the
-- table directly under the "admin update" policy), so a column revoke would not hold: a trigger refuses any signed-in
-- change to them unless one of the functions below set the transaction-local flag.
create or replace function clubs_onboarding_columns_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Campaign IV (WS6): a retired device-test fixture stays retired, for EVERY caller, server work included: its
  -- retirement mark and generation never change again (and the check below keeps it inactive while it is marked)
  if old.fixture_retired_at is not null
     and (new.fixture_retired_at, new.fixture_generation) is distinct from (old.fixture_retired_at, old.fixture_generation) then
    raise exception 'fixture_retired_permanently';
  end if;
  if auth.uid() is null then return new; end if;
  -- review of #435 round 2 (WS1): the two migration-only marks, in_service_before_090 (OD-2's transition exception) and
  -- is_demo (no approval, no owner, simulated payment), are never changed by a signed-in caller, not even through
  -- MatchSlot's own functions (none of them writes either). A demo flip would otherwise skip approval and the owner and
  -- publish a real club, or turn a published demo club real without them. Server work (no signed-in caller) only.
  if (new.in_service_before_090, new.is_demo, new.fixture_generation, new.fixture_retired_at)
     is distinct from (old.in_service_before_090, old.is_demo, old.fixture_generation, old.fixture_retired_at) then
    raise exception 'onboarding_record_read_only';
  end if;
  if current_setting('club090.onboarding_write', true) = 'on' then return new; end if;
  if (new.approved_at, new.approved_by, new.approval_reason, new.unpublished_at, new.unpublished_reason)
     is distinct from (old.approved_at, old.approved_by, old.approval_reason, old.unpublished_at, old.unpublished_reason)
     or (new.first_published_at is distinct from old.first_published_at and not (new.active and not old.active)) then
    raise exception 'onboarding_record_read_only';
  end if;
  return new;
end $$;
revoke all on function clubs_onboarding_columns_guard() from public, anon, authenticated;

-- WS6 (dfx-090-club.1): the device-test fixture marks (server work only, like the two above). fixture_generation names
-- the synthetic generation a club belongs to ('dfx-090-club.1-gN'); fixture_retired_at is set once by the fixture's
-- retire step. A retired fixture club is hidden, has no staff, and is excluded from every ordinary read: the clubs read
-- policy below, the admin lists, discovery (unpublished), platform money and commercial reports (fixture clubs at all).
alter table clubs add column if not exists fixture_generation text check (fixture_generation ~ '^dfx-[0-9]{3}-[a-z]+\.[0-9]+-g[0-9]+$'),
                  add column if not exists fixture_retired_at timestamptz;
alter table clubs drop constraint if exists clubs_fixture_retired_needs_generation;
alter table clubs add constraint clubs_fixture_retired_needs_generation check (fixture_retired_at is null or (fixture_generation is not null and not active));
drop policy if exists "clubs: read" on clubs;
create policy "clubs: read" on clubs for select using (club_readable_by_me(id, is_demo) and fixture_retired_at is null);

-- ...and the two gates every other read goes through leave a retired fixture club out, for every caller (an admin by
-- status included): the platform read gate (club_rank_at_least, 0140) and the courts/prices read policy (0085)
create or replace function club_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select not club_powers_barred(auth.uid()) and (club_rank(p_club) >= p_min or is_admin())   -- F-R1 / R-2 (0140)
     and not exists (select 1 from clubs where id = p_club and fixture_retired_at is not null) $$;
create or replace function club_id_readable_by_me(p_club uuid) returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select club_readable_by_me(c.id, c.is_demo) and c.fixture_retired_at is null from clubs c where c.id = p_club), true);
$$;

-- WS1: a club inserted by a signed-in caller (the admin page) never carries MatchSlot's record or a migration-only mark,
-- whatever the client sent. This runs FIRST among the row triggers (clubs_00… sorts before clubs_admin_guard,
-- clubs_fee_online_needs_enforcement, clubs_publish_guard), so every later trigger and check sees the reset values.
create or replace function clubs_new_club_record() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return new; end if;
  new.active := false;
  new.approved_at := null; new.approved_by := null; new.approval_reason := null; new.first_published_at := null;
  new.unpublished_at := null; new.unpublished_reason := null;
  new.in_service_before_090 := false; new.is_demo := false;
  new.fixture_generation := null; new.fixture_retired_at := null;
  return new;
end $$;
revoke all on function clubs_new_club_record() from public, anon, authenticated;
drop trigger if exists clubs_00_new_club_record on clubs;
create trigger clubs_00_new_club_record before insert on clubs for each row execute function clubs_new_club_record();

-- Server work (no signed-in caller: seeds, the SQL editor, fixtures) stays trusted, as 0081 does for publishing: a club
-- inserted that way is approved by that act, and says so. A club created by a signed-in caller (the admin page) starts
-- unapproved: clubs_publish_guard below clears these on INSERT.
alter table clubs alter column approved_at set default now();
alter table clubs alter column approval_reason set default 'created by server work (no signed-in caller)';

-- WS6 backfill: every club that exists when this draft is applied is "in service" (approved), never re-reviewed silently
update clubs set approved_at = created_at, approval_reason = 'in service before 0.9.0 onboarding (0153)'
 where approved_at is null;
update clubs set first_published_at = created_at where active and first_published_at is null;

-- OD-2 (decided 11 Dec): a NEW club is never published without an owner; the clubs in service before 0.9.0 keep
-- operating during the transition (their missing owner is listed for MatchSlot, never chosen automatically). The
-- exception is recorded once, here, for exactly the clubs this backfill approved; a club created later never has it.
alter table clubs add column if not exists in_service_before_090 boolean not null default false;
update clubs set in_service_before_090 = true where approval_reason = 'in service before 0.9.0 onboarding (0153)';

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
  section := 'staff'; item := 'owner'; required := not c.is_demo and not c.in_service_before_090;   -- OD-2 transition exception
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

-- The required items still missing, as approval, publication and the direct-update guard all see them (review of #435,
-- 11 Dec: one answer for all three). The caller holds the club row (FOR UPDATE, or the row it is updating); the rows the
-- answer rests on are held FOR SHARE until the caller's transaction ends, so a concurrent change to courts, prices or
-- staff either finishes first and is counted, or waits until the decision is committed. Lock order: club, then these.
create or replace function club_publish_blockers(p_club uuid) returns text
language plpgsql volatile security definer set search_path = public as $$
declare missing text;
begin
  perform 1 from courts where club_id = p_club for share;
  perform 1 from price_rules where club_id = p_club for share;
  perform 1 from club_staff where club_id = p_club for share;
  select string_agg(item, ', ' order by item) into missing from club_onboarding_rows(p_club) where required and not ok;
  return missing;
end $$;
revoke all on function club_publish_blockers(uuid) from public, anon, authenticated;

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
  -- WS1 (review round 2, setup_stress): FOR NO KEY UPDATE, not FOR UPDATE. FOR UPDATE also blocks the key-share lock
  -- every foreign-key insert takes on the club row (an access-log row, a staff row): a member's role change that holds
  -- its staff row and then logs would wait for this transaction while this one waits for that staff row (a deadlock,
  -- found by the stress test). NO KEY UPDATE still excludes the set-up check (FOR SHARE) and every other club update.
  select * into c from clubs where id = p_club for no key update;
  if not found then raise exception 'not_found'; end if;
  if c.approved_at is not null then
    return jsonb_build_object('approved_at', c.approved_at, 'replayed', true);
  end if;
  missing := club_publish_blockers(p_club);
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
  -- WS1 (review round 2, setup_stress): FOR NO KEY UPDATE, not FOR UPDATE. FOR UPDATE also blocks the key-share lock
  -- every foreign-key insert takes on the club row (an access-log row, a staff row): a member's role change that holds
  -- its staff row and then logs would wait for this transaction while this one waits for that staff row (a deadlock,
  -- found by the stress test). NO KEY UPDATE still excludes the set-up check (FOR SHARE) and every other club update.
  select * into c from clubs where id = p_club for no key update;
  if not found then raise exception 'not_found'; end if;
  if p_published is null then raise exception 'bad_value'; end if;
  if p_published = c.active then return club_onboarding_state(p_club); end if;              -- already so: nothing changes
  perform set_config('club090.onboarding_write', 'on', true);
  if p_published then
    if c.approved_at is null and not c.is_demo then raise exception 'club_not_approved'; end if;
    missing := club_publish_blockers(p_club);   -- the same answer the guard below gives (it runs again on the update)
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
  if tg_op = 'INSERT' then                  -- clubs_00_new_club_record already reset these; kept as a second line
    new.active := false;                    -- a new club cannot be ready: it has no courts, prices or staff yet
    new.approved_at := null; new.approved_by := null; new.approval_reason := null; new.first_published_at := null;
    new.unpublished_at := null; new.unpublished_reason := null; new.in_service_before_090 := false; new.is_demo := false;
    return new;
  end if;
  if new.active and not old.active then
    if new.approved_at is null and not new.is_demo then raise exception 'club_not_approved'; end if;
    -- review of #435: the same required items as approval and admin_set_club_published (owner included for a new real
    -- club; the clubs in service before 0.9.0 keep their transition exception), not 0081's rows alone
    missing := club_publish_blockers(new.id);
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
              else 'refunds handed back, waivers and adjustments; money history older than 93 days; staff roles; the access log' end
    from clubs c
   where c.fixture_retired_at is null                -- WS6: a retired device-test fixture is in no admin list
   order by (c.is_demo), c.name;
end $$;
revoke all on function admin_clubs_onboarding() from public, anon, authenticated;
grant execute on function admin_clubs_onboarding() to authenticated;


-- ---------------------------------------------------------------- onboarding assistance (Paul, 11 Dec; review of #435)
-- A platform administrator may configure a NEW club before MatchSlot approves it: identity, contact, location, hours,
-- courts, prices and photos. This is onboarding assistance, not general club authority, so it is an explicit list of
-- set-up operations below, each named; it is not in club_can, club_rank_may_change or any helper the desk uses
-- (bookings, cancellations, moves, no-shows, blocks, staff and money keep their member-only gates). No staff row is ever
-- written this way: the first owner comes only from admin_set_club_owner (0150), and the owner invites the rest.
-- Concurrency: the check reads the club row FOR SHARE, so it waits for a running approval and then sees it; a set-up
-- write that holds the share lock makes the approval wait, and approval then counts it (club_publish_blockers).
create or replace function club_setup_admin_as(p_actor uuid, p_club uuid, p_what text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if p_what is null or p_what not in ('identity', 'contact', 'location', 'hours', 'courts', 'prices', 'photos') then
    raise exception 'bad_setup_item';
  end if;
  if p_actor is null or p_club is null then return false; end if;
  if club_powers_barred(p_actor) then return false; end if;   -- F-R1 / R-2 (0140)
  if not exists (select 1 from profiles where id = p_actor and 'admin' = any(roles)) then return false; end if;
  perform 1 from clubs where id = p_club and approved_at is null for share;
  return found;
end $$;
create or replace function club_setup_admin(p_club uuid, p_what text) returns boolean
language sql volatile security definer set search_path = public as $$ select club_setup_admin_as(auth.uid(), p_club, p_what) $$;
create or replace function club_setup_log(p_actor uuid, p_club uuid, p_what text) returns void
language sql volatile security definer set search_path = public as $$
  insert into club_access_log (actor, actor_rank, club_id, action, reason) values (p_actor, 'admin', p_club, 'admin_access', 'onboarding: ' || p_what) $$;
-- a set-up operation: a manager or owner of the club (club_can, unchanged), or onboarding assistance (logged)
create or replace function club_setup_can(p_club uuid, p_what text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
begin
  if club_can(p_club, 2) then return true; end if;
  if club_setup_admin(p_club, p_what) then perform club_setup_log(auth.uid(), p_club, p_what); return true; end if;
  return false;
end $$;
create or replace function require_club_setup(p_club uuid, p_what text) returns void
language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_setup_can(p_club, p_what) then raise exception 'forbidden'; end if;
end $$;
revoke all on function club_setup_admin_as(uuid, uuid, text), club_setup_log(uuid, uuid, text) from public, anon, authenticated;
revoke all on function club_setup_admin(uuid, text), club_setup_can(uuid, text), require_club_setup(uuid, text) from public, anon;
grant execute on function club_setup_admin(uuid, text) to authenticated;   -- used inside the courts and price_rules policies

-- the set-up functions, named one by one (each body's member gate is replaced exactly once, checked)
do $$
declare r record; def text; n int;
begin
  for r in select * from (values
      ('set_club_contact',     'club_can(p_club, 2)',            'club_setup_can(p_club, ''contact'')'),
      ('update_club_settings', 'club_can(p_club, 2)',            'club_setup_can(p_club, ''hours'')'),     -- hours, booking rules, map link
      ('set_club_base_prices', 'club_can(p_club, 2)',            'club_setup_can(p_club, ''prices'')'),
      ('set_club_venue',       'assert_club_editor(p_club)',     'require_club_setup(p_club, ''identity'')'),   -- description, arrival, address, facilities
      ('club_set_hours',       'require_club_rank(p_club, 2)',   'require_club_setup(p_club, ''hours'')'),
      -- WS6: MatchSlot's owner preflight (0150) and platform money lists (0105) leave out device-test fixture clubs
      ('club_ownership_preflight', '    from clubs c' || chr(10) || '   order by', '    from clubs c where c.fixture_generation is null' || chr(10) || '   order by'),
      ('club_balances',        '  where club_rank_at_least(c.id, 3)', '  where c.fixture_generation is null and club_rank_at_least(c.id, 3)'),
      ('payments_summary',     '  where club_rank_at_least(c.id, 3)', '  where c.fixture_generation is null and club_rank_at_least(c.id, 3)')) v(fn, old, new) loop
    select pg_get_functiondef(p.oid) into def from pg_proc p where p.proname = r.fn and p.pronamespace = 'public'::regnamespace;
    if def is null then raise exception 'set-up function % not found', r.fn; end if;
    n := (length(def) - length(replace(def, r.old, ''))) / length(r.old);
    if n <> 1 then raise exception 'set-up function %: % occurrences of %', r.fn, n, r.old; end if;
    execute replace(def, r.old, r.new);
  end loop;
end $$;
-- photos: the media route's caller check and the server's write check (0056/0057, as rewritten by 0140)
create or replace function assert_club_editor(p_club uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin perform require_club_setup(p_club, 'photos'); end $$;
create or replace function assert_club_editor_as(p_actor uuid, p_club uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_actor is null then raise exception 'not_authenticated'; end if;
  if club_powers_barred(p_actor) then raise exception 'forbidden'; end if;   -- F-R1 / R-2 (0140)
  if exists (select 1 from club_staff where club_id = p_club and profile_id = p_actor and rank_of(role) >= 2 for share) then return; end if;
  if exists (select 1 from profiles where id = p_actor and 'admin' = any(roles)) and admin_club_changes_allowed() then
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (p_actor, 'admin', p_club, 'admin_access', 'media');
    return;
  end if;
  if club_setup_admin_as(p_actor, p_club, 'photos') then perform club_setup_log(p_actor, p_club, 'photos'); return; end if;
  raise exception 'forbidden';
end $$;
-- courts and prices written directly (the admin page): the member policies, plus set-up for courts and prices only
drop policy if exists "courts: staff insert" on courts;
drop policy if exists "courts: staff update" on courts;
drop policy if exists "courts: staff delete" on courts;
create policy "courts: staff insert" on courts for insert to public with check (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'courts'));
create policy "courts: staff update" on courts for update to public using (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'courts'))
  with check (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'courts'));
create policy "courts: staff delete" on courts for delete to public using (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'courts'));
drop policy if exists "price_rules: staff insert" on price_rules;
drop policy if exists "price_rules: staff update" on price_rules;
drop policy if exists "price_rules: staff delete" on price_rules;
create policy "price_rules: staff insert" on price_rules for insert to public with check (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'prices'));
create policy "price_rules: staff update" on price_rules for update to public using (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'prices'))
  with check (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'prices'));
create policy "price_rules: staff delete" on price_rules for delete to public using (club_rank_may_change(club_id, 2) or club_setup_admin(club_id, 'prices'));
-- ...and each such write by an admin who is not the club's manager or owner is logged as onboarding assistance
create or replace function club_setup_table_log() returns trigger language plpgsql security definer set search_path = public as $$
declare c uuid := case when tg_op = 'DELETE' then old.club_id else new.club_id end;
begin
  if auth.uid() is not null and is_admin() and club_rank(c) < 2 then
    perform club_setup_log(auth.uid(), c, case tg_table_name when 'courts' then 'courts' else 'prices' end);
  end if;
  return null;
end $$;
revoke all on function club_setup_table_log() from public, anon, authenticated;
drop trigger if exists club_setup_table_log on courts;
create trigger club_setup_table_log after insert or update or delete on courts for each row execute function club_setup_table_log();
drop trigger if exists club_setup_table_log on price_rules;
create trigger club_setup_table_log after insert or update or delete on price_rules for each row execute function club_setup_table_log();
-- the clubs row written directly: 0140's guard keeps an admin to MatchSlot's duty columns, except during set-up, when
-- the club's own details (every column that is not a duty or MatchSlot's record) may be filled in, logged
create or replace function clubs_admin_guard() returns trigger language plpgsql security definer set search_path = public as $$
declare duty text[] := array['active', 'service_fee_usd', 'payment_mode', 'is_demo', 'approved_at', 'approved_by', 'approval_reason',
                             'first_published_at', 'unpublished_at', 'unpublished_reason', 'in_service_before_090'];
begin
  if auth.uid() is null or not is_admin() or admin_may_change_club() or club_rank(new.id) >= 2 then return new; end if;
  if (to_jsonb(new) - duty) is distinct from (to_jsonb(old) - duty) then
    if club_setup_admin(new.id, 'identity') then perform club_setup_log(auth.uid(), new.id, 'club details'); return new; end if;
    raise exception 'forbidden';
  end if;
  return new;
end $$;
revoke all on function clubs_admin_guard() from public, anon, authenticated;

-- ------------------------------------------------------------------ coach listing: visibility and moderation
-- Review of #458 (13 Dec, COACH-AUDIT-090.md C-1, C-2, C-3; approved by Paul for 0.9.0). In this draft because it is
-- the draft that decides which clubs a viewer can see (club_id_readable_by_me, the retired-fixture rule) and uses the
-- account bar of 0140; a new file would renumber 0149 (the strict grants file must stay last). No coach booking and no
-- coaching payment is introduced.
--   C-3: an administrative block, separate from the coach's own pause (coaches.active). Only an admin sets or lifts it
--        (admin_block_coach / admin_unblock_coach, logged); the coach can pause and reactivate, never lift a block. A
--        direct table write of the block columns by anyone but an admin is refused (trigger).
--   C-1: a coach is listed only while active, not blocked, and the account is neither suspended nor under closure
--        (club_powers_barred, 0140). Lifting a suspension or a block lists the coach again.
--   C-2: listed means approved at a club THIS viewer can read (club_id_readable_by_me: published, demo switch, a member,
--        an admin, or a club the viewer has history with; never a retired device-test fixture). Every read path asks
--        the same question: the directory, a club's coaches, the coach page, availability, the coaches table and the
--        coach-club rows read directly.
alter table coaches add column if not exists blocked_at timestamptz,
                    add column if not exists blocked_by uuid references profiles(id) on delete set null,
                    add column if not exists block_reason text;
alter table coaches drop constraint if exists coaches_block_reason_len;
alter table coaches add constraint coaches_block_reason_len check (char_length(coalesce(block_reason, '')) <= 500);
alter table moderation_log drop constraint if exists moderation_log_action_check;
alter table moderation_log add constraint moderation_log_action_check check (action = any (array['resolve', 'reopen', 'suspend',
  'unsuspend', 'hide_message', 'legal_hold_on', 'legal_hold_off', 'clear_text', 'hide_photo', 'view_photo_evidence',
  'photo_moderator_on', 'photo_moderator_off', 'coach_block', 'coach_unblock']));

create or replace function coaches_block_guard() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or is_admin() then return new; end if;            -- server work, or an admin
  if tg_op = 'INSERT' and (new.blocked_at is not null or new.blocked_by is not null or new.block_reason is not null) then
    raise exception 'forbidden';
  end if;
  if tg_op = 'UPDATE' and (new.blocked_at, new.blocked_by, new.block_reason) is distinct from (old.blocked_at, old.blocked_by, old.block_reason) then
    raise exception 'forbidden';
  end if;
  return new;
end $$;
drop trigger if exists coaches_block_guard on coaches;
revoke all on function coaches_block_guard() from public, anon, authenticated;
create trigger coaches_block_guard before insert or update on coaches for each row execute function coaches_block_guard();

-- whether a coach's own profile may be listed at all (no club yet): active, not blocked, account not barred
create or replace function coach_profile_listable(p_coach uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coaches c where c.id = p_coach and c.active and c.blocked_at is null and not club_powers_barred(c.profile_id))
$$;
revoke all on function coach_profile_listable(uuid) from public, anon, authenticated;

-- listed at THIS club, for THIS viewer (0.8.0's rule plus C-1 and C-2); availability policies and coach_availability use it
create or replace function coach_listed_at(p_coach uuid, p_club uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from coach_clubs cc join clubs k on k.id = cc.club_id
     where cc.coach_id = p_coach and cc.club_id = p_club and cc.status = 'approved' and club_id_readable_by_me(k.id))
    and coach_profile_listable(p_coach);
$$;
-- listed at any club this viewer can read
create or replace function coach_visible_to_me(p_coach uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coach_profile_listable(p_coach) and exists (
    select 1 from coach_clubs cc join clubs k on k.id = cc.club_id
     where cc.coach_id = p_coach and cc.status = 'approved' and club_id_readable_by_me(k.id));
$$;
revoke all on function coach_visible_to_me(uuid) from public, anon;
grant execute on function coach_visible_to_me(uuid) to authenticated;   -- used by the row policy below

drop policy if exists "coaches: read listed or own" on coaches;
create policy "coaches: read listed or own" on coaches for select using (profile_id = auth.uid() or is_admin() or coach_visible_to_me(id));
drop policy if exists "coach_clubs: read" on coach_clubs;
create policy "coach_clubs: read" on coach_clubs for select using (
  coach_id = my_coach_id() or club_rank_at_least(club_id, 2) or (status = 'approved' and coach_listed_at(coach_id, club_id)));

create or replace function coaches_at_club(p_club uuid)
returns table (coach_id uuid, name text, sports sport[], levels player_level[], price_usd numeric, bio text, whatsapp text)
language sql stable security definer set search_path = public as $$
  select c.id, p.name, c.sports, c.levels, c.price_usd, c.bio, c.whatsapp
  from coaches c join profiles p on p.id = c.profile_id
  where auth.uid() is not null and coach_listed_at(c.id, p_club)
  order by p.name;
$$;
revoke execute on function coaches_at_club(uuid) from public, anon;
grant execute on function coaches_at_club(uuid) to authenticated;

create or replace function coach_card(p_coach uuid)
returns table (coach_id uuid, name text, sports sport[], levels player_level[], price_usd numeric, bio text, whatsapp text, clubs jsonb)
language sql stable security definer set search_path = public as $$
  select c.id, p.name, c.sports, c.levels, c.price_usd, c.bio, c.whatsapp,
         coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'slug', k.slug, 'timezone', k.timezone) order by k.name)
                   from coach_clubs cc join clubs k on k.id = cc.club_id
                  where cc.coach_id = c.id and cc.status = 'approved' and club_id_readable_by_me(k.id)
                    and (coach_profile_listable(c.id) or c.profile_id = auth.uid() or is_admin())), '[]'::jsonb)
  from coaches c join profiles p on p.id = c.profile_id
  where c.id = p_coach and auth.uid() is not null
    and (coach_visible_to_me(c.id) or c.profile_id = auth.uid() or is_admin());
$$;
revoke execute on function coach_card(uuid) from public, anon;
grant execute on function coach_card(uuid) to authenticated;

create or replace function coaches_directory(p_governorate text default null, p_district text default null)
returns table (coach_id uuid, name text, sports sport[], levels player_level[], price_usd numeric, whatsapp text,
               club_id uuid, club_name text, club_slug text, town text)
language sql stable security definer set search_path = public as $$
  select c.id, p.name, c.sports, c.levels, c.price_usd, c.whatsapp, cl.id, cl.name, cl.slug, tw.name_en
  from coaches c
  join profiles p on p.id = c.profile_id
  join coach_clubs cc on cc.coach_id = c.id and cc.status = 'approved'
  join clubs cl on cl.id = cc.club_id and cl.active and club_visible_to_me(cl.id, cl.is_demo) and cl.fixture_retired_at is null
  left join towns tw on tw.id = cl.town_id
  left join districts d on d.code = tw.district_code
  where auth.uid() is not null and coach_profile_listable(c.id)
    and (p_governorate is null or d.governorate_code = p_governorate)
    and (p_district is null or d.code = p_district)
  order by p.name, cl.name;
$$;
revoke execute on function coaches_directory(text, text) from public, anon;
grant execute on function coaches_directory(text, text) to authenticated;

-- C-3: the admin block, by the coach's account (a coach report names it: reports.profile_id)
create or replace function admin_block_coach(p_profile uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  update coaches set blocked_at = now(), blocked_by = auth.uid(), block_reason = left(btrim(p_reason), 500)
   where profile_id = p_profile and blocked_at is null;
  if not found then
    if exists (select 1 from coaches where profile_id = p_profile) then raise exception 'already_blocked'; end if;
    raise exception 'not_found';
  end if;
  perform log_moderation('coach_block', null, p_profile, null, left(btrim(p_reason), 500));
end $$;
create or replace function admin_unblock_coach(p_profile uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  update coaches set blocked_at = null, blocked_by = null, block_reason = null where profile_id = p_profile and blocked_at is not null;
  if not found then raise exception 'not_blocked'; end if;
  perform log_moderation('coach_unblock', null, p_profile, null, left(btrim(p_reason), 500));
end $$;
revoke all on function admin_block_coach(uuid, text), admin_unblock_coach(uuid, text) from public, anon;
grant execute on function admin_block_coach(uuid, text), admin_unblock_coach(uuid, text) to authenticated;

-- ------------------------------------------------------------------ retired test clubs out of every club list
-- Paul, 13 Dec (0.9.0): a retired device-test fixture club leaves normal club lists, discovery and selection. Already
-- out (above): the clubs read policy, club_rank_at_least, club_id_readable_by_me, coach listings. Two gaps remained,
-- closed here centrally rather than with a filter in each list:
--   * club_visible_to_me: its member/admin branch (club_rank_at_least OR is_admin()) let an admin see a retired club in
--     discovery, favourites, open games and the club map; now false for a retired club whoever asks. Every list and
--     selection goes through it (club_discovery, my_favourite_clubs, set_club_favourite, open_matches, match_board,
--     club_id_visible_to_me), so one definition covers them.
--   * my_clubs: the staff club picker named a retired club to anyone still on its staff (every read there is refused);
--     now left out. Redefined here, not in 0142, because the column it reads is added by this draft (0142 runs first).
-- Unchanged on purpose: a player's own history (my_agenda, my bookings and games, conversations), money and admin
-- records, which never used these gates; nothing is deleted.
create or replace function club_visible_to_me(p_club uuid, p_is_demo boolean)
returns boolean language sql stable security definer set search_path = public as $$
  select not exists (select 1 from clubs r where r.id = p_club and r.fixture_retired_at is not null)
     and ((coalesce((select c.active from clubs c where c.id = p_club), false)            -- 0085: published only
           and (not coalesce(p_is_demo, false) or not demo_clubs_hidden()))
          or (auth.uid() is not null and (club_rank_at_least(p_club, 1) or is_admin())));
$$;
create or replace function my_clubs()
returns table (club_id uuid, slug text, name text, role text, rank int, timezone text, payment_mode text, published boolean, is_demo boolean)
language sql stable security definer set search_path = public as $$
  select c.id, c.slug, c.name, s.role, rank_of(s.role), c.timezone, c.payment_mode::text, c.active, c.is_demo
    from club_staff s join clubs c on c.id = s.club_id
   where s.profile_id = auth.uid()
     and not club_powers_barred(auth.uid())   -- review of #458 (0142)
     and c.fixture_retired_at is null         -- Paul, 13 Dec: no retired test club in the staff picker
   order by c.name
$$;
revoke all on function my_clubs() from public, anon;
grant execute on function my_clubs() to authenticated;
