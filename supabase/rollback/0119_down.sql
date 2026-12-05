-- Undo 0119 (notice delivery retry): back to 0115 as it is in #258 4e91d161 (lock-order fix: a busy profile row skips
-- the notice and records it). One transaction (staging-db undo_0099_0101 with migrations 0119, separate approval).
-- REFUSED while any notice is still waiting: deliver them first (deliver_pending_notices), or they would be lost.
do $$ begin
  if to_regclass('public.notice_outbox') is not null and exists (select 1 from notice_outbox where status = 'pending') then
    raise exception 'refused: % booking notice(s) still waiting in notice_outbox; nothing was changed', (select count(*) from notice_outbox where status = 'pending');
  end if;
end $$;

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

create or replace function unread_notice_count() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from notifications where profile_id = auth.uid() and read_at is null;
$$;
revoke all on function unread_notice_count() from public, anon;
grant execute on function unread_notice_count() to authenticated;

drop function if exists deliver_pending_notices(int, uuid);
drop function if exists notice_outbox_try(notice_outbox);
drop function if exists put_booking_notice(uuid, text, uuid, uuid, text);
drop function if exists booking_notice_text(text, uuid, timestamptz);
drop table if exists notice_outbox;
