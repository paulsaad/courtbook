-- Undo 0121 (conversations and read state): back to 0119. One transaction (staging-db undo_0099_0101 with migrations
-- 0121, separate approval). Destroys NO data: the read cursors, the game heads, the message numbers, the notice versions
-- and the admin audit stay (a later re-apply continues from them, moving cursors forward to what players read meanwhile);
-- only the new behaviour goes. Messages written while
-- undone get no number (the column becomes nullable); a re-apply numbers them after the existing ones.
-- A marker for the re-apply: players will read chat through the legacy notices while this is undone, so a re-apply
-- moves the kept cursors forward to what those notices say (0121, "Re-apply after an undo"). No client can read it.
create table if not exists conversation_undo_marks (undone_at timestamptz not null default now());
alter table conversation_undo_marks enable row level security;
revoke all on conversation_undo_marks from public, anon, authenticated;
insert into conversation_undo_marks default values;
drop trigger if exists account_deletions_notice_outbox on account_deletions;
drop function if exists notice_outbox_on_closing();
drop trigger if exists match_messages_seq on match_messages;
drop function if exists assign_message_seq();
alter table match_messages alter column seq drop not null;
drop function if exists mark_conversation_read(uuid, bigint);
drop function if exists conversation_messages(uuid, bigint, bigint, int);
drop function if exists my_conversations(int, timestamptz, uuid);
drop function if exists unread_conversation_count();
drop function if exists conversation_unread(uuid, uuid, timestamptz);
drop function if exists conversation_since(uuid, uuid);
drop function if exists conversation_access(uuid, uuid);
drop function if exists mark_notices_read_v(jsonb);

-- 0119's definitions
create or replace function put_booking_notice(p_profile uuid, p_kind text, p_booking uuid, p_actor uuid, p_body text) returns void
language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  select id into nid from notifications
   where profile_id = p_profile and booking_id = p_booking and kind = p_kind and read_at is null
   limit 1 for update nowait;
  if nid is not null then
    update notifications set body = p_body, created_at = now() where id = nid;
  else
    insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
    values (p_profile, p_kind, null, p_booking, p_actor, p_body);
  end if;
end $$;
revoke all on function put_booking_notice(uuid, text, uuid, uuid, text) from public, anon, authenticated;

create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id; org uuid;
begin
  if r.source = 'notice' then
    -- a game notice with its fixed text: delivered as it was meant, unless its people have gone (privacy: a closing
    -- account's name must not reach anyone through a delayed notice) or its game has
    perform 1 from profiles where id = r.profile_id for key share nowait;
    if not found then return 'dropped'; end if;
    if exists (select 1 from account_deletions d where d.subject_id in (r.profile_id, r.actor_id) and d.status <> 'cancelled') then return 'dropped'; end if;
    if r.match_id is not null then
      select organizer_id into org from matches where id = r.match_id for key share nowait;
      if not found then return 'dropped'; end if;
      if exists (select 1 from account_deletions d where d.subject_id = org and d.status <> 'cancelled') then return 'dropped'; end if;
    end if;
    if act is not null then
      begin
        perform 1 from profiles where id = act for key share nowait;
        if not found then act := null; end if;
      exception when lock_not_available then act := null;
      end;
    end if;
    insert into notifications (profile_id, kind, match_id, actor_id, body, text_free)
    values (r.profile_id, r.kind, r.match_id, act, r.body, r.text_free);
    return 'delivered';
  end if;
  select * into b from bookings where id = r.booking_id for share nowait;   -- waits for no booking change: retried
  if not found or b.player_id is distinct from r.profile_id then return 'dropped'; end if;
  perform 1 from profiles where id = r.profile_id for key share nowait;
  if not found then return 'dropped'; end if;
  if exists (select 1 from account_deletions d where d.subject_id = r.profile_id and d.status not in ('done', 'cancelled')) then return 'dropped'; end if;
  if exists (select 1 from notice_outbox o where o.source = 'booking' and o.booking_id = r.booking_id and o.profile_id = r.profile_id and o.id > r.id) then return 'superseded'; end if;
  if exists (select 1 from notifications n where n.profile_id = r.profile_id and n.booking_id = r.booking_id and n.created_at > r.created_at) then return 'superseded'; end if;
  if (r.kind = 'booking_cancelled' and b.status <> 'cancelled') or (r.kind <> 'booking_cancelled' and b.status <> 'confirmed') then return 'superseded'; end if;
  if exists (select 1 from matches where booking_id = b.id and status <> 'cancelled') then return 'dropped'; end if;
  if act is not null then
    begin
      perform 1 from profiles where id = act for key share nowait;
      if not found then act := null; end if;
    exception when lock_not_available then act := null;
    end;
  end if;
  perform put_booking_notice(r.profile_id, r.kind, b.id, act, booking_notice_text(r.kind, b.club_id, b.start_at));
  return 'delivered';
end $$;
revoke all on function notice_outbox_try(notice_outbox) from public, anon, authenticated;

create or replace function retry_notice_now(p_id bigint default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  update notice_outbox set next_attempt_at = now()
   where status = 'pending' and escalated_at is not null and (p_id is null or id = p_id) and next_attempt_at > now();
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function retry_notice_now(bigint) from public, anon;
grant execute on function retry_notice_now(bigint) to authenticated;

create or replace function resolve_notice(p_id bigint, p_reason text) returns boolean
language plpgsql security definer set search_path = public as $$
declare st text; esc timestamptz;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_reason is null or p_reason not in ('club_told_player', 'not_needed', 'other') then raise exception 'bad_reason'; end if;
  select status, escalated_at into st, esc from notice_outbox where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if st <> 'pending' then return false; end if;
  if esc is null then raise exception 'not_escalated'; end if;   -- normal retries are not for a person to stop
  update notice_outbox set status = 'resolved', resolution = p_reason, resolved_by = auth.uid(), done_at = now(), actor_id = null, body = null where id = p_id;
  return true;
end $$;
revoke all on function resolve_notice(bigint, text) from public, anon;
grant execute on function resolve_notice(bigint, text) to authenticated;

create or replace function unread_notice_counts(out notices int, out messages int) returns record
language plpgsql volatile security definer set search_path = public as $$
begin
  perform deliver_my_notices();
  select count(*) filter (where kind <> 'match_message')::int, count(*) filter (where kind = 'match_message')::int
    into notices, messages from notifications where profile_id = auth.uid() and read_at is null;
  notices := coalesce(notices, 0); messages := coalesce(messages, 0);
end $$;
revoke all on function unread_notice_counts() from public, anon;
grant execute on function unread_notice_counts() to authenticated;
