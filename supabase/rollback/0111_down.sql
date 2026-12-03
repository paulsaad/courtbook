-- Undo 0111: back to 0101's behaviour (uploads public at once). Pending photos are dropped (never public); the
-- decisions log is dropped. Approved photos stay. Restores 0101's set_player_photo, remove_player_photo and closure.
drop function if exists my_photo(), my_pending_photo(), photo_review_queue(), photo_review_image(uuid, int),
  approve_player_photo(uuid, int), decline_player_photo(uuid, int, text);
drop table if exists player_photo_pending;
drop table if exists photo_decisions;
drop table if exists player_photo_declined;
drop function if exists photo_subject_active(uuid);
drop function if exists photo_decisions_append_only();
create or replace function set_player_photo(p_actor uuid, p_image bytea, p_width int, p_height int)
returns int language plpgsql security definer set search_path = public as $$
declare v int;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  if p_actor is null or not exists (select 1 from profiles where id = p_actor) then raise exception 'not_found'; end if;
  if deletion_requested(p_actor) then raise exception 'account_closed'; end if;
  if exists (select 1 from account_suspensions where profile_id = p_actor) then raise exception 'suspended'; end if;
  insert into player_photos as pp (profile_id, image, width, height)
  values (p_actor, p_image, p_width, p_height)
  on conflict (profile_id) do update
    set image = excluded.image, width = excluded.width, height = excluded.height,
        version = nextval('player_photo_version_seq'), updated_at = now()
  returning pp.version into v;
  return v;
end $$;
create or replace function remove_player_photo() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  delete from player_photos where profile_id = auth.uid();
  return found;
end $$;
create or replace function player_photo_on_closure() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('data_removed', 'done') and (tg_op = 'INSERT' or old.status is distinct from new.status) then
    delete from player_photos where profile_id = new.subject_id;
    delete from player_photo_uploads where profile_id = new.subject_id;
  end if;
  return null;
end $$;
