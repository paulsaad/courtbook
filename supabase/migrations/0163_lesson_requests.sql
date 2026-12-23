-- 0163 (DEVELOPMENT, isolated branch dev/096-coach-requests-server; number assigned at integration; NOT for staging or
-- production until Paul decides the model): player-initiated coach booking as a request the coach confirms.
-- Spec v0.1: Player "book a coach"; Coach "accept bookings, see their schedule"; phase 4 test "a real coach sets
-- availability; Paul books a session; coach sees it". Plan: Aux's COACH-BOOKING-PLAN.md (request -> accept), with the
-- app contract of aux/096-coach-requests (lib/coach/requests.ts, server contract v2). Paul's requirements (20 Dec,
-- provisional; his product approval comes before any integration):
--   coach confirmation (no instant booking); a request expires 24 h after it is sent or when the lesson would start,
--   whichever is first; at most 3 pending requests per player and 1 pending between a player and a coach; abuse
--   prevention for repeated requests (10 sent per player per 24 h, 3 to the same coach per 24 h: slow_down);
--   individual lessons only; the player may withdraw; no online payment; overlapping confirmed lessons prevented
--   atomically (lessons_no_overlap); acceptance re-checks the request's expiry and the coach's CURRENT availability.
--
-- Safety rules kept from 0159/0160:
--   * a coach is never double-booked: the accepted lesson is inserted under lessons_no_overlap (exclusion), and the
--     request is re-checked under a row lock, so two accepts for the same time can never both succeed;
--   * a request is readable and changeable only through these functions (RLS on, no policies, no table grants);
--   * nothing is paid or booked on a court: payment stays between player and coach, as for coach-recorded lessons.

create table lesson_requests (
  id            uuid primary key default gen_random_uuid(),
  coach_id      uuid not null references coaches(id) on delete cascade,
  player_id     uuid not null references profiles(id) on delete cascade,
  offering_id   uuid references coach_offerings(id) on delete set null,
  sport         text not null,
  minutes       int not null check (minutes between 15 and 480),
  price_usd     numeric(10, 2) not null check (price_usd between 0 and 1000),
  during        tstzrange not null check (not isempty(during) and lower(during) < upper(during)),
  place_club_id uuid references clubs(id) on delete set null,
  note          text check (char_length(note) <= 300),
  status        text not null default 'pending' check (status in ('pending', 'accepted', 'declined', 'withdrawn', 'expired')),
  decline_reason text check (decline_reason in ('Not available then', 'Fully booked', 'Please message me first', 'Coach unavailable')),
  lesson_id     uuid references lessons(id) on delete set null,
  token         uuid not null,
  rev           int not null default 1,
  expires_at    timestamptz not null,
  created_at    timestamptz not null default now(),
  decided_at    timestamptz,
  constraint lesson_requests_token unique (player_id, token),
  check (status = 'accepted' or lesson_id is null)   -- only an accepted request has a lesson (it may later be deleted)
);
-- at most one pending request between a player and a coach (Paul, 20 Dec); a lapsed one is written 'expired' first
create unique index lesson_requests_one_pending on lesson_requests (player_id, coach_id) where status = 'pending';
create index lesson_requests_coach on lesson_requests (coach_id, status, lower(during));
create index lesson_requests_player on lesson_requests (player_id, status, lower(during));
alter table lesson_requests enable row level security;   -- no policies: functions only
revoke all on lesson_requests from public, anon, authenticated;

-- a notice can name the request it is about (declined, withdrawn, received)
alter table notifications add column if not exists lesson_request_id uuid references lesson_requests(id) on delete cascade;

-- the request's real state: a pending request past its expiry is expired, whether or not a tick has written it yet
create function lesson_request_status(r lesson_requests) returns text
language sql stable set search_path = public as $$
  select case when r.status = 'pending' and (r.expires_at <= now() or lower(r.during) <= now()) then 'expired' else r.status end;
$$;
revoke all on function lesson_request_status(lesson_requests) from public, anon, authenticated;

-- ------------------------------------------------------------------ availability
-- What the coach offers (Lebanon time): weekly hours (personal, and at p_club when given) and extra hours, minus days and
-- ranges off. Internal: no caller check, never granted; the functions below call it after their own checks.
create function coach_offered_windows(p_coach uuid, p_club uuid, p_from date, p_days int) returns tstzmultirange
language sql stable security definer set search_path = public as $$
  with days as (select (p_from + i)::date as d from generate_series(0, least(greatest(coalesce(p_days, 1), 1), 28) - 1) i),
  off_days as (
    select x.date as d from availability_exceptions x
     where x.coach_id = p_coach and (x.club_id is null or x.club_id = p_club) and not x.available and x.start_time is null
  ),
  win as (
    select tstzrange((d.d + r.start_time) at time zone 'Asia/Beirut', (d.d + r.end_time) at time zone 'Asia/Beirut', '[)') w
      from days d join availability_rules r on r.coach_id = p_coach and (r.club_id is null or r.club_id = p_club)
                                             and r.weekday = extract(isodow from d.d)::int - 1
     where d.d not in (select d from off_days)
    union all
    select tstzrange((x.date + x.start_time) at time zone 'Asia/Beirut', (x.date + x.end_time) at time zone 'Asia/Beirut', '[)')
      from availability_exceptions x join days d on d.d = x.date
     where x.coach_id = p_coach and (x.club_id is null or x.club_id = p_club) and x.available and x.start_time is not null
       and x.date not in (select d from off_days)
  ),
  off_ranges as (
    select tstzrange((x.date + x.start_time) at time zone 'Asia/Beirut', (x.date + x.end_time) at time zone 'Asia/Beirut', '[)') b
      from availability_exceptions x join days d on d.d = x.date
     where x.coach_id = p_coach and (x.club_id is null or x.club_id = p_club) and not x.available and x.start_time is not null
  )
  select coalesce((select range_agg(w) from win where not isempty(w)), '{}'::tstzmultirange)
       - coalesce((select range_agg(b) from off_ranges where not isempty(b)), '{}'::tstzmultirange);
$$;
revoke all on function coach_offered_windows(uuid, uuid, date, int) from public, anon, authenticated;

-- The coach's free windows: offered, minus every non-cancelled lesson, minus the past. Pending requests do not block:
-- the coach chooses. Readable by a signed-in user who may see the coach (0159 coach_visible_to_me) and by the coach.
create function coach_free_times(p_coach uuid, p_club uuid, p_from date, p_days int)
returns table (starts_at timestamptz, ends_at timestamptz)
language sql stable security definer set search_path = public as $$
  with ok as (
    select auth.uid() is not null and (
      (coach_visible_to_me(p_coach) and coach_can_work(p_coach))
      or exists (select 1 from coaches c where c.id = p_coach and c.profile_id = auth.uid())) as ok
  ),
  busy as (
    select range_agg(b) m from (
      select l.during b from lessons l where l.coach_id = p_coach and l.status <> 'cancelled'
      union all select tstzrange(null, now(), '[)')) x
  ),
  free as (select coach_offered_windows(p_coach, p_club, p_from, p_days) - coalesce((select m from busy), '{}'::tstzmultirange) as m)
  select lower(r), upper(r) from free, unnest(free.m) r, ok where ok.ok order by 1;
$$;
revoke all on function coach_free_times(uuid, uuid, date, int) from public, anon;
grant execute on function coach_free_times(uuid, uuid, date, int) to authenticated;

-- ------------------------------------------------------------------ the player asks
create function request_lesson(p_coach uuid, p_offering uuid, p_start timestamptz, p_place_club uuid, p_note text, p_token uuid)
returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c coaches%rowtype; o coach_offerings%rowtype; r tstzrange; prev lesson_requests%rowtype;
        rid uuid; who text; v_note text := nullif(btrim(coalesce(p_note, '')), ''); day date; cn text;
begin
  if me is null then raise exception 'forbidden'; end if;
  if p_token is null then raise exception 'token_required'; end if;
  -- One player's sends are serialized under their own lock, taken FIRST: the same attempt arriving twice at once (double
  -- tap, a retry racing a slow first try) then finds the first one's request instead of being refused by the limits
  -- below (CR-1), and two different sends cannot both pass the limits.
  perform pg_advisory_xact_lock(hashtextextended('matchslot:lesson-request:' || me::text, 0));
  -- the same attempt again (double tap, retry after a lost answer) is the same request
  select * into prev from lesson_requests where player_id = me and token = p_token;
  if found then
    if prev.coach_id = p_coach and prev.offering_id is not distinct from p_offering and lower(prev.during) = p_start then return prev.id; end if;
    raise exception 'request_duplicate';
  end if;
  if exists (select 1 from account_suspensions s where s.profile_id = me) then raise exception 'account_suspended'; end if;
  if club_powers_barred(me) then raise exception 'forbidden'; end if;
  if not exists (select 1 from profiles where id = me and age_confirmed_at is not null) then raise exception 'age_not_confirmed'; end if;
  if not exists (select 1 from profiles where id = me and rules_accepted_at is not null) then raise exception 'rules_not_accepted'; end if;
  select * into c from coaches where id = p_coach;
  if not found then raise exception 'not_found'; end if;
  if c.profile_id = me then raise exception 'own_coach'; end if;
  if not (coach_visible_to_me(p_coach) and coach_can_work(p_coach)) then raise exception 'coach_not_listed'; end if;
  if players_blocked(c.profile_id, me) then raise exception 'blocked'; end if;
  select * into o from coach_offerings where id = p_offering and coach_id = p_coach and active;
  if not found then raise exception 'not_found'; end if;
  if o.kind <> 'individual' then raise exception 'group_not_requestable'; end if;   -- individual lessons only (Paul)
  if p_start is null or p_start <= now() + interval '30 minutes' or p_start > now() + interval '28 days' then raise exception 'request_in_past'; end if;
  if char_length(coalesce(v_note, '')) > 300 then raise exception 'bad_note'; end if;
  if p_place_club is not null and not exists (select 1 from coach_clubs cc where cc.coach_id = p_coach and cc.club_id = p_place_club and cc.status = 'approved')
  then raise exception 'not_found'; end if;
  r := tstzrange(p_start, p_start + make_interval(mins => o.minutes), '[)');
  day := (p_start at time zone 'Asia/Beirut')::date;
  -- (the player's lock is held since the start: the limits below are counted under it)
  update lesson_requests set status = 'expired', rev = rev + 1 where player_id = me and status = 'pending' and (expires_at <= now() or lower(during) <= now());
  -- abuse prevention for repeated requests: every request sent counts, whatever happened to it since (withdrawn too)
  if (select count(*) from lesson_requests x where x.player_id = me and x.created_at > now() - interval '24 hours') >= 10
     or (select count(*) from lesson_requests x where x.player_id = me and x.coach_id = p_coach and x.created_at > now() - interval '24 hours') >= 3
  then raise exception 'slow_down'; end if;
  if exists (select 1 from lesson_requests x where x.player_id = me and x.coach_id = p_coach and x.status = 'pending') then raise exception 'request_limit_coach'; end if;
  if (select count(*) from lesson_requests x where x.player_id = me and x.status = 'pending') >= 3 then raise exception 'request_limit'; end if;
  -- the time must be one the coach offers and has free now (re-checked again when the coach accepts)
  if not exists (select 1 from coach_free_times(p_coach, p_place_club, day, 1) f where tstzrange(f.starts_at, f.ends_at, '[)') @> r)
  then raise exception 'coach_time_taken'; end if;
  -- CR-3 (Paul, 21 Dec): a time the player already has a confirmed lesson at is refused here, early and in the player's
  -- words. Only a courtesy: the guarantee is lesson_participants_player_no_overlap at acceptance (below).
  if exists (select 1 from lesson_participants lp where lp.player_id = me and lp.player_during && r) then raise exception 'player_time_taken'; end if;
  insert into lesson_requests (coach_id, player_id, offering_id, sport, minutes, price_usd, during, place_club_id, note, token, expires_at)
  values (p_coach, me, o.id, o.sport, o.minutes, o.price_usd, r, p_place_club, v_note, p_token, least(now() + interval '24 hours', p_start))
  returning lesson_requests.id into rid;
  select p.name into who from profiles p where p.id = me;
  insert into notifications (profile_id, kind, body, actor_id, lesson_request_id)
  values (c.profile_id, 'lesson_request', 'Lesson request from ' || coalesce(who, 'a player') || ': ' || lesson_when(r), me, rid);
  return rid;
exception when unique_violation then
  -- only reachable if the lock above were bypassed: the database's own unique rules still decide, with the right word
  get stacked diagnostics cn = constraint_name;
  if cn = 'lesson_requests_token' then
    select * into prev from lesson_requests where player_id = me and token = p_token;
    if found and prev.coach_id = p_coach and prev.offering_id is not distinct from p_offering and lower(prev.during) = p_start then return prev.id; end if;
    raise exception 'request_duplicate';
  end if;
  raise exception 'request_limit_coach';
end $$;
revoke all on function request_lesson(uuid, uuid, timestamptz, uuid, text, uuid) from public, anon;
grant execute on function request_lesson(uuid, uuid, timestamptz, uuid, text, uuid) to authenticated;

-- ------------------------------------------------------------------ the player withdraws
create function withdraw_lesson_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q lesson_requests%rowtype; cp uuid; who text;
begin
  if auth.uid() is null then raise exception 'forbidden'; end if;
  select * into q from lesson_requests where id = p_request and player_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  -- past its expiry it is already expired (a refusal cannot write that: the tick and the next request do)
  if lesson_request_status(q) = 'expired' and q.status = 'pending' then raise exception 'request_expired'; end if;
  if q.status <> 'pending' then raise exception 'request_not_pending'; end if;
  update lesson_requests set status = 'withdrawn', decided_at = now(), rev = rev + 1 where id = q.id;
  select c.profile_id into cp from coaches c where c.id = q.coach_id;
  select p.name into who from profiles p where p.id = q.player_id;
  insert into notifications (profile_id, kind, body, actor_id, lesson_request_id)
  values (cp, 'lesson_request', coalesce(who, 'A player') || ' withdrew a lesson request: ' || lesson_when(q.during), q.player_id, q.id);
end $$;
revoke all on function withdraw_lesson_request(uuid) from public, anon;
grant execute on function withdraw_lesson_request(uuid) to authenticated;

-- ------------------------------------------------------------------ the coach decides
-- Accept: one transaction. The request row is locked (an accept, a withdrawal and an expiry are serialized); the
-- request's expiry, the lesson's start and the coach's CURRENT availability are checked again; the player becomes (or
-- is) the coach's client; the lesson is inserted under the coach's exclusion constraint (lessons_no_overlap: no two
-- non-cancelled lessons of one coach overlap, whatever their lengths); the participant gets the request's price; the
-- player is told.
create function decide_lesson_request(p_request uuid, p_accept boolean, p_reason text, p_rev int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); q lesson_requests%rowtype; cl uuid; lid uuid; pname text; cname text;
begin
  if me is null then raise exception 'not_a_coach'; end if;
  if not coach_can_work(me) then raise exception 'forbidden'; end if;
  if p_accept is null then raise exception 'bad_input'; end if;
  select * into q from lesson_requests where id = p_request and coach_id = me for update;
  if not found then raise exception 'not_found'; end if;
  -- expiry re-checked under the lock: 24 h after sending, or the lesson's start, whichever came first
  if q.status = 'pending' and (q.expires_at <= now() or lower(q.during) <= now()) then raise exception 'request_expired'; end if;
  if q.status <> 'pending' then raise exception 'request_not_pending'; end if;
  if p_rev is distinct from q.rev then raise exception 'stale_request'; end if;
  select p.name into cname from coaches c join profiles p on p.id = c.profile_id where c.id = me;
  if not p_accept then
    if p_reason is null or p_reason not in ('Not available then', 'Fully booked', 'Please message me first') then raise exception 'bad_reason'; end if;
    update lesson_requests set status = 'declined', decline_reason = p_reason, decided_at = now(), rev = rev + 1 where id = q.id;
    insert into notifications (profile_id, kind, body, lesson_request_id)
    values (q.player_id, 'lesson_request_update', coalesce(cname, 'The coach') || ' declined your lesson request for ' || lesson_when(q.during) || ': ' || p_reason, q.id);
    return null;
  end if;
  if club_powers_barred(q.player_id) then raise exception 'not_found'; end if;
  if exists (select 1 from coaches c where c.id = me and players_blocked(c.profile_id, q.player_id)) then raise exception 'blocked'; end if;
  -- the coach's hours or days off may have changed since the request: the time must still be offered now
  if not (coach_offered_windows(me, q.place_club_id, (lower(q.during) at time zone 'Asia/Beirut')::date, 1) @> q.during)
  then raise exception 'availability_changed'; end if;
  -- the player as the coach's client: the existing link, brought back if archived, or a new one
  select p.name into pname from profiles p where p.id = q.player_id;
  insert into coach_clients (coach_id, profile_id, name) values (me, q.player_id, left(coalesce(nullif(btrim(pname), ''), 'Player'), 80))
  on conflict (coach_id, profile_id) do update set archived_at = null
  returning id into cl;
  begin
    insert into lessons (coach_id, kind, sport, during, capacity, place_club_id, note, source)
    values (me, 'individual', q.sport, q.during, 1, q.place_club_id, q.note, 'player')
    returning id into lid;
  exception when exclusion_violation then raise exception 'lesson_overlap';
  end;
  insert into lesson_participants (lesson_id, client_id, price_usd) values (lid, cl, q.price_usd);
  update lesson_requests set status = 'accepted', lesson_id = lid, decided_at = now(), rev = rev + 1 where id = q.id;
  perform lesson_notify(lid, 'lesson_update', 'Lesson request accepted by ' || coalesce(cname, 'your coach') || ': ' || lesson_when(q.during));
  return lid;
end $$;
revoke all on function decide_lesson_request(uuid, boolean, text, int) from public, anon;
grant execute on function decide_lesson_request(uuid, boolean, text, int) to authenticated;

-- ------------------------------------------------------------------ both sides read
create function my_lesson_requests()
returns table (id uuid, role text, coach_id uuid, coach_name text, player_name text, sport text, minutes int, price_usd numeric,
               starts_at timestamptz, place text, note text, status text, decline_reason text, lesson_id uuid, rev int, expires_at timestamptz)
language sql stable security definer set search_path = public as $$
  select q.id, case when q.player_id = auth.uid() then 'player' else 'coach' end, q.coach_id, cp.name, pp.name, q.sport, q.minutes, q.price_usd,
         lower(q.during), k.name, q.note, lesson_request_status(q), q.decline_reason, q.lesson_id, q.rev, q.expires_at
    from lesson_requests q
    join coaches c on c.id = q.coach_id
    left join profiles cp on cp.id = c.profile_id
    left join profiles pp on pp.id = q.player_id
    left join clubs k on k.id = q.place_club_id
   where auth.uid() is not null
     and (q.player_id = auth.uid() or c.profile_id = auth.uid())
     and (q.status = 'pending' or q.created_at > now() - interval '30 days')
   order by lower(q.during)
   limit 200;
$$;
revoke all on function my_lesson_requests() from public, anon;
grant execute on function my_lesson_requests() to authenticated;

-- ------------------------------------------------------------------ expiry (for a scheduled tick; service role only)
create function expire_lesson_requests(p_limit int default 500) returns int
language plpgsql security definer set search_path = public as $$
declare n int := 0; q record;
begin
  for q in select * from lesson_requests where status = 'pending' and (expires_at <= now() or lower(during) <= now()) order by expires_at limit p_limit for update skip locked loop
    update lesson_requests set status = 'expired', rev = rev + 1 where id = q.id;
    insert into notifications (profile_id, kind, body, lesson_request_id)
    values (q.player_id, 'lesson_request_update', 'Your lesson request for ' || lesson_when(q.during) || ' had no answer in time.', q.id);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke all on function expire_lesson_requests(int) from public, anon, authenticated;

-- ------------------------------------------------------------------ an account that closes, is suspended or a coach blocked
create function lesson_requests_close(p_profile uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update lesson_requests set status = 'withdrawn', decided_at = now(), rev = rev + 1 where player_id = p_profile and status = 'pending';
  update lesson_requests q set status = 'declined', decline_reason = 'Coach unavailable', decided_at = now(), rev = rev + 1
   where q.status = 'pending' and q.coach_id in (select c.id from coaches c where c.profile_id = p_profile);
end $$;
revoke all on function lesson_requests_close(uuid) from public, anon, authenticated;

create function lesson_requests_on_account_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'account_deletions' then
    if new.status in ('requested', 'closing') then perform lesson_requests_close(new.subject_id); end if;
  elsif tg_table_name = 'account_suspensions' then
    perform lesson_requests_close(new.profile_id);
  elsif tg_table_name = 'coaches' then
    if new.blocked_at is not null and old.blocked_at is null then perform lesson_requests_close(new.profile_id); end if;
  end if;
  return new;
end $$;
revoke all on function lesson_requests_on_account_event() from public, anon, authenticated;
create trigger lesson_requests_on_deletion after insert or update of status on account_deletions
  for each row execute function lesson_requests_on_account_event();
create trigger lesson_requests_on_suspension after insert on account_suspensions
  for each row execute function lesson_requests_on_account_event();
create trigger lesson_requests_on_coach_block after update of blocked_at on coaches
  for each row execute function lesson_requests_on_account_event();

-- ------------------------------------------------------------------ push: the two new notice kinds follow the Lessons switch
create or replace function push_category(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_cancelled_platform') then 'bookings'
    when p_kind in ('join_request', 'join_accepted', 'join_declined', 'player_removed', 'player_left', 'player_joined',
                    'match_cancelled', 'match_full_waiting', 'booking_moved', 'booking_unlinked', 'court_resolved', 'court_lost') then 'games'
    -- 0157: account events; no preference of their own (they follow only the phone's permission, like the Bell)
    when p_kind in ('club_application', 'club_application_submitted', 'photo_approved', 'photo_declined',
                    'coach_application', 'coach_application_submitted') then 'account'
    -- 0159/0160: lessons follow the Lessons switch; a lesson chat message follows the Messages switch
    -- 0163: lesson requests (received, withdrawn, declined, expired) follow the Lessons switch too
    when p_kind in ('lesson_update', 'lesson_cancelled', 'lesson_left', 'lesson_booking_unlinked', 'lesson_request', 'lesson_request_update') then 'lessons'
    when p_kind = 'lesson_message' then 'messages'
  end;
$$;
revoke all on function push_category(text) from public, anon, authenticated;

-- ------------------------------------------------------------------ CR-3: one player, never two lessons at once
-- Paul, 21 Dec: no overlapping CONFIRMED lessons for the same player, whatever the coaches (a coach's own lessons are
-- already kept apart by lessons_no_overlap). Waiting requests with different coaches stay allowed; back-to-back lessons
-- stay allowed ([) ranges); a cancelled lesson, a participant who left or was removed, and a client not linked to an
-- account occupy nobody's time.
-- How: each participation that occupies a player's time carries that player and the lesson's time (player_id,
-- player_during), kept by triggers from the participation, its lesson and its client; an EXCLUSION CONSTRAINT on them is
-- the guarantee (it holds for concurrent transactions and for every path: an accepted request, a coach-made lesson, an
-- added or reinstated participant, a moved or restored lesson, a newly linked client). Before writing, the trigger takes
-- the player's own transaction lock and checks, so a conflict is refused with a word (client_time_taken) instead of the
-- constraint's error; two coaches accepting at the same moment are serialized on that lock and the second is refused.
-- A refusal is an exception: the whole call rolls back (no lesson, no participant, no request change, no notice, no
-- money row).
alter table lesson_participants add column if not exists player_id uuid;
alter table lesson_participants add column if not exists player_during tstzrange;

create or replace function lesson_participants_occupancy() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid; span tstzrange; st text;
begin
  select c.profile_id into who from coach_clients c where c.id = new.client_id;
  select l.during, l.status into span, st from lessons l where l.id = new.lesson_id;
  if new.status = 'in' and st = 'scheduled' and who is not null then
    new.player_id := who; new.player_during := span;
    perform pg_advisory_xact_lock(hashtextextended('matchslot:player-lessons:' || who::text, 0));
    if exists (select 1 from lesson_participants lp
                where lp.player_id = who and lp.player_during && span and lp.id is distinct from new.id)
    then raise exception 'client_time_taken'; end if;
  else
    new.player_id := null; new.player_during := null;
  end if;
  return new;
end $$;
revoke all on function lesson_participants_occupancy() from public, anon, authenticated;
drop trigger if exists lesson_participants_occupancy on lesson_participants;
create trigger lesson_participants_occupancy before insert or update on lesson_participants
  for each row execute function lesson_participants_occupancy();

-- a lesson's time or status changed, or a client was linked to (or unlinked from) an account: recompute its rows
-- Lock order (Paul, 21 Dec: minimise deadlocks): the players of all affected rows are locked here first, in ascending
-- id order, before any row is touched; the row trigger then re-takes locks it already holds (transaction advisory locks
-- stack), so two concurrent moves of group lessons sharing players lock them in the same order. A deadlock that still
-- happens (e.g. two coach-made lessons listing shared players in opposite orders) makes one call fail whole; the apps
-- word it as a retry.
-- A newly linked client (accept_coach_client_link) whose lessons with that coach overlap the player's other lessons:
-- refused in the PLAYER's words (link_time_taken); the whole link call rolls back.
create or replace function lessons_occupancy_refresh() returns trigger
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  if tg_table_name = 'lessons' then
    for who in
      select distinct c.profile_id from lesson_participants lp join coach_clients c on c.id = lp.client_id
       where lp.lesson_id = new.id and c.profile_id is not null order by 1
    loop
      perform pg_advisory_xact_lock(hashtextextended('matchslot:player-lessons:' || who::text, 0));
    end loop;
    update lesson_participants set player_during = player_during where lesson_id = new.id;
  else
    begin
      update lesson_participants set player_during = player_during where client_id = new.id;
    exception when raise_exception then
      if sqlerrm = 'client_time_taken' then raise exception 'link_time_taken'; end if;
      raise;
    end;
  end if;
  return null;
end $$;
revoke all on function lessons_occupancy_refresh() from public, anon, authenticated;
drop trigger if exists lessons_occupancy_refresh on lessons;
create trigger lessons_occupancy_refresh after update of during, status on lessons
  for each row when (old.during is distinct from new.during or old.status is distinct from new.status)
  execute function lessons_occupancy_refresh();
drop trigger if exists coach_clients_occupancy_refresh on coach_clients;
create trigger coach_clients_occupancy_refresh after update of profile_id on coach_clients
  for each row when (old.profile_id is distinct from new.profile_id)
  execute function lessons_occupancy_refresh();

-- the linked players of these clients, locked in ascending id order (the same lock the participant trigger takes)
create or replace function lesson_lock_players(p_clients uuid[]) returns void
language plpgsql security definer set search_path = public as $$
declare who uuid;
begin
  for who in select distinct c.profile_id from coach_clients c where c.id = any(coalesce(p_clients, '{}')) and c.profile_id is not null order by 1
  loop
    perform pg_advisory_xact_lock(hashtextextended('matchslot:player-lessons:' || who::text, 0));
  end loop;
end $$;
revoke all on function lesson_lock_players(uuid[]) from public, anon, authenticated;

-- create_lesson as in 0159, with the ordered player locks before any write (body otherwise unchanged)
create or replace function create_lesson(p_kind text, p_sport text, p_start timestamptz, p_minutes int, p_capacity int,
                                         p_place_club uuid, p_place_text text, p_booking uuid, p_clients uuid[], p_price numeric,
                                         p_note text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); r tstzrange; lid uuid; cap int; who text;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  if p_start is null or p_start < now() then raise exception 'lesson_in_past'; end if;
  if p_minutes is null or p_minutes < 15 or p_minutes > 480 then raise exception 'bad_lesson_length'; end if;
  if p_price is null or p_price < 0 or p_price > 1000 then raise exception 'bad_price'; end if;
  if not exists (select 1 from sports where code = p_sport and active) then raise exception 'coach_sport_unknown'; end if;
  r := tstzrange(p_start, p_start + make_interval(mins => p_minutes), '[)');
  cap := case when p_kind = 'individual' then 1 else coalesce(p_capacity, 0) end;
  if cardinality(coalesce(p_clients, '{}')) > cap then raise exception 'lesson_full'; end if;
  -- WS2: the booking row is locked first, so a cancellation either commits before (and the check below sees it) or
  -- waits for this lesson to commit (and its trigger then unlinks it)
  if p_booking is not null then perform 1 from bookings where id = p_booking for share; end if;
  if not lesson_booking_ok(me, p_booking, r) then raise exception 'lesson_booking_invalid'; end if;
  if p_place_club is not null and not exists (select 1 from clubs where id = p_place_club) then raise exception 'not_found'; end if;
  if exists (select 1 from unnest(coalesce(p_clients, '{}')) x where not exists (select 1 from coach_clients c where c.id = x and c.coach_id = me and c.archived_at is null))
  then raise exception 'not_found'; end if;
  -- CR-3 lock order (Main, 21 Dec): the players of every listed client are locked FIRST, in ascending id order, before
  -- any row is written; the participant trigger then re-takes locks it already holds. Two coach-made lessons listing
  -- shared players in opposite orders can no longer deadlock.
  perform lesson_lock_players(p_clients);
  begin
    insert into lessons (coach_id, kind, sport, during, capacity, place_club_id, place_text, booking_id, note)
    values (me, p_kind, p_sport, r, cap, p_place_club, nullif(btrim(coalesce(p_place_text, '')), ''), p_booking, nullif(btrim(coalesce(p_note, '')), ''))
    returning id into lid;
  exception when exclusion_violation then raise exception 'lesson_overlap';
  end;
  insert into lesson_participants (lesson_id, client_id, price_usd) select lid, x, round(p_price, 2) from unnest(coalesce(p_clients, '{}')) x;
  select p.name into who from coaches c join profiles p on p.id = c.profile_id where c.id = me;
  perform lesson_notify(lid, 'lesson_update', 'New lesson with ' || coalesce(who, 'your coach') || ': ' || lesson_when(r));
  return lid;
exception when check_violation then raise exception 'bad_lesson';
end $$;

-- fill the columns for existing rows, then refuse to go on if existing data already has a player in two lessons at once
-- (the constraint could not be created; the rows are named so they can be resolved first)
alter table lesson_participants disable trigger lesson_participants_occupancy;
update lesson_participants lp set
  player_id = case when lp.status = 'in' and l.status = 'scheduled' then c.profile_id end,
  player_during = case when lp.status = 'in' and l.status = 'scheduled' and c.profile_id is not null then l.during end
  from lessons l, coach_clients c where l.id = lp.lesson_id and c.id = lp.client_id;
alter table lesson_participants enable trigger lesson_participants_occupancy;
do $$
declare n int;
begin
  select count(*) into n from lesson_participants a join lesson_participants b
    on a.player_id = b.player_id and a.id < b.id and a.player_during && b.player_during;
  if n > 0 then raise exception '0163 CR-3: % pair(s) of overlapping lessons for one player already exist; resolve them first', n; end if;
end $$;
alter table lesson_participants drop constraint if exists lesson_participants_player_no_overlap;
alter table lesson_participants add constraint lesson_participants_player_no_overlap
  exclude using gist (player_id with =, player_during with &&) where (player_id is not null);

-- ------------------------------------------------------------------ the expiry tick (where the platform has pg_cron)
-- Every 10 minutes: pending requests past their expiry are written 'expired' and the player is told. Reads never wait
-- for it (lesson_request_status already answers 'expired'); it only writes the state and sends the notice.
do $$
begin
  begin
    if exists (select 1 from pg_extension where extname = 'pg_cron') then
      if exists (select 1 from cron.job where jobname = 'matchslot-lesson-requests-expire') then
        perform cron.unschedule('matchslot-lesson-requests-expire');
      end if;
      perform cron.schedule('matchslot-lesson-requests-expire', '*/10 * * * *', 'select public.expire_lesson_requests()');
    else
      raise notice '0163: pg_cron is not installed here: the lesson-request expiry tick is not scheduled (local or test database)';
    end if;
  exception when others then
    raise notice '0163: the lesson-request expiry tick could not be scheduled (%): nothing else is affected', sqlstate;
  end;
end $$;
