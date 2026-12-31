-- 0111 — Profile photos: manual approval before anyone else sees them (Paul, 3 Dec; design doc "photo pre-approval").
--
-- player_photos (0101) keeps meaning exactly what it meant: the APPROVED photo, the only one other players can ever see.
-- Every reader (can_see_player_photo, player_photo, match_photo_versions, reports' evidence copy, moderator hide) is
-- therefore unchanged. New uploads go to player_photo_pending, one row per player, seen only by its owner and by photo
-- moderators. A moderator approves or declines ONE EXACT VERSION:
--   approve: under the pending row's lock, only if its version is the one reviewed; the row moves to player_photos with
--            the same version (an immutable binding: what was reviewed is what is published); the previous approved
--            photo is replaced in the same statement. A stale version (the player has uploaded again, removed it, or the
--            account is closing) is refused: stale_version / account_closed. Nothing is published.
--   decline: same lock and version check; the pending row is deleted; the approved photo, if any, stays.
-- Removal clears both rows; account closure hides (unchanged) and the data step deletes both.
-- Every decision is logged in photo_decisions (no image, a fixed reason code). Append-only through ordinary access:
-- no role the application uses can read or change it, and a trigger refuses UPDATE, DELETE and TRUNCATE. A database
-- owner or superuser could still drop the trigger; it is not tamper-proof against them. Retention: see
-- docs/profile-photo/MODERATION.md (player and moderator ids are kept after an account is deleted, pending legal review).
-- The owner is told with a fixed sentence (photo_approved / photo_declined): no image, no reason, no moderator.
-- Versions come from the same sequence as before, so a version number is never reused across both tables.
-- Review of f73c463 (3 Dec): null versions refused outright; one account-state rule for every pending-photo reader;
-- upload and approval serialise with account closure on the profile row; the "declined" status is per version.
-- Idempotent: applying it twice changes nothing.
-- Recovery: forward only (docs/profile-photo/RECOVERY.md: pause uploads; approved photos and moderation records kept).
-- supabase/rollback/0111_down.sql is a LOCAL-DEVELOPMENT undo only: it would make new photos public at once and drop
-- pending photos and the decision log, so it refuses to run unless explicitly told it is local development.

create table if not exists player_photo_pending (
  profile_id  uuid primary key references profiles (id) on delete cascade,
  image       bytea not null check (octet_length(image) between 64 and 65536)
                             check (substring(image from 1 for 4) = '\x52494646'::bytea and substring(image from 9 for 4) = '\x57454250'::bytea),
  width       int not null check (width between 32 and 256),
  height      int not null check (height between 32 and 256),
  version     int not null default nextval('player_photo_version_seq') check (version > 0),
  uploaded_at timestamptz not null default now()
);
alter table player_photo_pending enable row level security;            -- no policy: reached only through the functions below
revoke all on player_photo_pending from public, anon, authenticated, service_role;

create table if not exists photo_decisions (
  id           bigint generated always as identity primary key,
  profile_id   uuid not null,                                            -- no foreign key: the log outlives a deleted account
  version      int not null,
  decision     text not null check (decision in ('approved', 'declined')),
  reason_code  text check (reason_code in ('not_a_portrait', 'inappropriate', 'poor_quality', 'other')),
  moderator_id uuid not null,
  decided_at   timestamptz not null default now(),
  check ((decision = 'declined') = (reason_code is not null))
);
alter table photo_decisions enable row level security;
-- Review of 8284ac8 (point 3): the reasons describe the PICTURE only. MatchSlot does not verify identity, so no reason
-- may claim a photo shows someone other than the player (impersonation is handled through reports).
alter table photo_decisions drop constraint if exists photo_decisions_reason_code_check;
alter table photo_decisions add constraint photo_decisions_reason_code_check
  check (reason_code in ('not_a_portrait', 'inappropriate', 'poor_quality', 'other'));
revoke all on photo_decisions from public, anon, authenticated, service_role;
create or replace function photo_decisions_append_only() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'photo_decisions is append-only'; end $$;
drop trigger if exists photo_decisions_append_only on photo_decisions;
create trigger photo_decisions_append_only before update or delete on photo_decisions
  for each row execute function photo_decisions_append_only();
drop trigger if exists photo_decisions_no_truncate on photo_decisions;
create trigger photo_decisions_no_truncate before truncate on photo_decisions
  for each statement execute function photo_decisions_append_only();

-- The owner's "not approved" notice, bound to the version that was declined. A new upload, an approval, a removal and
-- the data step clear it, so an old refusal is never shown against a newer picture or after the player removed theirs.
create table if not exists player_photo_declined (
  profile_id  uuid primary key references profiles (id) on delete cascade,
  version     int not null check (version > 0),
  declined_at timestamptz not null default now()
);
alter table player_photo_declined enable row level security;
revoke all on player_photo_declined from public, anon, authenticated, service_role;

-- One rule for every reader of a pending photo, owner and moderators alike: nothing while the account is suspended or
-- closing (or gone). The approved photo already follows the same rule (can_see_player_photo).
create or replace function photo_subject_active(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null and exists (select 1 from profiles where id = p)
     and not deletion_requested(p)
     and not exists (select 1 from account_suspensions where profile_id = p);
$$;
revoke all on function photo_subject_active(uuid) from public, anon, authenticated, service_role;

-- The server's upload now goes to pending (same refusals as 0101).
-- Closure: the FIRST statement takes a key-share lock on the profile row, which close_account_internal (0086) waits
-- for (it takes the row FOR UPDATE). So either the upload holds the lock first and commits before the closure exists
-- (the data step then deletes it), or the closure commits first and the account check below, a later statement with a
-- fresh snapshot, refuses the upload. An upload cannot pass its check before the closure and write after it.
-- Suspension needs no lock: it hides at read time, so an upload that overlaps it is the same as one just before it.
create or replace function set_player_photo(p_actor uuid, p_image bytea, p_width int, p_height int)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;   -- only the server (service role, no user)
  if p_actor is null then raise exception 'not_found'; end if;
  perform 1 from profiles where id = p_actor for key share;
  if not found then raise exception 'not_found'; end if;
  if deletion_requested(p_actor) then raise exception 'account_closed'; end if;
  if exists (select 1 from account_suspensions where profile_id = p_actor) then raise exception 'suspended'; end if;
  -- Forward recovery (review of 8284ac8, point 1): while moderation is unavailable new uploads are paused, never let
  -- through unreviewed. Approved photos, pending photos and decisions are untouched. docs/profile-photo/RECOVERY.md
  if exists (select 1 from app_settings where key = 'photo_uploads_paused' and value = 'on') then raise exception 'uploads_paused'; end if;
  insert into player_photo_pending as pp (profile_id, image, width, height)
  values (p_actor, p_image, p_width, p_height)
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height,
        version = nextval('player_photo_version_seq'), uploaded_at = now()
  returning pp.version into v;
  delete from player_photo_declined where profile_id = p_actor;          -- a new picture: the old refusal no longer applies
  return v;
end $$;

create or replace function remove_player_photo() returns boolean
language plpgsql security definer set search_path = public as $$
declare a int; p int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  -- pending FIRST: this waits for an approval in progress (it holds the pending row's lock). The next statement takes a
  -- fresh snapshot, so it also deletes the photo that approval has just published. In the other order a removal
  -- overlapping an approval left the approved photo in place (race suite C2, found 3 Dec).
  delete from player_photo_pending where profile_id = auth.uid();  get diagnostics p = row_count;
  delete from player_photos where profile_id = auth.uid();         get diagnostics a = row_count;
  delete from player_photo_declined where profile_id = auth.uid();
  return a + p > 0;
end $$;

create or replace function player_photo_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('data_removed', 'done') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    delete from player_photo_pending where profile_id = new.subject_id;   -- first, for the same reason as remove_player_photo
    delete from player_photos where profile_id = new.subject_id;
    delete from player_photo_uploads where profile_id = new.subject_id;
    delete from player_photo_declined where profile_id = new.subject_id;
  end if;
  return null;
end $$;

-- The owner's own state (never anyone else's). No row while the account is suspended or closing.
--   state: 'pending'  a picture is waiting (approved_version, if any, is what others see meanwhile)
--          'declined' the latest picture, declined_version, was not approved and nothing newer is waiting
--          'approved' others in shared games can see approved_version
--          'none'     no picture
drop function if exists my_photo();
create function my_photo()
returns table (state text, approved_version int, pending_version int, declined_version int, declined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select case when p.version is not null then 'pending'
              when d.version is not null then 'declined'
              when a.version is not null then 'approved'
              else 'none' end,
         a.version, p.version, case when p.version is null then d.version end, case when p.version is null then d.declined_at end
  from (select auth.uid() as me) u
  left join player_photos a on a.profile_id = u.me
  left join player_photo_pending p on p.profile_id = u.me
  left join player_photo_declined d on d.profile_id = u.me
  where photo_subject_active(u.me);
$$;
create or replace function my_pending_photo() returns table (image bytea, version int, uploaded_at timestamptz)
language sql stable security definer set search_path = public as $$
  select image, version, uploaded_at from player_photo_pending where profile_id = auth.uid() and photo_subject_active(auth.uid());
$$;

-- photo moderators only; never their own photo; never an account that is suspended or closing
create or replace function photo_review_queue() returns table (profile_id uuid, version int, uploaded_at timestamptz, has_approved boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_photo_moderator() then raise exception 'forbidden'; end if;
  return query select p.profile_id, p.version, p.uploaded_at, exists (select 1 from player_photos a where a.profile_id = p.profile_id)
               from player_photo_pending p
               where p.profile_id <> auth.uid() and photo_subject_active(p.profile_id)
               order by p.uploaded_at;
end $$;
create or replace function photo_review_image(p_profile uuid, p_version int) returns bytea
language plpgsql stable security definer set search_path = public as $$
declare img bytea;
begin
  if not is_photo_moderator() or p_profile is not distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_profile is null or p_version is null then raise exception 'version_required'; end if;
  if not photo_subject_active(p_profile) then raise exception 'account_closed'; end if;
  select image into img from player_photo_pending where profile_id = p_profile and version = p_version;
  if not found then raise exception 'stale_version'; end if;
  return img;
end $$;

-- Approve exactly the reviewed version. Locks: the profile row (key share, as the upload: waits for or excludes a
-- closure), then the pending row (excludes a replacement, a removal, a decline and a second approval).
create or replace function approve_player_photo(p_profile uuid, p_version int) returns boolean
language plpgsql security definer set search_path = public as $$
declare p player_photo_pending%rowtype;
begin
  if not is_photo_moderator() or p_profile is not distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_profile is null or p_version is null then raise exception 'version_required'; end if;
  perform 1 from profiles where id = p_profile for key share;
  if not found then raise exception 'stale_version'; end if;
  select * into p from player_photo_pending where profile_id = p_profile for update;
  if not found or p.version is distinct from p_version then raise exception 'stale_version'; end if;
  if not photo_subject_active(p_profile) then raise exception 'account_closed'; end if;
  insert into player_photos as pp (profile_id, image, width, height, version, updated_at)
  values (p.profile_id, p.image, p.width, p.height, p.version, now())
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height, version = excluded.version, updated_at = now();
  delete from player_photo_pending where profile_id = p_profile and version = p_version;
  delete from player_photo_declined where profile_id = p_profile;
  insert into photo_decisions (profile_id, version, decision, moderator_id) values (p_profile, p_version, 'approved', auth.uid());
  perform notify(p_profile, 'photo_approved', null, 'Your profile photo was approved. Other players in your games can now see it.');
  return true;
end $$;

create or replace function decline_player_photo(p_profile uuid, p_version int, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not is_photo_moderator() or p_profile is not distinct from auth.uid() then raise exception 'forbidden'; end if;
  if p_profile is null or p_version is null then raise exception 'version_required'; end if;
  if p_reason is null or p_reason not in ('not_a_portrait', 'inappropriate', 'poor_quality', 'other') then
    raise exception 'reason_required';
  end if;
  perform 1 from profiles where id = p_profile for key share;
  if not found then raise exception 'stale_version'; end if;
  select version into v from player_photo_pending where profile_id = p_profile for update;
  if not found or v is distinct from p_version then raise exception 'stale_version'; end if;
  if not photo_subject_active(p_profile) then raise exception 'account_closed'; end if;
  delete from player_photo_pending where profile_id = p_profile and version = p_version;
  insert into player_photo_declined as d (profile_id, version, declined_at) values (p_profile, p_version, now())
  on conflict (profile_id) do update set version = excluded.version, declined_at = excluded.declined_at;
  insert into photo_decisions (profile_id, version, decision, reason_code, moderator_id)
  values (p_profile, p_version, 'declined', p_reason, auth.uid());
  perform notify(p_profile, 'photo_declined', null, 'Your profile photo wasn''t approved. You can choose another one.');
  return true;
end $$;

revoke all on function my_photo(), my_pending_photo(), photo_review_queue(), photo_review_image(uuid, int),
                       approve_player_photo(uuid, int), decline_player_photo(uuid, int, text), photo_decisions_append_only()
  from public, anon;
grant execute on function my_photo(), my_pending_photo(), photo_review_queue(), photo_review_image(uuid, int),
                          approve_player_photo(uuid, int), decline_player_photo(uuid, int, text) to authenticated;

-- 0086's lock-out on the new tables too (0086 test E1 requires it of a new table)
do $$
begin
  if exists (select 1 from pg_proc where proname = 'refuse_writes_by_closed_account') then
    execute 'drop trigger if exists closed_account_lockout on player_photo_pending';
    execute 'create trigger closed_account_lockout before insert or update or delete on player_photo_pending '
         || 'for each statement execute function refuse_writes_by_closed_account()';
    execute 'drop trigger if exists closed_account_lockout on player_photo_declined';
    execute 'create trigger closed_account_lockout before insert or update or delete on player_photo_declined '
         || 'for each statement execute function refuse_writes_by_closed_account()';
    execute 'drop trigger if exists closed_account_lockout on photo_decisions';
    execute 'create trigger closed_account_lockout before insert or update or delete on photo_decisions '
         || 'for each statement execute function refuse_writes_by_closed_account()';
  end if;
end $$;
