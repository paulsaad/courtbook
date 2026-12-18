-- 0160 — coaching completion (Main, 18 Dec; Paul's WS1–WS2; Aux's contract §7.2–§7.6). DRAFT stage s12 (0159, 0160,
-- 0161 hardening): prepared on an isolated branch, never applied.
--   A. lesson chat: one chat per lesson (the coach and its current participants); blocked-term filter, rules accepted,
--      rate limit, read state and unread counts; one Bell row per lesson chat and reader (updated, never piled up),
--      push "You have a new message." (category messages); blocked authors hidden from the blocker; report a message
--      (report_content kind 'lesson_message'); an administrator can hide one
--   B. a Lessons push preference (push_settings.lessons; set_push_preferences with four switches and
--      push_preferences_all to read them; the three-switch versions keep working for the installed app)
--   C. coaching e-mails: a new coach application to MatchSlot, the decision to the applicant (admin_notifications kinds
--      coach_application_submitted / coach_application_decision, with an immutable snapshot); claim_coach_emails
--   D. lifecycle: a coach blocked, suspended or closing their account has every future lesson cancelled and each
--      participant told; a participant suspended or closing leaves their future lessons and the coach is told; a linked
--      client whose account is deleted becomes "Former client" (no name, phone or notes)
--   E. discovery: coach_search (sport, level, area, price, name) over independent and club coaches, one row per coach;
--      coach_public_profile (offerings, qualifications, weekly hours, clubs, town); report_content's coach rule now
--      includes independent coaches
--   F. profile photos: the coach and the participants of a lesson (not cancelled, until 30 days after it ends) see each
--      other's photos, as co-players of a game do; a listed coach's photo is part of their public coach profile (any
--      signed-in player who is not blocked sees it); lesson_photo_versions gives a lesson's visible photos
-- No BEGIN or COMMIT of its own (applied with psql -1).

-- ------------------------------------------------------------------ A. lesson chat
create table if not exists lesson_messages (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  author uuid references profiles(id) on delete set null,
  body text not null check (char_length(body) between 1 and 1000),
  created_at timestamptz not null default now(),
  hidden_at timestamptz,
  hidden_by uuid references profiles(id) on delete set null,
  seq bigint generated always as identity
);
create index if not exists lesson_messages_lesson_seq on lesson_messages (lesson_id, seq);
create table if not exists lesson_chat_reads (
  lesson_id uuid not null references lessons(id) on delete cascade,
  profile_id uuid not null references profiles(id) on delete cascade,
  last_seq bigint not null default 0,
  primary key (lesson_id, profile_id)
);
alter table lesson_messages enable row level security;
alter table lesson_chat_reads enable row level security;
revoke all on lesson_messages, lesson_chat_reads from anon, authenticated;   -- functions only

-- who is in a lesson's chat: the coach and the participants still in it (linked accounts)
create or replace function lesson_chat_members(p_lesson uuid) returns table (profile_id uuid, is_coach boolean)
language sql stable security definer set search_path = public as $$
  select c.profile_id, true from lessons l join coaches c on c.id = l.coach_id where l.id = p_lesson
  union
  select k.profile_id, false from lesson_participants lp join coach_clients k on k.id = lp.client_id
   where lp.lesson_id = p_lesson and lp.status = 'in' and k.profile_id is not null;
$$;
revoke all on function lesson_chat_members(uuid) from public, anon, authenticated;

create or replace function lesson_chat_open(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from lessons l where l.id = p_lesson and l.status = 'scheduled' and upper(l.during) > now() - interval '7 days');
$$;
revoke all on function lesson_chat_open(uuid) from public, anon, authenticated;

create or replace function lesson_chat_send(p_lesson uuid, p_body text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); b text := btrim(coalesce(p_body, '')); mid uuid; coach_member boolean; s bigint; r record;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select m.is_coach into coach_member from lesson_chat_members(p_lesson) m where m.profile_id = me;
  if not found then raise exception 'not_found'; end if;
  if coach_member and not coach_can_work(my_coach_id()) then raise exception 'not_a_coach'; end if;
  if club_powers_barred(me) then raise exception 'account_suspended'; end if;
  if not lesson_chat_open(p_lesson) then raise exception 'chat_closed'; end if;
  if not exists (select 1 from profiles where id = me and rules_accepted_at is not null) then raise exception 'rules_not_accepted'; end if;
  if char_length(b) = 0 or char_length(b) > 1000 then raise exception 'bad_message'; end if;
  if message_has_blocked_term(b) then raise exception 'message_not_allowed'; end if;
  perform pg_advisory_xact_lock(hashtextextended('matchslot:lessonchat:' || p_lesson::text || ':' || me::text, 0));
  if (select count(*) from lesson_messages where lesson_id = p_lesson and author = me and created_at > now() - interval '10 minutes') >= 30 then
    raise exception 'slow_down';
  end if;
  insert into lesson_messages (lesson_id, author, body) values (p_lesson, me, b) returning id, seq into mid, s;
  insert into lesson_chat_reads (lesson_id, profile_id, last_seq) values (p_lesson, me, s)
  on conflict (lesson_id, profile_id) do update set last_seq = greatest(lesson_chat_reads.last_seq, excluded.last_seq);
  -- one Bell row per reader and lesson chat: an unread one is brought forward (a new revision re-alerts, collapsed on
  -- the phone); otherwise a new row. Never the author, never someone who blocked the author (or was blocked).
  for r in select m.profile_id from lesson_chat_members(p_lesson) m where m.profile_id <> me and not players_blocked(m.profile_id, me) loop
    update notifications set rev = rev + 1, created_at = now(), actor_id = me
     where profile_id = r.profile_id and kind = 'lesson_message' and lesson_id = p_lesson and read_at is null;
    if not found then
      insert into notifications (profile_id, kind, body, lesson_id, actor_id, text_free)
      values (r.profile_id, 'lesson_message', 'New message in your lesson chat', p_lesson, me, true);
    end if;
  end loop;
  return mid;
end $$;

-- the chat, oldest first after p_after (seq); never hidden messages, never those of an author the reader blocked
create or replace function lesson_chat_messages(p_lesson uuid, p_after bigint default 0, p_limit int default 100)
returns table (id uuid, seq bigint, author_id uuid, author_name text, mine boolean, from_coach boolean, body text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select m.id, m.seq, m.author, coalesce(p.name, 'Former member'), m.author = auth.uid(),
         exists (select 1 from lessons l join coaches c on c.id = l.coach_id where l.id = m.lesson_id and c.profile_id = m.author),
         m.body, m.created_at
    from lesson_messages m left join profiles p on p.id = m.author
   where m.lesson_id = p_lesson and m.seq > coalesce(p_after, 0) and m.hidden_at is null
     and exists (select 1 from lesson_chat_members(p_lesson) x where x.profile_id = auth.uid())
     and (m.author is null or m.author = auth.uid() or not players_blocked(auth.uid(), m.author))
   order by m.seq limit least(greatest(coalesce(p_limit, 100), 1), 200);
$$;

create or replace function lesson_chat_read(p_lesson uuid, p_seq bigint) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from lesson_chat_members(p_lesson) m where m.profile_id = me) then raise exception 'not_found'; end if;
  insert into lesson_chat_reads (lesson_id, profile_id, last_seq)
  values (p_lesson, me, least(coalesce(p_seq, 0), coalesce((select max(seq) from lesson_messages where lesson_id = p_lesson), 0)))
  on conflict (lesson_id, profile_id) do update set last_seq = greatest(lesson_chat_reads.last_seq, excluded.last_seq);
  -- everything read: the chat's Bell row is read too
  if not exists (select 1 from lesson_messages m where m.lesson_id = p_lesson and m.hidden_at is null and m.author is distinct from me
                   and m.seq > (select last_seq from lesson_chat_reads where lesson_id = p_lesson and profile_id = me)) then
    update notifications set read_at = now() where profile_id = me and kind = 'lesson_message' and lesson_id = p_lesson and read_at is null;
  end if;
end $$;

-- the reader's lesson chats with their unread counts (the Messages list labels them "Lesson")
create or replace function my_lesson_chats() returns table (lesson_id uuid, starts_at timestamptz, sport text, coach_name text, am_coach boolean,
  last_at timestamptz, last_body text, unread int, open boolean)
language sql stable security definer set search_path = public as $$
  with mine as (
    select l.id, true am_coach from lessons l join coaches c on c.id = l.coach_id where c.profile_id = auth.uid()
    union
    select lp.lesson_id, false from lesson_participants lp join coach_clients k on k.id = lp.client_id where k.profile_id = auth.uid() and lp.status = 'in')
  select l.id, lower(l.during), l.sport, p.name, mine.am_coach,
         (select max(m.created_at) from lesson_messages m where m.lesson_id = l.id and m.hidden_at is null),
         (select left(m.body, 120) from lesson_messages m where m.lesson_id = l.id and m.hidden_at is null
             and (m.author = auth.uid() or not players_blocked(auth.uid(), m.author)) order by m.seq desc limit 1),
         (select count(*)::int from lesson_messages m where m.lesson_id = l.id and m.hidden_at is null and m.author is distinct from auth.uid()
             and not players_blocked(auth.uid(), m.author)
             and m.seq > coalesce((select r.last_seq from lesson_chat_reads r where r.lesson_id = l.id and r.profile_id = auth.uid()), 0)),
         lesson_chat_open(l.id)
    from mine join lessons l on l.id = mine.id left join coaches c on c.id = l.coach_id left join profiles p on p.id = c.profile_id
   where upper(l.during) > now() - interval '60 days'
   order by 6 desc nulls last, 2 desc;
$$;
create or replace function lesson_chat_unread() returns int
language sql stable security definer set search_path = public as $$
  select coalesce(sum(unread), 0)::int from my_lesson_chats();
$$;

-- an administrator hides a reported lesson message, from its report (audited); the report keeps its snapshot
create or replace function admin_hide_lesson_message(p_report uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare a uuid; m uuid;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  select target_key into m from reports where id = p_report and target_kind = 'lesson_message';
  if m is null then raise exception 'not_found'; end if;
  update lesson_messages set hidden_at = now(), hidden_by = auth.uid() where id = m and hidden_at is null returning author into a;
  if not found then raise exception 'not_found'; end if;
  perform log_moderation('hide_message', p_report, a, null, left('lesson message ' || m || ': ' || btrim(p_reason), 1000));
end $$;

-- reports: kind 'lesson_message' (a member reports another member's message); coaches listed independently too
alter table reports drop constraint if exists reports_target_kind_check;
alter table reports add constraint reports_target_kind_check check (target_kind in ('message', 'player', 'game', 'feedback', 'coach', 'club', 'lesson_message'));
do $$
declare def text; k int;
  old1 text := $o$    if not is_admin() and not exists (select 1 from coaches c where c.id = p_target and c.active
                                        and exists (select 1 from coach_clubs cc where cc.coach_id = c.id and cc.status = 'approved')) then
      raise exception 'not_found';
    end if;$o$;
  new1 text := $n$    if not is_admin() and not exists (select 1 from coaches c where c.id = p_target and c.active
                                        and (c.independent_at is not null   -- 0160: independent coaches are reportable too
                                             or exists (select 1 from coach_clubs cc where cc.coach_id = c.id and cc.status = 'approved'))) then
      raise exception 'not_found';
    end if;$n$;
  old2 text := $o$  else
    raise exception 'bad_target';
  end if;
  insert into reports$o$;
  new2 text := $n$  elsif p_kind = 'lesson_message' then
    -- 0160: a member of that lesson's chat, about another member's message
    select m.author, m.body into who, snap from lesson_messages m where m.id = p_target and m.hidden_at is null
       and exists (select 1 from lesson_chat_members(m.lesson_id) x where x.profile_id = me);
    if snap is null then raise exception 'not_found'; end if;
    if who = me then raise exception 'bad_target'; end if;
  else
    raise exception 'bad_target';
  end if;
  insert into reports$n$;
begin
  def := pg_get_functiondef('report_content(text,uuid,text,text)'::regprocedure);
  k := (length(def) - length(replace(def, old1, ''))) / length(old1);
  if k <> 1 then raise exception '0160: report_content coach rule: % occurrences', k; end if;
  def := replace(def, old1, new1);
  k := (length(def) - length(replace(def, old2, ''))) / length(old2);
  if k <> 1 then raise exception '0160: report_content kinds: % occurrences', k; end if;
  execute replace(def, old2, new2);
end $$;

-- ------------------------------------------------------------------ B. push: lesson chat and the Lessons preference
alter table push_settings add column if not exists lessons boolean not null default true;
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
    when p_kind in ('lesson_update', 'lesson_cancelled', 'lesson_left', 'lesson_booking_unlinked') then 'lessons'
    when p_kind = 'lesson_message' then 'messages'
  end;
$$;
create or replace function push_text(p_kind text, p_grouped boolean default false) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind = 'chat' and p_grouped then 'You have new messages.'
    when p_kind = 'chat' then 'You have a new message.'
    when push_category(p_kind) = 'messages' then 'You have a new message.'
    when push_category(p_kind) = 'games' then 'You have a game update.'
    when push_category(p_kind) = 'bookings' then 'You have a booking update.'
    when push_category(p_kind) = 'account' then 'You have an account update.'
    when push_category(p_kind) = 'lessons' then 'You have a lesson update.'
  end;
$$;
do $$
declare def text; k int;
  o1 text := 'if not found then pref.messages := true; pref.games := true; pref.bookings := true; end if;';
  n1 text := 'if not found then pref.messages := true; pref.games := true; pref.bookings := true; pref.lessons := true; end if;';
  o2 text := '(push_category(n.kind) = ''bookings'' and not pref.bookings)';
  n2 text := '(push_category(n.kind) = ''bookings'' and not pref.bookings) or (push_category(n.kind) = ''lessons'' and not pref.lessons) or (push_category(n.kind) = ''messages'' and not pref.messages)';
begin
  def := pg_get_functiondef('claim_push_work(integer)'::regprocedure);
  k := (length(def) - length(replace(def, o1, ''))) / length(o1);
  if k <> 1 then raise exception '0160: claim_push_work defaults: % occurrences', k; end if;
  def := replace(def, o1, n1);
  k := (length(def) - length(replace(def, o2, ''))) / length(o2);
  if k <> 1 then raise exception '0160: claim_push_work preferences: % occurrences', k; end if;
  execute replace(def, o2, n2);
end $$;

-- the four switches in one read (push_preferences() keeps its three for installed apps: changing its result would also
-- break re-applying 0124, which the migration suite proves)
create or replace function push_preferences_all(out messages boolean, out games boolean, out bookings boolean, out lessons boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select coalesce(s.messages, true), coalesce(s.games, true), coalesce(s.bookings, true), coalesce(s.lessons, true)
    into messages, games, bookings, lessons
    from (select 1) one left join push_settings s on s.profile_id = auth.uid();
end $$;
-- four switches (the three-switch version stays for installed apps and leaves Lessons as it is)
create or replace function set_push_preferences(p_messages boolean, p_games boolean, p_bookings boolean, p_lessons boolean,
  out messages boolean, out games boolean, out bookings boolean, out lessons boolean)
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_messages is null or p_games is null or p_bookings is null or p_lessons is null then raise exception 'bad_input'; end if;
  insert into push_settings as s (profile_id, messages, games, bookings, lessons) values (auth.uid(), p_messages, p_games, p_bookings, p_lessons)
  on conflict (profile_id) do update set messages = excluded.messages, games = excluded.games, bookings = excluded.bookings,
     lessons = excluded.lessons, updated_at = now()
  returning s.messages, s.games, s.bookings, s.lessons into messages, games, bookings, lessons;
  update push_outbox o set status = 'skipped', skip_reason = 'preference'
   where o.profile_id = auth.uid() and o.status = 'pending' and (
         (o.kind = 'c' and not p_messages)
      or (o.kind = 'n' and exists (select 1 from notifications n where n.id = o.notice_id
                                    and ((push_category(n.kind) = 'games' and not p_games) or (push_category(n.kind) = 'bookings' and not p_bookings)
                                      or (push_category(n.kind) = 'lessons' and not p_lessons) or (push_category(n.kind) = 'messages' and not p_messages)))));
end $$;

-- M1 (Aux, 18 Dec): a lesson chat counts as a conversation, as a game chat does: in Messages (one per chat with unread
-- messages), not in the Bell. Its Bell row stays only for the push and the icon badge (one per chat, as a game chat).
do $$
declare def text; k int;
  o1 text := $o$kind <> 'match_message';$o$;
  n1 text := $n$kind not in ('match_message', 'lesson_message');$n$;
  o2 text := $o$messages := unread_conversation_count();$o$;
  n2 text := $n$messages := unread_conversation_count() + (select count(*)::int from my_lesson_chats() c where c.unread > 0);$n$;
begin
  def := pg_get_functiondef('unread_notice_counts()'::regprocedure);
  k := (length(def) - length(replace(def, o1, ''))) / length(o1);
  if k <> 1 then raise exception '0160: unread_notice_counts notices: % occurrences', k; end if;
  def := replace(def, o1, n1);
  k := (length(def) - length(replace(def, o2, ''))) / length(o2);
  if k <> 1 then raise exception '0160: unread_notice_counts messages: % occurrences', k; end if;
  execute replace(def, o2, n2);
end $$;

-- ------------------------------------------------------------------ C. coaching e-mails
alter table admin_notifications add column if not exists coach_application_id uuid references coach_applications(id) on delete cascade;
alter table admin_notifications drop constraint if exists admin_notifications_kind_check;
alter table admin_notifications add constraint admin_notifications_kind_check check (kind in ('club_application_submitted', 'club_application_decision',
  'coach_application_submitted', 'coach_application_decision'));

create or replace function coach_app_email_queue() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'submitted' and (tg_op = 'INSERT' or old.status is distinct from 'submitted' or old.revision <> new.revision) then
    insert into admin_notifications (kind, coach_application_id, dedupe_key, status, next_attempt_at, snapshot)
    values ('coach_application_submitted', new.id, 'coach_application_submitted:' || new.id || ':' || new.revision, 'pending', now(),
            jsonb_build_object('revision', new.revision, 'applicant_name', (select name from profiles where id = new.applicant),
                               'sports', new.data->'sports', 'town', (select name_en from towns where id = (new.data->>'town_id')::uuid)))
    on conflict (dedupe_key) do nothing;
  elsif tg_op = 'UPDATE' and new.status in ('approved', 'changes_requested', 'rejected') and old.status = 'submitted' then
    insert into admin_notifications (kind, coach_application_id, dedupe_key, status, next_attempt_at, snapshot)
    values ('coach_application_decision', new.id, 'coach_application_decision:' || new.id || ':' || new.revision || ':' || new.status, 'pending', now(),
            jsonb_build_object('decision', new.status, 'revision', new.revision, 'reason', new.reason,
                               'applicant_name', (select name from profiles where id = new.applicant)))
    on conflict (dedupe_key) do nothing;
  end if;
  return new;
end $$;
revoke all on function coach_app_email_queue() from public, anon, authenticated, service_role;
drop trigger if exists coach_applications_email on coach_applications;
create trigger coach_applications_email after insert or update on coach_applications for each row execute function coach_app_email_queue();

-- the server's sender (service role) takes due coaching e-mails under a 5-minute lease: the snapshot, and the
-- applicant's e-mail for a decision (null for MatchSlot's own notice: the site sends it to ADMIN_NOTIFY_EMAIL)
create or replace function claim_coach_emails(p_limit int) returns table (id uuid, lease uuid, kind text, coach_application_id uuid, email text, snapshot jsonb)
language plpgsql security definer set search_path = public as $$
declare tok uuid := gen_random_uuid();
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  return query
  with due as (
    select n.id from admin_notifications n
     where n.kind in ('coach_application_submitted', 'coach_application_decision') and n.status = 'pending' and n.next_attempt_at <= now()
       and (n.lease_until is null or n.lease_until < now())
     order by n.created_at limit least(greatest(coalesce(p_limit, 10), 1), 50) for update skip locked),
  upd as (
    update admin_notifications n set lease_until = now() + interval '5 minutes', lease_token = tok, attempts = n.attempts + 1
      from due where n.id = due.id returning n.*)
  select u.id, tok, u.kind, u.coach_application_id,
         case when u.kind = 'coach_application_decision' then (select x.email from coach_applications a join auth.users x on x.id = a.applicant where a.id = u.coach_application_id)::text end,
         u.snapshot
    from upd u;
end $$;
revoke all on function claim_coach_emails(integer) from public, anon, authenticated;
grant execute on function claim_coach_emails(integer) to service_role;

-- ------------------------------------------------------------------ D. lifecycle
-- cancel a coach's future lessons (each participant told), and/or take a participant out of future lessons (the coach
-- told). Past lessons and their money records are kept as they are.
create or replace function coaching_withdraw(p_profile uuid, p_as_coach boolean, p_as_participant boolean, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare l record; p record;
begin
  if p_as_coach then
    for l in select ls.id, ls.during from lessons ls join coaches c on c.id = ls.coach_id
              where c.profile_id = p_profile and ls.status = 'scheduled' and lower(ls.during) > now() for update of ls loop
      update lessons set status = 'cancelled', cancelled_at = now(), cancel_reason = left(p_reason, 300), rev = rev + 1, updated_at = now() where id = l.id;
      perform lesson_notify(l.id, 'lesson_cancelled', 'Lesson cancelled (your coach is unavailable): ' || lesson_when(l.during));
    end loop;
  end if;
  if p_as_participant then
    for p in select lp.id, ls.id lesson, ls.during, c.profile_id coach_profile from lesson_participants lp
               join coach_clients k on k.id = lp.client_id join lessons ls on ls.id = lp.lesson_id join coaches c on c.id = ls.coach_id
              where k.profile_id = p_profile and lp.status = 'in' and ls.status = 'scheduled' and lower(ls.during) > now() loop
      update lesson_participants set status = 'removed', rev = rev + 1 where id = p.id;
      update lessons set rev = rev + 1, updated_at = now() where id = p.lesson;
      insert into notifications (profile_id, kind, body, lesson_id)
      values (p.coach_profile, 'lesson_left', 'A participant can no longer attend your lesson: ' || lesson_when(p.during), p.lesson);
    end loop;
  end if;
end $$;
revoke all on function coaching_withdraw(uuid, boolean, boolean, text) from public, anon, authenticated, service_role;

create or replace function coaching_on_block() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.blocked_at is not null and old.blocked_at is null then
    perform coaching_withdraw(new.profile_id, true, false, 'coach blocked by MatchSlot');
  end if;
  return new;
end $$;
create or replace function coaching_on_suspension() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform coaching_withdraw(new.profile_id, true, true, 'account suspended');
  return new;
end $$;
create or replace function coaching_on_closing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status in ('requested', 'closing') and (tg_op = 'INSERT' or old.status not in ('requested', 'closing')) then
    perform coaching_withdraw(new.subject_id, true, true, 'account closing');
  end if;
  return new;
end $$;
-- a linked client whose account is deleted: the coach keeps the lessons and amounts, without the person's name
create or replace function coach_client_forget() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.profile_id is not null and new.profile_id is null then
    new.name := 'Former client'; new.phone := null; new.notes := null; new.link_code := null; new.link_expires_at := null;
  end if;
  return new;
end $$;
revoke all on function coaching_on_block(), coaching_on_suspension(), coaching_on_closing(), coach_client_forget() from public, anon, authenticated, service_role;
drop trigger if exists coaches_coaching_block on coaches;
create trigger coaches_coaching_block after update of blocked_at on coaches for each row execute function coaching_on_block();
drop trigger if exists account_suspensions_coaching on account_suspensions;
create trigger account_suspensions_coaching after insert on account_suspensions for each row execute function coaching_on_suspension();
drop trigger if exists account_deletions_coaching on account_deletions;
create trigger account_deletions_coaching after insert or update of status on account_deletions for each row execute function coaching_on_closing();
drop trigger if exists coach_clients_forget on coach_clients;
create trigger coach_clients_forget before update of profile_id on coach_clients for each row execute function coach_client_forget();

-- ------------------------------------------------------------------ E. discovery
-- one row per coach a signed-in player may see: independent (approved) and/or listed at a club they can read
create or replace function coach_search(p_sport text default null, p_level text default null, p_governorate text default null,
  p_district text default null, p_max_price numeric default null, p_query text default null)
returns table (coach_id uuid, name text, sports sport[], levels player_level[], price_usd numeric, from_usd numeric, group_lessons boolean,
  town text, district text, governorate text, independent boolean, clubs jsonb, whatsapp text, qualifications int, profile_id uuid, photo_version int)
language sql stable security definer set search_path = public as $$
  with seen as (
    select c.* from coaches c where auth.uid() is not null and coach_visible_to_me(c.id)),
  card as (
    select s.id, s.profile_id, p.name, s.sports, s.levels, s.price_usd, s.whatsapp, s.independent_at is not null independent,
           (select min(o.price_usd) from coach_offerings o where o.coach_id = s.id and o.active) from_usd,
           exists (select 1 from coach_offerings o where o.coach_id = s.id and o.active and o.kind = 'group') group_lessons,
           tw.name_en town, d.code district, d.governorate_code governorate,
           coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'slug', k.slug) order by k.name)
                       from coach_clubs cc join clubs k on k.id = cc.club_id
                      where cc.coach_id = s.id and cc.status = 'approved' and club_id_readable_by_me(k.id)), '[]'::jsonb) clubs,
           (select count(*)::int from coach_qualifications q where q.coach_id = s.id) quals
      from seen s join profiles p on p.id = s.profile_id
      left join towns tw on tw.id = s.town_id left join districts d on d.code = tw.district_code)
  select id, name, sports, levels, price_usd, from_usd, group_lessons, town, district, governorate, independent, clubs, whatsapp, quals,
         profile_id, (select ph.version from player_photos ph where ph.profile_id = card.profile_id and can_see_player_photo(auth.uid(), card.profile_id))
    from card
   where (p_sport is null or p_sport::sport = any (sports))
     and (p_level is null or p_level::player_level = any (levels))
     and (p_governorate is null or governorate = p_governorate
          or exists (select 1 from jsonb_array_elements(clubs) j join clubs k on k.id = (j->>'id')::uuid join towns t on t.id = k.town_id
                      join districts dd on dd.code = t.district_code where dd.governorate_code = p_governorate))
     and (p_district is null or district = p_district
          or exists (select 1 from jsonb_array_elements(clubs) j join clubs k on k.id = (j->>'id')::uuid join towns t on t.id = k.town_id
                      where t.district_code = p_district))
     and (p_max_price is null or coalesce(from_usd, price_usd) <= p_max_price)
     and (nullif(btrim(coalesce(p_query, '')), '') is null or name ilike '%' || replace(replace(btrim(p_query), '%', ''), '_', '') || '%')
   order by independent desc, name
   limit 200;
$$;

-- the public profile: everything a player needs to choose a coach (no clients, lessons or money)
create or replace function coach_public_profile(p_coach uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'coach_id', c.id, 'profile_id', c.profile_id, 'name', p.name,
    'photo_version', (select ph.version from player_photos ph where ph.profile_id = c.profile_id and can_see_player_photo(auth.uid(), c.profile_id)), 'bio', c.bio, 'sports', c.sports, 'levels', c.levels,
    'price_usd', c.price_usd, 'whatsapp', c.whatsapp, 'independent', c.independent_at is not null, 'active', c.active,
    'town', (select t.name_en from towns t where t.id = c.town_id),
    'offerings', coalesce((select jsonb_agg(jsonb_build_object('kind', o.kind, 'sport', o.sport, 'minutes', o.minutes, 'price_usd', o.price_usd, 'capacity', o.capacity)
                            order by o.kind, o.sport, o.minutes) from coach_offerings o where o.coach_id = c.id and o.active), '[]'::jsonb),
    'qualifications', coalesce((select jsonb_agg(jsonb_build_object('title', q.title, 'issuer', q.issuer, 'year', q.year) order by q.year desc nulls last)
                            from coach_qualifications q where q.coach_id = c.id), '[]'::jsonb),
    'hours', coalesce((select jsonb_agg(jsonb_build_object('weekday', r.weekday, 'start', to_char(r.start_time, 'HH24:MI'), 'end', to_char(r.end_time, 'HH24:MI'))
                            order by r.weekday, r.start_time) from availability_rules r where r.coach_id = c.id and r.club_id is null), '[]'::jsonb),
    'days_off', coalesce((select jsonb_agg(e.date order by e.date) from availability_exceptions e
                            where e.coach_id = c.id and e.club_id is null and not e.available and e.date between current_date and current_date + 30), '[]'::jsonb),
    'clubs', coalesce((select jsonb_agg(jsonb_build_object('id', k.id, 'name', k.name, 'slug', k.slug) order by k.name)
                         from coach_clubs cc join clubs k on k.id = cc.club_id where cc.coach_id = c.id and cc.status = 'approved' and club_id_readable_by_me(k.id)), '[]'::jsonb))
    from coaches c join profiles p on p.id = c.profile_id
   where c.id = p_coach and auth.uid() is not null and (coach_visible_to_me(c.id) or c.profile_id = auth.uid() or is_admin());
$$;

-- ------------------------------------------------------------------ F. photos between a coach and their participants
do $$
declare def text; k int;
  old text := $o$      or (
        not players_blocked(p_viewer, p_subject)
        and exists ($o$;
  new text := $n$      or (
        -- 0160: a listed coach's photo belongs to their public coach profile
        not players_blocked(p_viewer, p_subject)
        and exists (select 1 from coaches c where c.profile_id = p_subject and coach_profile_listable(c.id)
                     and (c.independent_at is not null or exists (select 1 from coach_clubs cc join clubs k on k.id = cc.club_id
                                                                  where cc.coach_id = c.id and cc.status = 'approved' and k.active)))
      )
      or (
        not players_blocked(p_viewer, p_subject)
        -- 0160: members of the same lesson (its coach and participants), until 30 days after it ends
        and exists (select 1 from lessons l
                     where l.status <> 'cancelled' and upper(l.during) > now() - interval '30 days'
                       and exists (select 1 from lesson_chat_members(l.id) a where a.profile_id = p_viewer)
                       and exists (select 1 from lesson_chat_members(l.id) b where b.profile_id = p_subject))
      )
      or (
        not players_blocked(p_viewer, p_subject)
        and exists ($n$;
begin
  def := pg_get_functiondef('can_see_player_photo(uuid,uuid)'::regprocedure);
  k := (length(def) - length(replace(def, old, ''))) / length(old);
  if k <> 1 then raise exception '0160: can_see_player_photo: % occurrences', k; end if;
  execute replace(def, old, new);
end $$;

-- a lesson's members whose photo the reader may see (as match_photo_versions for a game)
create or replace function lesson_photo_versions(p_lesson uuid) returns table (profile_id uuid, version int)
language sql stable security definer set search_path = public as $$
  select m.profile_id, ph.version from lesson_chat_members(p_lesson) m join player_photos ph on ph.profile_id = m.profile_id
   where exists (select 1 from lesson_chat_members(p_lesson) x where x.profile_id = auth.uid()) and can_see_player_photo(auth.uid(), m.profile_id);
$$;

-- ------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'lesson_chat_send(uuid,text)', 'lesson_chat_messages(uuid,bigint,integer)', 'lesson_chat_read(uuid,bigint)', 'my_lesson_chats()',
    'lesson_chat_unread()', 'admin_hide_lesson_message(uuid,text)', 'push_preferences_all()',
    'set_push_preferences(boolean,boolean,boolean,boolean)', 'coach_search(text,text,text,text,numeric,text)', 'coach_public_profile(uuid)', 'lesson_photo_versions(uuid)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
