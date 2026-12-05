-- DRAFT (5 Dec, device testing): booking notices and read-by-destination. NOT A MIGRATION; applied nowhere.
-- Becomes a numbered migration after 0114 once approved. Contract: docs/notifications/CONTRACT.md.
--
-- Confirmed gaps it closes (all games notices already exist and are unchanged):
--   N1  a player whose OWN booking the club cancels gets no notice (cancel_booking as staff writes none; only bookings
--       linked to a game notify, through sync_match_with_booking);
--   N2  a player whose booking the club moves gets no notice (move_booking_priced; same: games only);
--   N3  a booking confirmed later by the server (a fee payment's result) gets no notice;
--   N4  booking notices carry no booking id, so they cannot open the booking;
--   N5  marking read is by notice id only: a device that loaded the newest 50 cannot mark the rest of a game's notices
--       read, so counts drift between devices. mark_notices_read_for marks by destination, on the server.
-- Not changed: who may read (own rows, RLS), who may write (no client role inserts), the chat notice (no message
-- text, one unread per game), the game notices and their texts.

alter table notifications add column if not exists booking_id uuid references bookings(id) on delete cascade;
create index if not exists notifications_booking_idx on notifications (profile_id, booking_id) where booking_id is not null;
grant select (booking_id) on notifications to authenticated;   -- 0103 grants columns one by one

-- One notice per booking event, to the booking's player, only when someone else changed it.
--   * the player's own action (cancel, release) notifies nobody;
--   * a booking linked to a game is left to sync_match_with_booking (its organiser and players get the game notice);
--     this trigger's name sorts before bookings_sync_matches, so the link is still there when it looks;
--   * an account being closed gets nothing;
--   * a platform-fault cancellation keeps only its own notice (platform_fault_notice_only, below);
--   * an unread notice of the same kind for the same booking is refreshed instead of repeated (no pile-up when the club
--     moves a booking twice).
create or replace function notify_booking_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; msg text; club text; tz text; at text;
begin
  if new.player_id is null or auth.uid() is not distinct from new.player_id then return null; end if;
  if exists (select 1 from matches where booking_id = new.id and status <> 'cancelled') then return null; end if;
  if exists (select 1 from account_deletions d where d.subject_id = new.player_id and d.status not in ('done', 'cancelled')) then return null; end if;

  if old.status = 'confirmed' and new.status = 'cancelled' then k := 'booking_cancelled';
  elsif old.status = 'confirmed' and new.status = 'confirmed'
        and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then k := 'booking_changed';
  elsif old.status = 'pending' and new.status = 'confirmed' then k := 'booking_confirmed';
  else return null;
  end if;

  select c.name, coalesce(c.timezone, 'Asia/Beirut') into club, tz from clubs c where c.id = new.club_id;
  at := to_char(new.start_at at time zone tz, 'Dy DD Mon, HH24:MI');
  msg := case k
    when 'booking_cancelled' then coalesce(club, 'The club') || ' cancelled your booking for ' || at || '.'
    when 'booking_changed'   then coalesce(club, 'The club') || ' changed your booking: it is now ' || at || '.'
    else 'Your booking at ' || coalesce(club, 'the club') || ' for ' || at || ' is confirmed.' end;

  -- a notice must never undo the booking change itself: any failure here is reported and skipped
  begin
    update notifications set body = msg, created_at = now()
     where profile_id = new.player_id and booking_id = new.id and kind = k and read_at is null;
    if not found then
      insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
      values (new.player_id, k, null, new.id, auth.uid(), msg);
    end if;
  exception when others then
    raise warning 'booking notice skipped: %', sqlstate;
  end;
  return null;
end $$;
revoke all on function notify_booking_player() from public, anon, authenticated;

drop trigger if exists bookings_notice_player on bookings;
create trigger bookings_notice_player after update of status, start_at, end_at, court_id on bookings
  for each row execute function notify_booking_player();

-- admin_platform_fault cancels (the trigger above writes 'booking_cancelled'), then records the fault and sends its own
-- notice. Keep only the platform notice: remove the generic one written in this same transaction (created_at = now()
-- is the transaction's start time) for this booking.
create or replace function platform_fault_notice_only() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from notifications where booking_id = new.booking_id and kind = 'booking_cancelled' and created_at = now();
  return null;
end $$;
revoke all on function platform_fault_notice_only() from public, anon, authenticated;
drop trigger if exists platform_fault_notice_only on platform_fault_cancellations;
create trigger platform_fault_notice_only after insert on platform_fault_cancellations
  for each row execute function platform_fault_notice_only();

-- Read by destination (N5): opening a game marks all of my notices for that game read (chat included); opening a
-- booking marks that booking's. Own unread rows only. Returns how many it marked.
create or replace function mark_notices_read_for(p_match uuid default null, p_booking uuid default null) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if (p_match is null) = (p_booking is null) then raise exception 'one_destination'; end if;
  update notifications set read_at = now()
   where profile_id = auth.uid() and read_at is null
     and ((p_match is not null and match_id = p_match) or (p_booking is not null and booking_id = p_booking));
  get diagnostics n = row_count;
  return n;
end $$;
revoke all on function mark_notices_read_for(uuid, uuid) from public, anon;
grant execute on function mark_notices_read_for(uuid, uuid) to authenticated;

-- Push wording for the new kinds (push_text is the only text a push may carry; 0072 S7). Same rules: the player's own
-- booking only, no other person's details.
create or replace function push_text_booking(p_notification uuid, out title text, out body text) returns record
language plpgsql stable security definer set search_path = public as $$
declare n notifications%rowtype; b record;
begin
  select * into n from notifications where id = p_notification;
  if not found or n.booking_id is null then return; end if;
  select c.name as club, coalesce(c.timezone, 'Asia/Beirut') as tz, x.start_at into b
    from bookings x join clubs c on c.id = x.club_id where x.id = n.booking_id;
  title := case n.kind when 'booking_cancelled' then 'Booking cancelled' when 'booking_changed' then 'Booking changed'
                       when 'booking_confirmed' then 'Booking confirmed' else 'MatchSlot' end;
  body := coalesce(b.club, 'Your club') || ', ' || to_char(b.start_at at time zone b.tz, 'Dy HH24:MI') || '.';
end $$;
revoke all on function push_text_booking(uuid) from public, anon, authenticated;
