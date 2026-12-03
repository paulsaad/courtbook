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
-- Every decision is logged in photo_decisions (append-only, no image, a fixed reason code). The owner is told with a
-- fixed sentence (photo_approved / photo_declined): no image, no reason, no moderator.
-- Versions come from the same sequence as before, so a version number is never reused across both tables.
-- Idempotent: applying it twice changes nothing.
-- Undo: supabase/rollback/0111_down.sql (pending photos are dropped: they were never public).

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
  reason_code  text check (reason_code in ('not_a_person', 'inappropriate', 'not_the_player', 'poor_quality', 'other')),
  moderator_id uuid not null,
  decided_at   timestamptz not null default now(),
  check ((decision = 'declined') = (reason_code is not null))
);
alter table photo_decisions enable row level security;
revoke all on photo_decisions from public, anon, authenticated, service_role;
create or replace function photo_decisions_append_only() returns trigger language plpgsql set search_path = public as $$
begin raise exception 'photo_decisions is append-only'; end $$;
drop trigger if exists photo_decisions_append_only on photo_decisions;
create trigger photo_decisions_append_only before update or delete on photo_decisions
  for each row execute function photo_decisions_append_only();
drop trigger if exists photo_decisions_no_truncate on photo_decisions;
create trigger photo_decisions_no_truncate before truncate on photo_decisions
  for each statement execute function photo_decisions_append_only();

-- the server's upload now goes to pending (same refusals as 0101)
create or replace function set_player_photo(p_actor uuid, p_image bytea, p_width int, p_height int)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;   -- only the server (service role, no user)
  if p_actor is null or not exists (select 1 from profiles where id = p_actor) then raise exception 'not_found'; end if;
  if deletion_requested(p_actor) then raise exception 'account_closed'; end if;
  if exists (select 1 from account_suspensions where profile_id = p_actor) then raise exception 'suspended'; end if;
  insert into player_photo_pending as pp (profile_id, image, width, height)
  values (p_actor, p_image, p_width, p_height)
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height,
        version = nextval('player_photo_version_seq'), uploaded_at = now()
  returning pp.version into v;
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
  return a + p > 0;
end $$;

create or replace function player_photo_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('data_removed', 'done') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    delete from player_photo_pending where profile_id = new.subject_id;   -- first, for the same reason as remove_player_photo
    delete from player_photos where profile_id = new.subject_id;
    delete from player_photo_uploads where profile_id = new.subject_id;
  end if;
  return null;
end $$;

-- the owner's own state, and their own pending picture (never anyone else's)
create or replace function my_photo() returns table (approved_version int, pending_version int, declined_at timestamptz)
language sql stable security definer set search_path = public as $$
  select (select version from player_photos where profile_id = auth.uid()),
         (select version from player_photo_pending where profile_id = auth.uid()),
         (select max(decided_at) from photo_decisions d where d.profile_id = auth.uid() and d.decision = 'declined'
            and not exists (select 1 from photo_decisions n where n.profile_id = d.profile_id and n.decided_at > d.decided_at))
  where auth.uid() is not null;
$$;
create or replace function my_pending_photo() returns table (image bytea, version int, uploaded_at timestamptz)
language sql stable security definer set search_path = public as $$
  select image, version, uploaded_at from player_photo_pending where profile_id = auth.uid();
$$;

-- photo moderators only
create or replace function photo_review_queue() returns table (profile_id uuid, version int, uploaded_at timestamptz, has_approved boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_photo_moderator() then raise exception 'forbidden'; end if;
  return query select p.profile_id, p.version, p.uploaded_at, exists (select 1 from player_photos a where a.profile_id = p.profile_id)
               from player_photo_pending p
               where p.profile_id <> auth.uid() and not deletion_requested(p.profile_id)
               order by p.uploaded_at;
end $$;
create or replace function photo_review_image(p_profile uuid, p_version int) returns bytea
language plpgsql stable security definer set search_path = public as $$
declare img bytea;
begin
  if not is_photo_moderator() or p_profile = auth.uid() then raise exception 'forbidden'; end if;
  select image into img from player_photo_pending where profile_id = p_profile and version = p_version;
  if not found then raise exception 'stale_version'; end if;
  return img;
end $$;

create or replace function approve_player_photo(p_profile uuid, p_version int) returns boolean
language plpgsql security definer set search_path = public as $$
declare p player_photo_pending%rowtype;
begin
  if not is_photo_moderator() or p_profile = auth.uid() then raise exception 'forbidden'; end if;
  select * into p from player_photo_pending where profile_id = p_profile for update;
  if not found or p.version <> p_version then raise exception 'stale_version'; end if;
  if deletion_requested(p_profile) or exists (select 1 from account_suspensions where profile_id = p_profile) then
    raise exception 'account_closed';
  end if;
  insert into player_photos as pp (profile_id, image, width, height, version, updated_at)
  values (p.profile_id, p.image, p.width, p.height, p.version, now())
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height, version = excluded.version, updated_at = now();
  delete from player_photo_pending where profile_id = p_profile and version = p_version;
  insert into photo_decisions (profile_id, version, decision, moderator_id) values (p_profile, p_version, 'approved', auth.uid());
  perform notify(p_profile, 'photo_approved', null, 'Your profile photo was approved. Other players in your games can now see it.');
  return true;
end $$;

create or replace function decline_player_photo(p_profile uuid, p_version int, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if not is_photo_moderator() or p_profile = auth.uid() then raise exception 'forbidden'; end if;
  if p_reason is null or p_reason not in ('not_a_person', 'inappropriate', 'not_the_player', 'poor_quality', 'other') then
    raise exception 'reason_required';
  end if;
  select version into v from player_photo_pending where profile_id = p_profile for update;
  if not found or v <> p_version then raise exception 'stale_version'; end if;
  delete from player_photo_pending where profile_id = p_profile and version = p_version;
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
