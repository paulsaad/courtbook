-- 0117 (#222, automatic photo screening). Re-runnable. Lands with uploads PAUSED (photo_uploads_paused = 'on'; the
-- preflight requires it) and stays paused until Paul switches uploads on after calibration and acceptance.
-- Checks: supabase/live/photos_0117_preflight.sql / _postcheck.sql. Recovery: forward only (keep uploads paused:
-- supabase/recovery/0111_pause_photo_uploads.sql); there is no undo, because it would restore pre-approval.
-- Design: docs/profile-photo/AUTOMATIC-SCREENING-PROPOSAL.md. Tests: supabase/tests/photo/screening_publish.sh.
--
-- What changes (and only this):
--   1. rules acceptance, recorded once (profiles.photo_rules_accepted_at; accept_photo_rules(); photo_rules_accepted());
--   2. a per-player REMOVAL EPOCH, bumped under the per-player photo lock by every removal (the player's own, an admin
--      hide, the account's closing and data steps);
--   3. claim_photo_screening(actor): the refusals, the rules, the per-account limit (claim_photo_upload, unchanged) and a
--      TICKET (the current epoch). Nothing is screened without one;
--   4. the global daily screening cap (take_photo_screening_unit), taken right before the call to the provider;
--   5. publish_player_photo(actor, epoch, image, w, h): the ONLY writer of player_photos besides removals. Server only,
--      under the per-player lock; repeats every refusal; refuses 'superseded' if any removal happened since the claim,
--      so a late upload never restores a removed or hidden photo; concurrent replacements: the last commit wins with a
--      strictly higher version;
--   6. the pre-approval writers are retired: set_player_photo, approve_player_photo and decline_player_photo raise
--      'retired' and no role may call them;
--   7. a report naming a player who has a photo notifies every admin in Activity (fixed text, no image, no names);
--      nothing is hidden automatically.
-- Unchanged: visibility (can_see_player_photo, player_photo), blocking, report evidence copies, admin hide's evidence and
-- log, the upload pause switch (photo_uploads_paused), the per-account limit, closure clean-up.

-- ---------------------------------------------------------------- 1. rules acceptance
alter table profiles add column if not exists photo_rules_accepted_at timestamptz;

create or replace function accept_photo_rules() returns timestamptz
language plpgsql security definer set search_path = public as $$
declare t timestamptz;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  update profiles set photo_rules_accepted_at = coalesce(photo_rules_accepted_at, now()) where id = auth.uid()
  returning photo_rules_accepted_at into t;
  if t is null then raise exception 'not_found'; end if;
  return t;
end $$;
revoke all on function accept_photo_rules() from public, anon;
grant execute on function accept_photo_rules() to authenticated;

create or replace function photo_rules_accepted() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select photo_rules_accepted_at is not null from profiles where id = auth.uid()), false);
$$;
revoke all on function photo_rules_accepted() from public, anon;
grant execute on function photo_rules_accepted() to authenticated;

-- ---------------------------------------------------------------- 2. removal epoch
create table if not exists player_photo_epochs (
  profile_id uuid primary key references profiles(id) on delete cascade,
  epoch      bigint not null default 0
);
alter table player_photo_epochs enable row level security;   -- no policy: functions only
revoke all on player_photo_epochs from public, anon, authenticated;

-- The per-player photo lock: every publication and every removal of one player's photo runs under it, one at a time.
create or replace function photo_lock(p uuid) returns void
language sql security definer set search_path = public as $$
  select pg_advisory_xact_lock(hashtext('player_photo:' || p::text));
$$;
revoke all on function photo_lock(uuid) from public, anon, authenticated, service_role;

create or replace function photo_epoch_bump(p uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform photo_lock(p);
  insert into player_photo_epochs as e (profile_id, epoch) values (p, 1)
  on conflict (profile_id) do update set epoch = e.epoch + 1;
end $$;
revoke all on function photo_epoch_bump(uuid) from public, anon, authenticated, service_role;

-- The player's own removal: epoch first (under the lock), then the photo. Even with nothing to remove, the epoch moves,
-- so an upload being screened at that moment is refused at publication.
create or replace function remove_player_photo() returns boolean
language plpgsql security definer set search_path = public as $$
declare a int; p int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform photo_epoch_bump(auth.uid());
  delete from player_photo_pending where profile_id = auth.uid();  get diagnostics p = row_count;
  delete from player_photos where profile_id = auth.uid();         get diagnostics a = row_count;
  delete from player_photo_declined where profile_id = auth.uid();
  return a + p > 0;
end $$;

-- An admin's hide: 0111's body with the epoch bump before the delete (lock order: report row, then the photo lock;
-- publication takes only the photo lock, so they cannot deadlock).
create or replace function moderator_hide_player_photo(p_report uuid, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare r reports%rowtype; ph player_photos%rowtype;
begin
  if not is_photo_moderator() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select * into r from reports where id = p_report for update;
  if not found or r.target_kind not in ('player', 'message', 'game') or r.profile_id is null then raise exception 'not_found'; end if;
  if r.profile_id = auth.uid() then raise exception 'forbidden'; end if;
  if r.status <> 'open' and not r.legal_hold and r.closed_at < now() - interval '180 days'
     and (r.legal_hold_released_at is null or r.legal_hold_released_at < now() - interval '30 days') then
    raise exception 'report_expired';
  end if;
  perform photo_epoch_bump(r.profile_id);
  delete from player_photos where profile_id = r.profile_id returning * into ph;
  if not found then return false; end if;
  insert into photo_evidence (report_id, profile_id, image, width, height, version, reason)
  values (r.id, ph.profile_id, ph.image, ph.width, ph.height, ph.version, 'hidden')
  on conflict (report_id, version) do nothing;
  perform log_moderation('hide_photo', r.id, r.profile_id, null, btrim(p_reason));
  return true;
end $$;

-- Closing: any request to close bumps the epoch at once (a publication in flight is refused); the data step removes
-- the photo as before.
create or replace function player_photo_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' or old.status is distinct from new.status then perform photo_epoch_bump(new.subject_id); end if;
  if new.status in ('data_removed', 'done') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    delete from player_photo_pending where profile_id = new.subject_id;
    delete from player_photos where profile_id = new.subject_id;
    delete from player_photo_uploads where profile_id = new.subject_id;
    delete from player_photo_declined where profile_id = new.subject_id;
  end if;
  return null;
end $$;

-- ---------------------------------------------------------------- 3. the claim and its ticket
-- Before the image is even decoded. Order: account refusals, the pause, the rules, then the per-account limit
-- (claim_photo_upload counts the attempt). Returns the ticket: the player's current epoch.
create or replace function claim_photo_screening(p_actor uuid) returns bigint
language plpgsql security definer set search_path = public as $$
declare e bigint;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;   -- only the server (service role, no user)
  if p_actor is null or not exists (select 1 from profiles where id = p_actor) then raise exception 'not_found'; end if;
  if deletion_requested(p_actor) then raise exception 'account_closed'; end if;
  if exists (select 1 from account_suspensions where profile_id = p_actor) then raise exception 'suspended'; end if;
  if exists (select 1 from app_settings where key = 'photo_uploads_paused' and value = 'on') then raise exception 'uploads_paused'; end if;
  if (select photo_rules_accepted_at from profiles where id = p_actor) is null then raise exception 'rules_not_accepted'; end if;
  perform claim_photo_upload(p_actor);                                    -- the per-account limit (unchanged)
  select coalesce((select epoch from player_photo_epochs where profile_id = p_actor), 0) into e;
  return e;
end $$;
revoke all on function claim_photo_screening(uuid) from public, anon, authenticated;
grant execute on function claim_photo_screening(uuid) to service_role;

-- ---------------------------------------------------------------- 4. the global daily cap (stops spending)
create table if not exists photo_screening_day (
  day  date primary key,
  used int  not null default 0 check (used >= 0)
);
alter table photo_screening_day enable row level security;
revoke all on photo_screening_day from public, anon, authenticated;

create or replace function take_photo_screening_unit(p_cap int default 500) returns boolean
language plpgsql security definer set search_path = public as $$
declare
  today date := (now() at time zone 'utc')::date;
  taken boolean;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  if p_cap is null or p_cap < 1 or p_cap > 5000 then raise exception 'screening_cap_invalid'; end if;
  insert into photo_screening_day as d (day, used) values (today, 1)
  on conflict (day) do update set used = d.used + 1 where d.used < p_cap
  returning true into taken;
  if random() < 0.01 then delete from photo_screening_day where day < today - 90; end if;
  return coalesce(taken, false);
end $$;
revoke all on function take_photo_screening_unit(int) from public, anon, authenticated;
grant execute on function take_photo_screening_unit(int) to service_role;

create or replace function photo_screening_today() returns int
language sql stable security definer set search_path = public as $$
  select coalesce((select used from photo_screening_day where day = (now() at time zone 'utc')::date), 0);
$$;
revoke all on function photo_screening_today() from public, anon, authenticated;
grant execute on function photo_screening_today() to service_role;

-- ---------------------------------------------------------------- 5. the one publication path
create or replace function publish_player_photo(p_actor uuid, p_ticket bigint, p_image bytea, p_width int, p_height int) returns int
language plpgsql security definer set search_path = public as $$
declare v int; e bigint;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;   -- only the server, after screening passed
  if p_actor is null or p_ticket is null then raise exception 'not_found'; end if;
  perform photo_lock(p_actor);
  perform 1 from profiles where id = p_actor for key share;
  if not found then raise exception 'not_found'; end if;
  if deletion_requested(p_actor) then raise exception 'account_closed'; end if;
  if exists (select 1 from account_suspensions where profile_id = p_actor) then raise exception 'suspended'; end if;
  if exists (select 1 from app_settings where key = 'photo_uploads_paused' and value = 'on') then raise exception 'uploads_paused'; end if;
  if (select photo_rules_accepted_at from profiles where id = p_actor) is null then raise exception 'rules_not_accepted'; end if;
  select coalesce((select epoch from player_photo_epochs where profile_id = p_actor), 0) into e;
  if e <> p_ticket then raise exception 'superseded'; end if;             -- removed or hidden since the claim
  insert into player_photos as ph (profile_id, image, width, height, version, updated_at)
  values (p_actor, p_image, p_width, p_height, nextval('player_photo_version_seq'), now())
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height, version = excluded.version, updated_at = now()
  returning ph.version into v;
  delete from player_photo_pending where profile_id = p_actor;            -- none are created any more; old ones go
  delete from player_photo_declined where profile_id = p_actor;
  return v;
end $$;
revoke all on function publish_player_photo(uuid, bigint, bytea, int, int) from public, anon, authenticated;
grant execute on function publish_player_photo(uuid, bigint, bytea, int, int) to service_role;

-- ---------------------------------------------------------------- 6. pre-approval retired
-- set_player_photo answers 'uploads_paused' (not 'retired'): a website still on the old route (between this migration
-- and the website release) then shows its existing "New photos are paused" message instead of an error.
create or replace function set_player_photo(p_actor uuid, p_image bytea, p_width int, p_height int) returns int
language plpgsql security definer set search_path = public as $$ begin raise exception 'uploads_paused'; end $$;
create or replace function approve_player_photo(p_profile uuid, p_version int) returns boolean
language plpgsql security definer set search_path = public as $$ begin raise exception 'retired'; end $$;
create or replace function decline_player_photo(p_profile uuid, p_version int, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$ begin raise exception 'retired'; end $$;
revoke all on function set_player_photo(uuid, bytea, int, int) from public, anon, authenticated, service_role;
revoke all on function approve_player_photo(uuid, int) from public, anon, authenticated, service_role;
revoke all on function decline_player_photo(uuid, int, text) from public, anon, authenticated, service_role;

-- ---------------------------------------------------------------- 7. reported photos: admins told, nothing hidden
create or replace function photo_report_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.profile_id is not null and new.target_kind = 'player' and exists (select 1 from player_photos where profile_id = new.profile_id) then
    insert into notifications (profile_id, kind, match_id, body, text_free)
    select a.id, 'photo_reported', null, 'A player''s profile photo was reported. Open Reports to review it.', true
      from profiles a where 'admin' = any (a.roles) and a.id <> new.profile_id
       and not exists (select 1 from notifications n where n.profile_id = a.id and n.kind = 'photo_reported' and n.read_at is null);
  end if;
  return null;
end $$;
revoke all on function photo_report_notice() from public, anon, authenticated;
drop trigger if exists reports_photo_notice on reports;
create trigger reports_photo_notice after insert on reports for each row execute function photo_report_notice();
