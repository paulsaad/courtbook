-- 0115 (5 Dec, device testing): booking notices, read-by-destination, the server unread count, and a failure log.
-- Re-runnable (run.sh re-applies every migration from 0041). Contract: docs/notifications/CONTRACT.md.
-- Checks: supabase/live/notices_0115_preflight.sql and _postcheck.sql. Undo: supabase/rollback/0115_down.sql.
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

-- N6 (review 5 Dec): a notice that cannot be written must never undo the booking change, and must leave evidence. The
-- failure is recorded here (no personal data: where, which kind, the SQLSTATE) and reported by the read-only check
-- supabase/live/notices_health.sql (staging-db action notices_health). Kept 90 days.
create table if not exists notice_failures (
  id       bigint generated always as identity primary key,
  at       timestamptz not null default now(),
  source   text not null,
  kind     text,
  sqlstate text not null
);
alter table notice_failures enable row level security;   -- no policy: service role and the check only
revoke all on notice_failures from public, anon, authenticated;

create or replace function record_notice_failure(p_source text, p_kind text, p_state text) returns void
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into notice_failures (source, kind, sqlstate) values (p_source, p_kind, coalesce(p_state, 'XXXXX'));
    delete from notice_failures where at < now() - interval '90 days';
  exception when others then
    raise warning 'notice failure could not be recorded: %', sqlstate;   -- the booking change still stands
  end;
end $$;
revoke all on function record_notice_failure(text, text, text) from public, anon, authenticated, service_role;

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
  k text; msg text; club text; tz text; at text; actor uuid;
begin
  -- EVERYTHING runs inside one handler (review 5 Dec: the checks and the club lookup were outside it): whatever fails
  -- here is recorded in notice_failures and skipped; the booking change itself always stands.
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

    -- Lock order (integration finding, 5 Dec: races/stress_m12 X10 deadlocked). The notice's foreign keys take KEY SHARE
    -- on the player's (and the actor's) profile row, while this transaction already holds court and booking locks. A
    -- booking function of the same player holds that profile FOR UPDATE and then waits for a court: waiting here closes
    -- the cycle. So the profile locks are taken WITHOUT waiting: if the player's row is busy at this instant, the notice
    -- is skipped and recorded (55P03 in notice_failures), never a deadlock and never a refused booking change. A busy
    -- actor row only drops the actor from the notice.
    perform 1 from profiles where id = new.player_id for key share nowait;
    actor := auth.uid();
    if actor is not null then
      begin
        perform 1 from profiles where id = actor for key share nowait;
      exception when lock_not_available then actor := null;
      end;
    end if;
    select c.name, coalesce(c.timezone, 'Asia/Beirut') into club, tz from clubs c where c.id = new.club_id;
    at := to_char(new.start_at at time zone coalesce(tz, 'Asia/Beirut'), 'Dy DD Mon, HH24:MI');
    msg := case k
      when 'booking_cancelled' then coalesce(club, 'The club') || ' cancelled your booking for ' || at || '.'
      when 'booking_changed'   then coalesce(club, 'The club') || ' changed your booking: it is now ' || at || '.'
      else 'Your booking at ' || coalesce(club, 'the club') || ' for ' || at || ' is confirmed.' end;

    update notifications set body = msg, created_at = now()
     where profile_id = new.player_id and booking_id = new.id and kind = k and read_at is null;
    if not found then
      insert into notifications (profile_id, kind, match_id, booking_id, actor_id, body)
      values (new.player_id, k, null, new.id, actor, msg);
    end if;
  exception when others then
    perform record_notice_failure('notify_booking_player', k, sqlstate);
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
  begin
    delete from notifications where booking_id = new.booking_id and kind = 'booking_cancelled' and created_at = now();
  exception when others then
    perform record_notice_failure('platform_fault_notice_only', 'booking_cancelled', sqlstate);
  end;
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

-- N7 (review 5 Dec): the authoritative unread count for the signed-in player, over ALL notices (not the newest 50 a
-- device has loaded). The Home bell and the website badge read this.
create or replace function unread_notice_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from notifications where profile_id = auth.uid() and read_at is null;
$$;
revoke all on function unread_notice_count() from public, anon;
grant execute on function unread_notice_count() to authenticated;
