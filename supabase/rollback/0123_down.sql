-- Undo 0123 (booking confirmations): back to 0122. One transaction (staging-db undo_0099_0101 with migrations 0123,
-- separate approval). Confirmations already delivered stay (they are ordinary notices); only the ledger, the baseline,
-- the recovery and the commit trigger go, and the 0119 pending -> confirmed branch comes back.
-- REFUSED while a confirmation is still waiting in the queue: deliver it first (deliver_pending_notices), or it would be
-- delivered by 0119's generic path without the ledger.
-- After the undo a booking confirmed later gets 0119's behaviour again (a confirmation only for a hold confirmed by
-- someone else); re-applying 0123 then puts every booking confirmed by that time into the new baseline (no late notices).
do $$ begin
  if to_regclass('public.notice_outbox') is not null
     and exists (select 1 from notice_outbox where source = 'booking' and kind = 'booking_confirmed' and status = 'pending') then
    raise exception 'refused: % booking confirmation(s) still waiting in notice_outbox; nothing was changed',
      (select count(*) from notice_outbox where source = 'booking' and kind = 'booking_confirmed' and status = 'pending');
  end if;
end $$;

drop trigger if exists bookings_confirmation on bookings;
drop function if exists booking_confirmation_at_commit();
drop function if exists booking_confirmation_health();
drop function if exists note_missed_confirmations();
drop function if exists recover_booking_confirmation(uuid);
drop function if exists confirmation_owed(uuid, uuid);
drop function if exists confirm_booking_notice(uuid, text);
drop function if exists booking_confirmation_text(uuid);
drop function if exists confirmation_money(numeric, text);
drop table if exists booking_confirmations;
drop table if exists confirmation_baseline;
drop table if exists confirmation_recovery_backoff;
drop table if exists confirmation_missed;

-- 0119's notify_booking_player (with its pending -> confirmed branch), verbatim
create or replace function notify_booking_player() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  k text; actor uuid := auth.uid();
begin
  if new.player_id is null or actor is not distinct from new.player_id then return null; end if;   -- own action
  if old.status = 'confirmed' and new.status = 'cancelled' then k := 'booking_cancelled';
  elsif old.status = 'confirmed' and new.status = 'confirmed'
        and (new.start_at <> old.start_at or new.end_at <> old.end_at or new.court_id is distinct from old.court_id) then k := 'booking_changed';
  elsif old.status = 'pending' and new.status = 'confirmed' then k := 'booking_confirmed';
  else return null;
  end if;

  begin
    if exists (select 1 from matches where booking_id = new.id and status <> 'cancelled') then return null; end if;
    if exists (select 1 from account_deletions d where d.subject_id = new.player_id and d.status not in ('done', 'cancelled')) then return null; end if;
    -- lock order (stress_m12 X10, 5 Dec): never wait for a profile row while this transaction holds court locks
    perform 1 from profiles where id = new.player_id for key share nowait;
    if actor is not null then
      begin
        perform 1 from profiles where id = actor for key share nowait;
      exception when lock_not_available then actor := null;
      end;
    end if;
    perform put_booking_notice(new.player_id, k, new.id, actor, booking_notice_text(k, new.club_id, new.start_at));
  exception when others then
    -- not written now: queue it (no profile foreign key, so this never waits); lost only if queuing fails too
    begin
      insert into notice_outbox (profile_id, booking_id, kind, actor_id, last_sqlstate)
      values (new.player_id, new.id, k, auth.uid(), sqlstate);
    exception when others then
      perform record_notice_failure('notify_booking_player', k, sqlstate);
    end;
  end;
  return null;
end $$;
revoke all on function notify_booking_player() from public, anon, authenticated;

-- 0121's notice_outbox_try, verbatim
create or replace function notice_outbox_try(r notice_outbox) returns text
language plpgsql security definer set search_path = public as $$
declare b bookings%rowtype; act uuid := r.actor_id; org uuid;
begin
  if r.source = 'notice' then
    perform 1 from profiles where id = r.profile_id for key share nowait;
    if not found then return 'dropped'; end if;
    if exists (select 1 from account_deletions d where d.subject_id in (r.profile_id, r.actor_id) and d.status <> 'cancelled') then return 'dropped'; end if;
    if r.match_id is not null then
      select organizer_id into org from matches where id = r.match_id for key share nowait;
      if not found then return 'dropped'; end if;
      if exists (select 1 from account_deletions d where d.subject_id = org and d.status <> 'cancelled') then return 'dropped'; end if;
      -- a request the organiser can no longer act on, or a waiting-list notice to someone no longer waiting, would
      -- mislead: the later decision (accepted, declined, left) has its own notice
      if r.kind = 'join_request' and not exists (select 1 from match_players mp where mp.match_id = r.match_id and mp.profile_id = r.actor_id and mp.status = 'pending') then
        return 'superseded';
      end if;
      if r.kind = 'match_full_waiting' and not exists (select 1 from match_players mp where mp.match_id = r.match_id and mp.profile_id = r.profile_id and mp.status = 'pending') then
        return 'superseded';
      end if;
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
  select * into b from bookings where id = r.booking_id for share nowait;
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

-- 0119's deliver_my_notices, verbatim
create or replace function deliver_my_notices() returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and exists (select 1 from notice_outbox where profile_id = auth.uid() and status = 'pending' and next_attempt_at <= now()) then
    begin
      perform deliver_pending_notices(20, auth.uid());
    exception when others then null;   -- the scheduled run delivers it; the health check shows a backlog
    end;
  end if;
end $$;
revoke all on function deliver_my_notices() from public, anon, authenticated;
