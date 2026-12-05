-- Undo 0119 (notice delivery retry): back to 0115 as it is in #258 4e91d161 (lock-order fix: a busy profile row skips
-- the notice and records it). One transaction (staging-db undo_0099_0101 with migrations 0119, separate approval).
-- REFUSED while any notice is still pending, escalated ones included: deliver or resolve them first, or they would be
-- lost. Finished rows go with the table (they hold no notice that still needs delivering).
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

-- the game notices as before 0119 (direct inserts)
create or replace function public.notify(p_profile uuid, p_kind text, p_match uuid, p_body text)
 RETURNS void
 LANGUAGE sql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  insert into notifications (profile_id, kind, match_id, actor_id, body)
  select p_profile, p_kind, p_match, auth.uid(), p_body where p_profile is not null and p_profile <> auth.uid();
$function$
;

create or replace function public.notify_waiting(p_match uuid)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare r record;
begin
  for r in select profile_id from match_players where match_id = p_match and status = 'pending' loop
    insert into notifications (profile_id, kind, match_id, actor_id, body)
    values (r.profile_id, 'match_full_waiting', p_match, auth.uid(),
            'The match is full. You''re on the waiting list; the organizer can still add you if a place opens');
  end loop;
end $function$
;

create or replace function public.sync_match_with_booking()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare m record; r record;
begin
  for m in select * from matches where booking_id = new.id and status <> 'cancelled' loop
    if old.status = 'confirmed' and new.status = 'cancelled' then
      if coalesce(m.end_at, m.start_at + interval '3 hours') <= now() then
        -- already played: the record stays; only the link to a cancelled booking goes
        update matches set booking_id = null where id = m.id;
        continue;
      end if;
      update matches set booking_id = null, court_lost_at = now(),
        status = case when m.status = 'open' or m.closed_reason = 'full' then 'closed'::match_status else m.status end,
        closed_reason = case when m.status = 'open' or m.closed_reason = 'full' then 'no_court' else m.closed_reason end,
        closed_at = case when m.status = 'open' or m.closed_reason = 'full' then now() else m.closed_at end
      where id = m.id;
      insert into notifications (profile_id, kind, match_id, body)
      values (m.organizer_id, 'booking_unlinked', m.id,
              'The court booking for your match was cancelled. Choose what to do: link another booking, go ahead without one, or cancel the match');
      for r in select mp.profile_id from match_players mp
               where mp.match_id = m.id and mp.status in ('accepted', 'pending') and mp.profile_id <> m.organizer_id loop
        insert into notifications (profile_id, kind, match_id, body)
        values (r.profile_id, 'booking_unlinked', m.id,
                'The court booking for this match was cancelled. Joining is paused until the organizer decides');
      end loop;
    elsif new.status = 'confirmed' and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then
      update matches set start_at = new.start_at, end_at = new.end_at where id = m.id;
      for r in select m.organizer_id as pid
               union select mp.profile_id from match_players mp where mp.match_id = m.id and mp.status in ('accepted', 'pending') loop
        insert into notifications (profile_id, kind, match_id, body)
        values (r.pid, 'booking_moved', m.id, 'The club moved the court booking for your match — check the new time and court');
      end loop;
    end if;
    -- any other change (no-show, …) leaves the game and its link alone (S18)
  end loop;
  return new;
end $function$
;


drop function if exists put_notice(uuid, text, uuid, uuid, text, boolean);
drop function if exists mark_messages_read(uuid);
drop function if exists unread_notice_counts();
drop function if exists deliver_my_notices();
drop function if exists resolve_notice(bigint, text);
drop function if exists retry_notice_now(bigint);
drop function if exists escalated_notices();
drop function if exists deliver_pending_notices(int, uuid);
drop function if exists notice_alert_admins();
drop function if exists notice_outbox_try(notice_outbox);
drop function if exists put_booking_notice(uuid, text, uuid, uuid, text);
drop function if exists booking_notice_text(text, uuid, timestamptz);
drop table if exists notice_outbox;
