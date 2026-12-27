-- DRAFT (not staged; Paul's M8, 28 Dec): one reminder before an upcoming court booking or lesson, on the EXISTING
-- notification pipeline (notifications → push_prepare → claim_push_work → sender). Applies after the push-language draft
-- (it extends the same push_text). No second system, no elaborate schedules.
--
--   * policy: app_settings 'reminder_lead_minutes': 0 = off (as applied); 120 = about two hours before (Paul's choice)
--   * who:    the booking's player; a lesson's coach and its participants (status 'in', with an account)
--   * when:   created by reminders_tick() (the push worker calls it once a minute, before push_prepare) for activities
--             starting between 30 minutes and the lead time from now, and only if the activity existed BEFORE the
--             reminder window opened (booked 20 minutes before playing: no reminder, the person just booked it)
--   * never:  for a cancelled activity; twice for the same activity and start time (reminders_sent, unique); after the
--             activity has started; for a time that has changed (a rescheduled activity gets one for its new time,
--             the old one is withdrawn); by e-mail (marked emailed at creation, so the e-mail digest skips it)
--   * respect: the Bookings / Lessons switches (push_category), blocks and every claim check stay as they are
--   * withdrawn: a pending reminder whose activity was cancelled, moved or has started is marked read, so the claim
--             drops it ('read') and the Activity list shows it as seen
--   * text:   on the lock screen, fixed words, no time or place (D10): "You have a booking coming up." / "You have a
--             lesson coming up." (Arabic: «لديك حجز قريب.» / «لديك درس قريب.»); in the app's Activity list, the time in
--             the club's (or Beirut's) local time
create table if not exists reminders_sent (
  kind text not null check (kind in ('booking', 'lesson')),
  ref_id uuid not null,
  profile_id uuid not null,
  start_at timestamptz not null,
  notice_id uuid,
  created_at timestamptz not null default now(),
  primary key (kind, ref_id, profile_id, start_at)
);
alter table reminders_sent enable row level security;   -- no policy: nobody reads or writes it through the API
revoke all on reminders_sent from public, anon, authenticated;

-- OFF when applied ('0'): reminders start only when Paul sets the lead (120 = about two hours) after his GO
insert into app_settings (key, value) values ('reminder_lead_minutes', '0') on conflict (key) do nothing;

create or replace function push_category(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_cancelled_platform', 'booking_reminder') then 'bookings'
    when p_kind in ('join_request', 'join_accepted', 'join_declined', 'player_removed', 'player_left', 'player_joined',
                    'match_cancelled', 'match_full_waiting', 'booking_moved', 'booking_unlinked', 'court_resolved', 'court_lost') then 'games'
    -- 0157: account events; no preference of their own (they follow only the phone's permission, like the Bell)
    when p_kind in ('club_application', 'club_application_submitted', 'photo_approved', 'photo_declined',
                    'coach_application', 'coach_application_submitted') then 'account'
    -- 0159/0160/0163: lessons follow the Lessons switch; a lesson chat message follows the Messages switch
    when p_kind in ('lesson_update', 'lesson_cancelled', 'lesson_left', 'lesson_booking_unlinked', 'lesson_request', 'lesson_request_update', 'lesson_reminder') then 'lessons'
    when p_kind = 'lesson_message' then 'messages'
  end;
$$;

create or replace function push_text(p_kind text, p_grouped boolean default false) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind = 'chat' and p_grouped then 'You have new messages.'
    when p_kind = 'chat' then 'You have a new message.'
    when p_kind = 'booking_reminder' then 'You have a booking coming up.'
    when p_kind = 'lesson_reminder' then 'You have a lesson coming up.'
    when push_category(p_kind) = 'messages' then 'You have a new message.'
    when push_category(p_kind) = 'games' then 'You have a game update.'
    when push_category(p_kind) = 'bookings' then 'You have a booking update.'
    when push_category(p_kind) = 'account' then 'You have an account update.'
    when push_category(p_kind) = 'lessons' then 'You have a lesson update.'
  end;
$$;

create or replace function push_text(p_kind text, p_grouped boolean, p_lang text) returns text
language sql immutable set search_path = public as $$
  select case when p_lang = 'ar' then
    case
      when p_kind = 'chat' and p_grouped then 'لديك رسائل جديدة.'
      when p_kind = 'chat' then 'لديك رسالة جديدة.'
      when p_kind = 'booking_reminder' then 'لديك حجز قريب.'
      when p_kind = 'lesson_reminder' then 'لديك درس قريب.'
      when push_category(p_kind) = 'messages' then 'لديك رسالة جديدة.'
      when push_category(p_kind) = 'games' then 'لديك تحديث بشأن مباراتك.'
      when push_category(p_kind) = 'bookings' then 'لديك تحديث بشأن حجزك.'
      when push_category(p_kind) = 'account' then 'لديك تحديث بشأن حسابك.'
      when push_category(p_kind) = 'lessons' then 'لديك تحديث بشأن درسك.'
    end
  else push_text(p_kind, p_grouped) end;
$$;
revoke all on function push_text(text, boolean, text) from public, anon, authenticated;

-- Is p_profile still in the lesson: its coach, or a participant still 'in'?
create or replace function reminder_lesson_member(p_lesson uuid, p_coach uuid, p_profile uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coaches co where co.id = p_coach and co.profile_id = p_profile)
      or exists (select 1 from lesson_participants lp join coach_clients cc on cc.id = lp.client_id
                  where lp.lesson_id = p_lesson and lp.status = 'in' and cc.profile_id = p_profile)
$$;
revoke all on function reminder_lesson_member(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function reminders_tick() returns jsonb
language plpgsql security definer set search_path = public as $$
declare lead int; made int := 0; withdrawn int := 0; r record; nid uuid; tz text;
begin
  -- the worker only: execute is granted to push_sender and service_role alone (as push_prepare, 0124)
  if not pg_try_advisory_xact_lock(hashtext('reminders_tick')) then return jsonb_build_object('busy', true); end if;
  -- 1. withdraw: pending reminders whose activity was cancelled, moved, or has started (never sent after the start)
  with stale as (
    select s.notice_id from reminders_sent s
      left join bookings b on s.kind = 'booking' and b.id = s.ref_id
      left join lessons l on s.kind = 'lesson' and l.id = s.ref_id
     where s.notice_id is not null and s.start_at > now() - interval '1 day'
       and (s.start_at <= now()
            or (s.kind = 'booking' and (b.id is null or b.status <> 'confirmed' or b.start_at <> s.start_at))
            or (s.kind = 'lesson' and (l.id is null or l.status <> 'scheduled' or lower(l.during) <> s.start_at
                                        or not reminder_lesson_member(l.id, l.coach_id, s.profile_id))))
  )
  update notifications n set read_at = now() from stale where n.id = stale.notice_id and n.read_at is null;
  get diagnostics withdrawn = row_count;

  lead := coalesce(nullif((select value from app_settings where key = 'reminder_lead_minutes'), '')::int, 0);
  if lead <= 30 then return jsonb_build_object('created', 0, 'withdrawn', withdrawn, 'off', lead <= 0); end if;

  -- 2. bookings: the player of a confirmed app booking starting within (30 min, lead], booked before the window opened
  for r in
    select b.id, b.player_id as who, b.start_at, b.club_id, c.name as club, coalesce(c.timezone, 'Asia/Beirut') as tz
      from bookings b join clubs c on c.id = b.club_id
     where b.status = 'confirmed' and b.player_id is not null
       and b.start_at > now() + interval '30 minutes' and b.start_at <= now() + make_interval(mins => lead)
       and b.created_at <= b.start_at - make_interval(mins => lead)
       and not exists (select 1 from reminders_sent s where s.kind = 'booking' and s.ref_id = b.id and s.profile_id = b.player_id and s.start_at = b.start_at)
       and not push_account_closing(b.player_id)
       for share of b   -- a cancellation or move waits for this run; its trigger then withdraws what this run made
  loop
    insert into reminders_sent (kind, ref_id, profile_id, start_at) values ('booking', r.id, r.who, r.start_at) on conflict do nothing;
    if found then
      insert into notifications (profile_id, kind, booking_id, club_id, body, emailed_at)
      values (r.who, 'booking_reminder', r.id, r.club_id,
              'Your booking at ' || r.club || ' starts at ' || to_char(r.start_at at time zone r.tz, 'HH24:MI') || '.', now())
      returning id into nid;
      update reminders_sent set notice_id = nid where kind = 'booking' and ref_id = r.id and profile_id = r.who and start_at = r.start_at;
      made := made + 1;
    end if;
  end loop;

  -- 3. lessons: the coach and every participant with an account, for a scheduled lesson in the same window
  for r in
    select l.id, lower(l.during) as start_at, l.place_club_id, who.pid as who,
           coalesce((select c.timezone from clubs c where c.id = l.place_club_id), 'Asia/Beirut') as tz
      from lessons l
      cross join lateral (
        select co.profile_id as pid from coaches co where co.id = l.coach_id
        union
        select cc.profile_id from lesson_participants lp join coach_clients cc on cc.id = lp.client_id
         where lp.lesson_id = l.id and lp.status = 'in' and cc.profile_id is not null
      ) who
     where l.status = 'scheduled'
       and lower(l.during) > now() + interval '30 minutes' and lower(l.during) <= now() + make_interval(mins => lead)
       and l.created_at <= lower(l.during) - make_interval(mins => lead)
       and not exists (select 1 from reminders_sent s where s.kind = 'lesson' and s.ref_id = l.id and s.profile_id = who.pid and s.start_at = lower(l.during))
       and not push_account_closing(who.pid)
       for share of l
  loop
    insert into reminders_sent (kind, ref_id, profile_id, start_at) values ('lesson', r.id, r.who, r.start_at) on conflict do nothing;
    if found then
      insert into notifications (profile_id, kind, lesson_id, club_id, body, emailed_at)
      values (r.who, 'lesson_reminder', r.id, r.place_club_id,
              'Your lesson starts at ' || to_char(r.start_at at time zone r.tz, 'HH24:MI') || '.', now())
      returning id into nid;
      update reminders_sent set notice_id = nid where kind = 'lesson' and ref_id = r.id and profile_id = r.who and start_at = r.start_at;
      made := made + 1;
    end if;
  end loop;
  return jsonb_build_object('created', made, 'withdrawn', withdrawn);
end $$;
revoke all on function reminders_tick() from public, anon, authenticated;
grant execute on function reminders_tick() to service_role;
-- the push worker's role (0124): it may run this one more function, nothing else changes about its privileges
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'push_sender') then execute 'grant execute on function reminders_tick() to push_sender'; end if;
end $$;

-- Withdrawal in the same transaction as the change (review, 27 Dec night): a cancellation, a move, or a participant
-- leaving marks that activity's pending reminders read at once, so the push claim (which refuses read notices) can never
-- send one after the change committed. reminders_tick's step 1 stays as the backstop (start passed, and anything missed).
create or replace function reminders_withdraw() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'bookings' then
    if new.status is distinct from old.status or new.start_at is distinct from old.start_at then
      update notifications n set read_at = now() from reminders_sent s
       where s.kind = 'booking' and s.ref_id = new.id and s.start_at = old.start_at and n.id = s.notice_id and n.read_at is null;
    end if;
  elsif tg_table_name = 'lessons' then
    if new.status is distinct from old.status or lower(new.during) is distinct from lower(old.during) then
      update notifications n set read_at = now() from reminders_sent s
       where s.kind = 'lesson' and s.ref_id = new.id and s.start_at = lower(old.during) and n.id = s.notice_id and n.read_at is null;
    end if;
  else   -- lesson_participants: this participant's reminder for the lesson
    if new.status is distinct from old.status and new.status <> 'in' then
      update notifications n set read_at = now() from reminders_sent s, coach_clients cc
       where cc.id = new.client_id and s.kind = 'lesson' and s.ref_id = new.lesson_id and s.profile_id = cc.profile_id
         and n.id = s.notice_id and n.read_at is null;
    end if;
  end if;
  return null;
end $$;
revoke all on function reminders_withdraw() from public, anon, authenticated;
drop trigger if exists reminders_withdraw on bookings;
create trigger reminders_withdraw after update of status, start_at on bookings for each row execute function reminders_withdraw();
drop trigger if exists reminders_withdraw on lessons;
create trigger reminders_withdraw after update of status, during on lessons for each row execute function reminders_withdraw();
drop trigger if exists reminders_withdraw on lesson_participants;
create trigger reminders_withdraw after update of status on lesson_participants for each row execute function reminders_withdraw();
