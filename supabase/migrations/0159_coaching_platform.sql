-- 0159 — independent coaching platform, backend (Main, 18 Dec; Paul's overnight brief WS6–WS11; Aux's plan and
-- acceptance contract §7, 17 Dec). DRAFT STAGE s12 (0159 + 0160 hardening): prepared on an isolated branch, never applied.
-- Paul's decisions it follows: coach-managed lessons first (room kept for player requests: status 'requested', source);
-- MatchSlot approval before INDEPENDENT listing; existing coaches keep their club listings and enter the independent
-- directory only after applying and being approved; club affiliations optional; one account (no second auth account);
-- nothing charged (amounts are records the coach keeps), no push for payment marks.
--   A. coach profile: town, independent listing (independent_at, set only by an approved application)
--   B. coach applications: submit / resubmit / withdraw; MatchSlot admin approves, requests changes or rejects; Bell
--      notices both ways (kinds coach_application, coach_application_submitted) with coach_application_id
--   C. qualifications and offerings (individual or group, sport, minutes, price per person, capacity)
--   D. personal weekly hours and days off: availability rules/exceptions without a club (club_id null)
--   E. clients: the coach's own list, private (RLS: the coach only; no admin read path); optional link to a MatchSlot
--      account by a one-time code the player accepts
--   F. lessons: exclusion constraint on (coach, time) over lessons not cancelled; capacity under the lesson's row lock;
--      revision on every change (a stale save is refused); never created in the past; cancelled, never deleted;
--      optional court booking held by the coach, the lesson inside it; a cancelled booking unlinks and tells the coach
--   G. participants: price fixed per participant when added (historical: an offering's later price never changes it),
--      paid amount, method, time, attendance; a player sees only their own row
--   H. money: coach_revenue(from, to) computed by the server (earned = due on lessons not cancelled, paid, unpaid)
--   I. notices: lesson_update / lesson_cancelled to linked participants, lesson_left and lesson_booking_unlinked to the coach; push category
--      'lessons' ("You have a lesson update."), coach application kinds 'account'; payload gains l (lesson) and
--      ca (coach application)
--   J. visibility: the directory and card list independent coaches (approved, active, not blocked) as well as club ones
-- Review round (18 Dec, Paul's WS2): booking link under a row lock (no race with a cancellation); revenue keeps money
-- already collected on cancelled lessons and removed participants; link codes stored hashed, 72 h, attempt-limited;
-- verified e-mail and 18+ checked by the server; WhatsApp optional; one rule for blocked or suspended coaches
-- (coach_can_work) on every write that creates or changes future work; financial rows kept without names when a coach's
-- account is deleted (lessons.coach_id set null; the coach's clients go with the coach).
-- No BEGIN or COMMIT of its own (applied with psql -1).

-- ------------------------------------------------------------------ A. profile
alter table coaches add column if not exists town_id uuid references towns(id) on delete set null;
alter table coaches add column if not exists independent_at timestamptz;

-- may the coach run their workspace (lessons, clients)? approved independently or listed at a club, not blocked, not
-- barred; a paused coach (active false: not listed) still manages their lessons
create or replace function coach_can_work(p_coach uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coaches c where c.id = p_coach and c.blocked_at is null and not club_powers_barred(c.profile_id)
     and (c.independent_at is not null or exists (select 1 from coach_clubs cc where cc.coach_id = c.id and cc.status = 'approved')));
$$;
revoke all on function coach_can_work(uuid) from public, anon, authenticated;

-- ------------------------------------------------------------------ B. applications
create table if not exists coach_applications (
  id uuid primary key default gen_random_uuid(),
  applicant uuid not null references profiles(id) on delete cascade,
  status text not null default 'submitted' check (status in ('submitted', 'changes_requested', 'approved', 'rejected', 'withdrawn')),
  revision int not null default 1,
  data jsonb not null,
  reason text,
  decided_by uuid references profiles(id) on delete set null,
  decided_at timestamptz,
  submitted_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index if not exists coach_applications_one_open on coach_applications (applicant) where status in ('submitted', 'changes_requested');
alter table coach_applications enable row level security;
revoke all on coach_applications from anon, authenticated;
grant select on coach_applications to authenticated;
drop policy if exists "coach_applications: own or admin" on coach_applications;
create policy "coach_applications: own or admin" on coach_applications for select to authenticated using (applicant = auth.uid() or is_admin());

alter table notifications add column if not exists coach_application_id uuid references coach_applications(id) on delete set null;

-- every decision is in the moderation log (who, when, which account, the reason)
alter table moderation_log drop constraint moderation_log_action_check;
alter table moderation_log add constraint moderation_log_action_check check (action in ('resolve', 'reopen', 'suspend', 'unsuspend',
  'hide_message', 'legal_hold_on', 'legal_hold_off', 'clear_text', 'hide_photo', 'view_photo_evidence', 'photo_moderator_on',
  'photo_moderator_off', 'coach_block', 'coach_unblock', 'club_hidden',
  'coach_application_approve', 'coach_application_request_changes', 'coach_application_reject'));

-- the application's data, checked; returns the clean jsonb (keys: sports, levels, town_id, bio, whatsapp, price_usd)
create or replace function coach_application_clean(p jsonb) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sp text[]; lv text[]; tw uuid; bio text; wa text; pr numeric;
begin
  sp := array(select distinct x from jsonb_array_elements_text(coalesce(p->'sports', '[]')) x order by x);
  lv := array(select distinct x from jsonb_array_elements_text(coalesce(p->'levels', '[]')) x order by x);
  if cardinality(sp) = 0 or cardinality(sp) > 9 then raise exception 'coach_sports_required'; end if;
  if exists (select 1 from unnest(sp) s where not exists (select 1 from sports where code = s and active)) then raise exception 'coach_sport_unknown'; end if;
  if cardinality(lv) = 0 or exists (select 1 from unnest(lv) l where l not in ('beginner', 'intermediate', 'advanced')) then raise exception 'coach_levels_required'; end if;
  begin tw := nullif(p->>'town_id', '')::uuid; exception when others then raise exception 'coach_town_required'; end;
  if tw is null or not exists (select 1 from towns where id = tw) then raise exception 'coach_town_required'; end if;
  bio := nullif(btrim(coalesce(p->>'bio', '')), '');
  if char_length(coalesce(bio, '')) > 1000 then raise exception 'coach_bio_too_long'; end if;
  -- WS2: contact is optional (players can still find the coach and be added as clients); given, it must be a number
  wa := nullif(btrim(coalesce(p->>'whatsapp', '')), '');
  if wa is not null then
    if wa ~ '[^0-9+ ().-]' then raise exception 'coach_whatsapp_invalid'; end if;
    wa := regexp_replace(wa, '[^0-9+]', '', 'g');
    if wa !~ '^\+?[0-9]{7,15}$' then raise exception 'coach_whatsapp_invalid'; end if;
  end if;
  begin pr := coalesce(nullif(p->>'price_usd', ''), '0')::numeric; exception when others then raise exception 'coach_price_invalid'; end;
  if pr < 0 or pr > 1000 then raise exception 'coach_price_invalid'; end if;
  if coalesce((p->>'declaration')::boolean, false) is not true then raise exception 'coach_declaration_required'; end if;
  return jsonb_build_object('sports', to_jsonb(sp), 'levels', to_jsonb(lv), 'town_id', tw, 'bio', bio, 'whatsapp', wa, 'price_usd', round(pr, 2));
end $$;
revoke all on function coach_application_clean(jsonb) from public, anon, authenticated;

-- submit a new application, or resubmit the one waiting for changes (p_id + its revision); replays of the same
-- revision are refused as stale; one open application per account
create or replace function submit_coach_application(p_id uuid, p_revision int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); a coach_applications%rowtype; clean jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  -- WS2: the same eligibility as a club application (club_applicant_problem): 18+ confirmed and a verified e-mail
  if not exists (select 1 from profiles where id = me and age_confirmed_at is not null) then raise exception 'age_not_confirmed'; end if;
  if not exists (select 1 from auth.users where id = me and email_confirmed_at is not null) then raise exception 'email_not_confirmed'; end if;
  if club_powers_barred(me) then raise exception 'forbidden'; end if;
  if exists (select 1 from coaches where profile_id = me and blocked_at is not null) then raise exception 'coach_blocked'; end if;
  if exists (select 1 from coaches where profile_id = me and independent_at is not null) then raise exception 'coach_already_approved'; end if;
  clean := coach_application_clean(p_data);
  if p_id is null then
    insert into coach_applications (applicant, data) values (me, clean) returning * into a;
  else
    select * into a from coach_applications where id = p_id and applicant = me for update;
    if not found then raise exception 'not_found'; end if;
    if a.status <> 'changes_requested' then raise exception 'coach_application_not_editable'; end if;
    if a.revision <> p_revision then raise exception 'stale_revision'; end if;
    update coach_applications set data = clean, status = 'submitted', revision = revision + 1, submitted_at = now(), updated_at = now()
     where id = a.id returning * into a;
  end if;
  -- every MatchSlot administrator (not the applicant), Bell only text without details
  insert into notifications (profile_id, kind, body, coach_application_id)
  select p.id, 'coach_application_submitted', 'New coach application to review', a.id from profiles p
   where 'admin' = any (p.roles) and p.id <> me and not club_powers_barred(p.id);
  return jsonb_build_object('id', a.id, 'status', a.status, 'revision', a.revision);
exception when unique_violation then raise exception 'coach_application_open';
end $$;

create or replace function withdraw_coach_application(p_id uuid, p_revision int) returns void
language plpgsql security definer set search_path = public as $$
declare a coach_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into a from coach_applications where id = p_id and applicant = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status not in ('submitted', 'changes_requested') then raise exception 'coach_application_not_editable'; end if;
  if a.revision <> p_revision then raise exception 'stale_revision'; end if;
  update coach_applications set status = 'withdrawn', revision = revision + 1, updated_at = now() where id = p_id;
end $$;

-- the applicant's latest application and, for an existing coach, the profile to prefill from
create or replace function my_coach_application() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'application', (select to_jsonb(a) - 'decided_by' from coach_applications a where a.applicant = auth.uid() order by a.created_at desc limit 1),
    'coach', (select jsonb_build_object('id', c.id, 'sports', c.sports, 'levels', c.levels, 'town_id', c.town_id, 'bio', c.bio,
                       'whatsapp', c.whatsapp, 'price_usd', c.price_usd, 'independent_at', c.independent_at, 'active', c.active,
                       'blocked', c.blocked_at is not null)
                from coaches c where c.profile_id = auth.uid()))
  where auth.uid() is not null;
$$;

create or replace function admin_decide_coach_application(p_id uuid, p_decision text, p_reason text, p_revision int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a coach_applications%rowtype; note text := nullif(left(btrim(coalesce(p_reason, '')), 600), ''); cid uuid; body text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_decision not in ('approve', 'request_changes', 'reject') then raise exception 'bad_decision'; end if;
  if p_decision <> 'approve' and note is null then raise exception 'reason_required'; end if;
  select * into a from coach_applications where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'submitted' then raise exception 'coach_application_not_open'; end if;
  if a.revision <> p_revision then raise exception 'stale_revision'; end if;
  if a.applicant = auth.uid() then raise exception 'own_application'; end if;
  if p_decision = 'approve' then
    insert into coaches (profile_id, sports, levels, town_id, bio, whatsapp, price_usd, independent_at, active)
    values (a.applicant, array(select jsonb_array_elements_text(a.data->'sports'))::sport[],
            array(select jsonb_array_elements_text(a.data->'levels'))::player_level[], (a.data->>'town_id')::uuid,
            a.data->>'bio', a.data->>'whatsapp', (a.data->>'price_usd')::numeric, now(), true)
    on conflict (profile_id) do update set sports = excluded.sports, levels = excluded.levels, town_id = excluded.town_id,
       bio = excluded.bio, whatsapp = excluded.whatsapp, price_usd = excluded.price_usd, independent_at = now()
    returning id into cid;
    update coach_applications set status = 'approved', reason = note, decided_by = auth.uid(), decided_at = now(),
           revision = revision + 1, updated_at = now() where id = p_id;
    body := 'Your coach application was approved. You are listed as an independent coach.';
  elsif p_decision = 'request_changes' then
    update coach_applications set status = 'changes_requested', reason = note, decided_by = auth.uid(), decided_at = now(),
           revision = revision + 1, updated_at = now() where id = p_id;
    body := 'Changes requested on your coach application: ' || note;
  else
    update coach_applications set status = 'rejected', reason = note, decided_by = auth.uid(), decided_at = now(),
           revision = revision + 1, updated_at = now() where id = p_id;
    body := 'Your coach application was not approved: ' || note;
  end if;
  insert into notifications (profile_id, kind, body, coach_application_id) values (a.applicant, 'coach_application', body, a.id);
  perform log_moderation('coach_application_' || p_decision, null, a.applicant, null, coalesce(note, 'approved'));
  return jsonb_build_object('status', (select status from coach_applications where id = p_id), 'coach_id', cid);
end $$;

-- MatchSlot's review queue: the application, the applicant's name, the town, whether they already coach at clubs
create or replace function admin_coach_applications(p_status text) returns table (
  id uuid, status text, revision int, data jsonb, reason text, applicant uuid, applicant_name text, town text,
  submitted_at timestamptz, decided_at timestamptz, club_listings int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select a.id, a.status, a.revision, a.data, a.reason, a.applicant, p.name, t.name_en, a.submitted_at, a.decided_at,
         (select count(*)::int from coaches c join coach_clubs cc on cc.coach_id = c.id and cc.status = 'approved' where c.profile_id = a.applicant)
    from coach_applications a join profiles p on p.id = a.applicant left join towns t on t.id = (a.data->>'town_id')::uuid
   where p_status is null or a.status = p_status
   order by a.submitted_at desc limit 200;
end $$;

-- ------------------------------------------------------------------ C. qualifications and offerings
create table if not exists coach_qualifications (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references coaches(id) on delete cascade,
  title text not null check (char_length(title) between 2 and 120),
  issuer text check (char_length(issuer) <= 120),
  year int check (year between 1950 and 2100),
  created_at timestamptz not null default now()
);
create table if not exists coach_offerings (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references coaches(id) on delete cascade,
  kind text not null check (kind in ('individual', 'group')),
  sport sport not null references sports(code),
  minutes int not null check (minutes between 15 and 480),
  price_usd numeric(8,2) not null check (price_usd between 0 and 1000),
  capacity int not null check (capacity between 1 and 50),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  check (kind = 'group' or capacity = 1)
);
alter table coach_qualifications enable row level security;
alter table coach_offerings enable row level security;
revoke all on coach_qualifications, coach_offerings from anon, authenticated;
grant select on coach_qualifications, coach_offerings to authenticated;
drop policy if exists "coach_qualifications: read" on coach_qualifications;
create policy "coach_qualifications: read" on coach_qualifications for select to authenticated
  using (coach_id = my_coach_id() or is_admin() or coach_visible_to_me(coach_id));
drop policy if exists "coach_offerings: read" on coach_offerings;
create policy "coach_offerings: read" on coach_offerings for select to authenticated
  using (coach_id = my_coach_id() or is_admin() or (active and coach_visible_to_me(coach_id)));

create or replace function save_coach_offering(p_id uuid, p_kind text, p_sport text, p_minutes int, p_price numeric, p_capacity int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); r uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  if not exists (select 1 from sports where code = p_sport and active) then raise exception 'coach_sport_unknown'; end if;
  if p_id is null then
    insert into coach_offerings (coach_id, kind, sport, minutes, price_usd, capacity)
    values (me, p_kind, p_sport, p_minutes, round(p_price, 2), case when p_kind = 'individual' then 1 else p_capacity end) returning id into r;
  else
    update coach_offerings set kind = p_kind, sport = p_sport, minutes = p_minutes, price_usd = round(p_price, 2),
           capacity = case when p_kind = 'individual' then 1 else p_capacity end, active = true
     where id = p_id and coach_id = me returning id into r;
    if r is null then raise exception 'not_found'; end if;
  end if;
  return r;
end $$;
create or replace function remove_coach_offering(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update coach_offerings set active = false where id = p_id and coach_id = my_coach_id();
  if not found then raise exception 'not_found'; end if;
end $$;
create or replace function save_coach_qualification(p_id uuid, p_title text, p_issuer text, p_year int) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); r uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  if p_id is null then
    insert into coach_qualifications (coach_id, title, issuer, year) values (me, btrim(p_title), nullif(btrim(coalesce(p_issuer, '')), ''), p_year) returning id into r;
  else
    update coach_qualifications set title = btrim(p_title), issuer = nullif(btrim(coalesce(p_issuer, '')), ''), year = p_year
     where id = p_id and coach_id = me returning id into r;
    if r is null then raise exception 'not_found'; end if;
  end if;
  return r;
end $$;
create or replace function remove_coach_qualification(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  delete from coach_qualifications where id = p_id and coach_id = my_coach_id();
  if not found then raise exception 'not_found'; end if;
end $$;

-- ------------------------------------------------------------------ D. personal hours (club optional)
alter table availability_rules alter column club_id drop not null;
alter table availability_exceptions alter column club_id drop not null;
drop policy if exists "avail_rules: read personal" on availability_rules;
create policy "avail_rules: read personal" on availability_rules for select to authenticated
  using (club_id is null and coach_visible_to_me(coach_id));
drop policy if exists "avail_exc: read personal" on availability_exceptions;
create policy "avail_exc: read personal" on availability_exceptions for select to authenticated
  using (club_id is null and coach_visible_to_me(coach_id));

-- the coach's personal week, replaced as a whole: [{weekday 0-6, start "HH:MM", end "HH:MM"}]; club hours untouched
create or replace function set_coach_hours(p_weekly jsonb) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); n int;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  if jsonb_typeof(p_weekly) <> 'array' or jsonb_array_length(p_weekly) > 50 then raise exception 'bad_hours'; end if;
  perform 1 from coaches where id = me for update;
  delete from availability_rules where coach_id = me and club_id is null;
  insert into availability_rules (coach_id, club_id, weekday, start_time, end_time)
  select me, null, (x->>'weekday')::int, (x->>'start')::time, (x->>'end')::time from jsonb_array_elements(p_weekly) x;
  get diagnostics n = row_count;
  if exists (select 1 from availability_rules a join availability_rules b on a.coach_id = b.coach_id and a.id < b.id and a.weekday = b.weekday
              and a.club_id is null and b.club_id is null and a.start_time < b.end_time and b.start_time < a.end_time where a.coach_id = me)
  then raise exception 'hours_overlap'; end if;
  return n;
exception when invalid_text_representation or invalid_datetime_format or datetime_field_overflow or check_violation then raise exception 'bad_hours';
end $$;
create or replace function set_coach_day(p_date date, p_available boolean, p_start time, p_end time) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); r uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  delete from availability_exceptions where coach_id = me and club_id is null and date = p_date;
  if p_available is null then return null; end if;   -- null: back to the weekly hours
  insert into availability_exceptions (coach_id, club_id, date, start_time, end_time, available)
  values (me, null, p_date, p_start, p_end, p_available) returning id into r;
  return r;
exception when check_violation then raise exception 'bad_hours';
end $$;

-- ------------------------------------------------------------------ E. clients (private to the coach)
create table if not exists coach_clients (
  id uuid primary key default gen_random_uuid(),
  coach_id uuid not null references coaches(id) on delete cascade,
  profile_id uuid references profiles(id) on delete set null,
  name text not null check (char_length(name) between 1 and 80),
  phone text check (char_length(phone) <= 30),
  notes text check (char_length(notes) <= 2000),
  link_code text,               -- sha256 (hex) of the one-time code; the code itself is shown to the coach once, never stored
  link_expires_at timestamptz,
  archived_at timestamptz,
  created_at timestamptz not null default now(),
  unique (coach_id, profile_id)
);
create unique index if not exists coach_clients_link_code on coach_clients (link_code) where link_code is not null;
alter table coach_clients enable row level security;
revoke all on coach_clients from anon, authenticated;
grant select on coach_clients to authenticated;
drop policy if exists "coach_clients: the coach only" on coach_clients;
create policy "coach_clients: the coach only" on coach_clients for select to authenticated using (coach_id = my_coach_id());

create or replace function save_coach_client(p_id uuid, p_name text, p_phone text, p_notes text) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); r uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  if p_id is null then
    insert into coach_clients (coach_id, name, phone, notes) values (me, btrim(p_name), nullif(btrim(coalesce(p_phone, '')), ''), nullif(btrim(coalesce(p_notes, '')), ''))
    returning id into r;
  else
    update coach_clients set name = btrim(p_name), phone = nullif(btrim(coalesce(p_phone, '')), ''), notes = nullif(btrim(coalesce(p_notes, '')), '')
     where id = p_id and coach_id = me returning id into r;
    if r is null then raise exception 'not_found'; end if;
  end if;
  return r;
exception when check_violation then raise exception 'bad_client';
end $$;
create or replace function archive_coach_client(p_id uuid, p_archived boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update coach_clients set archived_at = case when p_archived then now() end where id = p_id and coach_id = my_coach_id();
  if not found then raise exception 'not_found'; end if;
end $$;
-- a one-time code the coach gives the player (WS2): 10 characters from 32 unambiguous symbols (50 bits), stored only as
-- its sha256, valid 72 hours, single use; a new code replaces the old one. The player accepts it while signed in
-- (18+, verified e-mail): the client row is linked to their account and they see their lessons. Wrong codes are
-- counted per account: after 5 in an hour every attempt is refused (link_rate_limited) until the hour has passed.
create table if not exists coach_link_attempts (
  profile_id uuid not null references profiles(id) on delete cascade,
  at timestamptz not null default now()
);
create index if not exists coach_link_attempts_recent on coach_link_attempts (profile_id, at);
alter table coach_link_attempts enable row level security;
revoke all on coach_link_attempts from anon, authenticated;

create or replace function coach_client_link_code(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
-- built-ins only (18 Dec): on Supabase pgcrypto lives in schema extensions, which search_path = public does not see;
-- gen_random_uuid() is Postgres's own strong random source and sha256() its own hash (no extension needed)
declare me uuid := my_coach_id(); alphabet text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
        b bytea := sha256(convert_to(gen_random_uuid()::text || gen_random_uuid()::text, 'UTF8')); code text := ''; i int;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  for i in 0..9 loop code := code || substr(alphabet, 1 + (get_byte(b, i) % 32), 1); end loop;
  update coach_clients set link_code = encode(sha256(convert_to(code, 'UTF8')), 'hex'), link_expires_at = now() + interval '72 hours'
   where id = p_id and coach_id = me and profile_id is null and archived_at is null;
  if not found then raise exception 'not_found'; end if;
  return code;
end $$;

-- returns {coach} when linked, or {error: link_invalid} (the failed attempt is recorded, so it is not raised)
create or replace function accept_coach_client_link(p_code text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); c coach_clients%rowtype; h text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if not exists (select 1 from profiles where id = me and age_confirmed_at is not null) then raise exception 'age_not_confirmed'; end if;
  if not exists (select 1 from auth.users where id = me and email_confirmed_at is not null) then raise exception 'email_not_confirmed'; end if;
  if club_powers_barred(me) then raise exception 'forbidden'; end if;
  perform pg_advisory_xact_lock(hashtextextended('matchslot:coachlink:' || me::text, 0));
  if (select count(*) from coach_link_attempts where profile_id = me and at > now() - interval '1 hour') >= 5 then
    raise exception 'link_rate_limited';
  end if;
  h := encode(sha256(convert_to(upper(regexp_replace(coalesce(p_code, ''), '[^A-Za-z0-9]', '', 'g')), 'UTF8')), 'hex');
  select * into c from coach_clients where link_code = h and link_expires_at > now() and archived_at is null for update;
  if not found or exists (select 1 from coaches where id = c.coach_id and profile_id = me) then
    insert into coach_link_attempts (profile_id) values (me);
    delete from coach_link_attempts where at < now() - interval '1 day';
    return jsonb_build_object('error', 'link_invalid');
  end if;
  if exists (select 1 from coach_clients where coach_id = c.coach_id and profile_id = me) then raise exception 'link_already'; end if;
  if exists (select 1 from coaches k where k.id = c.coach_id and players_blocked(k.profile_id, me)) then raise exception 'blocked'; end if;
  update coach_clients set profile_id = me, link_code = null, link_expires_at = null where id = c.id;
  return jsonb_build_object('coach', (select p.name from coaches k join profiles p on p.id = k.profile_id where k.id = c.coach_id));
end $$;

-- ------------------------------------------------------------------ F. lessons
create table if not exists lessons (
  id uuid primary key default gen_random_uuid(),
  -- WS2 retention: when a coach's account is deleted the lessons and their money rows stay, without the coach (null)
  -- and without names (the coach's clients are deleted with the coach; participants keep only amounts)
  coach_id uuid references coaches(id) on delete set null,
  kind text not null check (kind in ('individual', 'group')),
  sport sport not null references sports(code),
  during tstzrange not null,
  capacity int not null check (capacity between 1 and 50),
  place_club_id uuid references clubs(id) on delete set null,
  place_text text check (char_length(place_text) <= 200),
  booking_id uuid references bookings(id) on delete set null,
  status text not null default 'scheduled' check (status in ('scheduled', 'cancelled', 'requested')),
  source text not null default 'coach' check (source in ('coach', 'player')),
  note text check (char_length(note) <= 1000),
  rev int not null default 1,
  cancel_reason text check (char_length(cancel_reason) <= 300),
  cancelled_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (kind = 'group' or capacity = 1),
  check (not isempty(during) and lower(during) < upper(during) and upper(during) - lower(during) <= interval '12 hours'),
  constraint lessons_no_overlap exclude using gist (coach_id with =, during with &&) where (status <> 'cancelled')
);
create index if not exists lessons_coach_time on lessons (coach_id, lower(during));
create index if not exists lessons_booking on lessons (booking_id) where booking_id is not null;

create table if not exists lesson_participants (
  id uuid primary key default gen_random_uuid(),
  lesson_id uuid not null references lessons(id) on delete cascade,
  client_id uuid references coach_clients(id) on delete set null,
  status text not null default 'in' check (status in ('in', 'left', 'removed')),
  price_usd numeric(8,2) not null check (price_usd between 0 and 1000),
  paid_usd numeric(8,2) not null default 0 check (paid_usd >= 0),
  paid_method text check (paid_method in ('cash', 'transfer', 'other')),
  paid_at timestamptz,
  attended boolean,
  rev int not null default 1,
  created_at timestamptz not null default now(),
  check (paid_usd <= price_usd)
);
create unique index if not exists lesson_participants_once on lesson_participants (lesson_id, client_id) where client_id is not null;
alter table notifications add column if not exists lesson_id uuid references lessons(id) on delete cascade;

alter table lessons enable row level security;
alter table lesson_participants enable row level security;
revoke all on lessons, lesson_participants from anon, authenticated;
grant select on lessons, lesson_participants to authenticated;
-- a player reaches a lesson only through their own participant row (a linked client)
create or replace function lesson_is_mine(p_lesson uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from lesson_participants lp join coach_clients c on c.id = lp.client_id
                  where lp.lesson_id = p_lesson and lp.status = 'in' and c.profile_id = auth.uid());
$$;
revoke all on function lesson_is_mine(uuid) from public, anon;
grant execute on function lesson_is_mine(uuid) to authenticated;
drop policy if exists "lessons: coach or participant" on lessons;
create policy "lessons: coach or participant" on lessons for select to authenticated using (coach_id = my_coach_id() or lesson_is_mine(id));
-- the player's own participant row: through a definer check (the client list itself stays the coach's only)
create or replace function coach_client_is_me(p_client uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from coach_clients c where c.id = p_client and c.profile_id = auth.uid());
$$;
revoke all on function coach_client_is_me(uuid) from public, anon;
grant execute on function coach_client_is_me(uuid) to authenticated;
drop policy if exists "lesson_participants: coach or self" on lesson_participants;
create policy "lesson_participants: coach or self" on lesson_participants for select to authenticated
  using (exists (select 1 from lessons l where l.id = lesson_id and l.coach_id = my_coach_id())
         or (status = 'in' and coach_client_is_me(client_id)));

-- notices to the lesson's linked participants (Bell; push category 'lessons', fixed text)
create or replace function lesson_notify(p_lesson uuid, p_kind text, p_body text, p_except uuid default null) returns void
language sql security definer set search_path = public as $$
  insert into notifications (profile_id, kind, body, lesson_id)
  select distinct c.profile_id, p_kind, p_body, p_lesson from lesson_participants lp join coach_clients c on c.id = lp.client_id
   where lp.lesson_id = p_lesson and lp.status = 'in' and c.profile_id is not null and c.profile_id is distinct from p_except;
$$;
revoke all on function lesson_notify(uuid, text, text, uuid) from public, anon, authenticated;

create or replace function lesson_when(r tstzrange) returns text
language sql immutable set search_path = public as $$
  select to_char(lower(r) at time zone 'Asia/Beirut', 'Dy DD Mon, HH24:MI');
$$;
revoke all on function lesson_when(tstzrange) from public, anon, authenticated;

-- a linked court booking must be the coach's own, confirmed, at a court, and cover the lesson
create or replace function lesson_booking_ok(p_coach uuid, p_booking uuid, p_during tstzrange) returns boolean
language sql stable security definer set search_path = public as $$
  select p_booking is null or exists (select 1 from bookings b join coaches c on c.id = p_coach
     where b.id = p_booking and b.player_id = c.profile_id and b.court_id is not null and b.status = 'confirmed'
       and b.period @> p_during);
$$;
revoke all on function lesson_booking_ok(uuid, uuid, tstzrange) from public, anon, authenticated;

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

create or replace function update_lesson(p_lesson uuid, p_rev int, p_start timestamptz, p_minutes int, p_capacity int,
                                         p_place_club uuid, p_place_text text, p_booking uuid, p_note text) returns int
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); l lessons%rowtype; r tstzrange; n int; cur uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  -- Lock order (staging review, 18 Dec): bookings BEFORE the lesson, the same order as a booking cancellation (the
  -- booking row, then its trigger's lessons). The lesson's current and new bookings are locked first (by id), then the
  -- lesson; a link that changed in between is a stale screen. The opposite order could deadlock with a cancellation.
  select booking_id into cur from lessons where id = p_lesson and coach_id = me;
  if not found then raise exception 'not_found'; end if;
  perform 1 from bookings where id in (cur, p_booking) order by id for share;
  select * into l from lessons where id = p_lesson and coach_id = me for update;
  if not found then raise exception 'not_found'; end if;
  if l.rev <> p_rev or l.booking_id is distinct from cur then raise exception 'stale_lesson'; end if;
  if l.status <> 'scheduled' then raise exception 'lesson_cancelled'; end if;
  if lower(l.during) < now() then raise exception 'lesson_past'; end if;
  if p_start < now() then raise exception 'lesson_in_past'; end if;
  if p_minutes < 15 or p_minutes > 480 then raise exception 'bad_lesson_length'; end if;
  r := tstzrange(p_start, p_start + make_interval(mins => p_minutes), '[)');
  select count(*) into n from lesson_participants where lesson_id = p_lesson and status = 'in';
  if l.kind = 'group' and (p_capacity is null or p_capacity < n) then raise exception 'lesson_capacity_below_participants'; end if;
  -- the bookings are already locked (above): a cancellation committed before is seen here; one after waits for this
  -- lesson and its trigger then unlinks it
  if not lesson_booking_ok(me, p_booking, r) then raise exception 'lesson_booking_invalid'; end if;
  begin
    update lessons set during = r, capacity = case when kind = 'individual' then 1 else p_capacity end, place_club_id = p_place_club,
           place_text = nullif(btrim(coalesce(p_place_text, '')), ''), booking_id = p_booking, note = nullif(btrim(coalesce(p_note, '')), ''),
           rev = rev + 1, updated_at = now()
     where id = p_lesson;
  exception when exclusion_violation then raise exception 'lesson_overlap';
  end;
  if r <> l.during or p_place_club is distinct from l.place_club_id or nullif(btrim(coalesce(p_place_text, '')), '') is distinct from l.place_text then
    perform lesson_notify(p_lesson, 'lesson_update', 'Your lesson changed: ' || lesson_when(r));
  end if;
  return l.rev + 1;
exception when check_violation then raise exception 'bad_lesson';
end $$;

create or replace function cancel_lesson(p_lesson uuid, p_rev int, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); l lessons%rowtype;
begin
  if me is null then raise exception 'not_a_coach'; end if;
  select * into l from lessons where id = p_lesson and coach_id = me for update;
  if not found then raise exception 'not_found'; end if;
  if l.rev <> p_rev then raise exception 'stale_lesson'; end if;
  if l.status = 'cancelled' then raise exception 'lesson_cancelled'; end if;
  update lessons set status = 'cancelled', cancelled_at = now(), cancel_reason = nullif(left(btrim(coalesce(p_reason, '')), 300), ''),
         rev = rev + 1, updated_at = now() where id = p_lesson;
  if upper(l.during) > now() then perform lesson_notify(p_lesson, 'lesson_cancelled', 'Lesson cancelled: ' || lesson_when(l.during)); end if;
end $$;

-- ------------------------------------------------------------------ G. participants
create or replace function add_lesson_participant(p_lesson uuid, p_client uuid, p_price numeric) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); l lessons%rowtype; n int; r uuid; prof uuid;
begin
  if me is null or not coach_can_work(me) then raise exception 'not_a_coach'; end if;
  select * into l from lessons where id = p_lesson and coach_id = me for update;   -- capacity under this lock
  if not found then raise exception 'not_found'; end if;
  if l.status <> 'scheduled' then raise exception 'lesson_cancelled'; end if;
  if upper(l.during) < now() then raise exception 'lesson_past'; end if;
  if p_price is null or p_price < 0 or p_price > 1000 then raise exception 'bad_price'; end if;
  select profile_id into prof from coach_clients where id = p_client and coach_id = me and archived_at is null;
  if not found then raise exception 'not_found'; end if;
  if prof is not null and (players_blocked(auth.uid(), prof) or club_powers_barred(prof)) then raise exception 'blocked'; end if;
  select count(*) into n from lesson_participants where lesson_id = p_lesson and status = 'in';
  if exists (select 1 from lesson_participants where lesson_id = p_lesson and client_id = p_client) then
    update lesson_participants set status = 'in', rev = rev + 1 where lesson_id = p_lesson and client_id = p_client and status <> 'in' returning id into r;
    if r is null then raise exception 'already_in_lesson'; end if;
  end if;
  if n >= l.capacity then raise exception 'lesson_full'; end if;
  if r is null then
    insert into lesson_participants (lesson_id, client_id, price_usd) values (p_lesson, p_client, round(p_price, 2)) returning id into r;
  end if;
  update lessons set rev = rev + 1, updated_at = now() where id = p_lesson;
  if prof is not null then
    insert into notifications (profile_id, kind, body, lesson_id) values (prof, 'lesson_update', 'You were added to a lesson: ' || lesson_when(l.during), p_lesson);
  end if;
  return r;
end $$;

create or replace function remove_lesson_participant(p_lesson uuid, p_client uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id(); l lessons%rowtype; prof uuid;
begin
  if me is null then raise exception 'not_a_coach'; end if;
  select * into l from lessons where id = p_lesson and coach_id = me for update;
  if not found then raise exception 'not_found'; end if;
  update lesson_participants set status = 'removed', rev = rev + 1 where lesson_id = p_lesson and client_id = p_client and status = 'in';
  if not found then raise exception 'not_found'; end if;
  update lessons set rev = rev + 1, updated_at = now() where id = p_lesson;
  select profile_id into prof from coach_clients where id = p_client;
  if prof is not null and upper(l.during) > now() and l.status = 'scheduled' then
    insert into notifications (profile_id, kind, body, lesson_id) values (prof, 'lesson_cancelled', 'You were removed from a lesson: ' || lesson_when(l.during), p_lesson);
  end if;
end $$;

-- the player leaves a future lesson; the coach is told
create or replace function leave_lesson(p_lesson uuid) returns void
language plpgsql security definer set search_path = public as $$
declare l lessons%rowtype; coach_prof uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into l from lessons where id = p_lesson for update;
  if not found or not lesson_is_mine(p_lesson) then raise exception 'not_found'; end if;
  if upper(l.during) < now() then raise exception 'lesson_past'; end if;
  update lesson_participants lp set status = 'left', rev = rev + 1 from coach_clients c
   where lp.lesson_id = p_lesson and c.id = lp.client_id and c.profile_id = auth.uid() and lp.status = 'in';
  update lessons set rev = rev + 1, updated_at = now() where id = p_lesson;
  select profile_id into coach_prof from coaches where id = l.coach_id;
  insert into notifications (profile_id, kind, body, lesson_id)
  values (coach_prof, 'lesson_left', coalesce((select name from profiles where id = auth.uid()), 'A player') || ' left your lesson: ' || lesson_when(l.during), p_lesson);
end $$;

-- payment record (nothing is charged): the amount paid so far for this participant, its method; past lessons too
create or replace function set_lesson_payment(p_participant uuid, p_paid numeric, p_method text) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := my_coach_id();
begin
  if me is null then raise exception 'not_a_coach'; end if;
  if p_paid is null or p_paid < 0 then raise exception 'bad_amount'; end if;
  if p_paid > 0 and p_method not in ('cash', 'transfer', 'other') then raise exception 'bad_method'; end if;
  update lesson_participants lp set paid_usd = round(p_paid, 2), paid_method = case when p_paid > 0 then p_method end,
         paid_at = case when p_paid > 0 then now() end, rev = lp.rev + 1
    from lessons l where lp.id = p_participant and l.id = lp.lesson_id and l.coach_id = me;
  if not found then raise exception 'not_found'; end if;
exception when check_violation then raise exception 'paid_above_price';
end $$;
create or replace function set_lesson_attendance(p_participant uuid, p_attended boolean) returns void
language plpgsql security definer set search_path = public as $$
begin
  update lesson_participants lp set attended = p_attended, rev = lp.rev + 1 from lessons l
   where lp.id = p_participant and l.id = lp.lesson_id and l.coach_id = my_coach_id();
  if not found then raise exception 'not_found'; end if;
end $$;

-- ------------------------------------------------------------------ H. money (server totals, Asia/Beirut days)
-- WS2: what is due counts only lessons that take place (scheduled) and participants still in them; what was COLLECTED
-- counts every payment recorded on the period's lessons, including lessons cancelled later and participants removed
-- or gone (money already received is never hidden); collected_cancelled_usd is the part of it on those (a possible
-- refund the coach settles outside MatchSlot).
drop function if exists coach_revenue(date, date);
create function coach_revenue(p_from date, p_to date)
returns table (lessons int, participants int, earned_usd numeric, paid_usd numeric, unpaid_usd numeric, unpaid_count int, collected_cancelled_usd numeric)
language sql stable security definer set search_path = public as $$
  with rows as (
    select l.id lesson, l.status = 'scheduled' and lp.status = 'in' active, lp.price_usd, lp.paid_usd
      from lessons l join lesson_participants lp on lp.lesson_id = l.id
     where l.coach_id = my_coach_id() and (lower(l.during) at time zone 'Asia/Beirut')::date between p_from and p_to)
  select count(distinct lesson) filter (where active)::int, count(*) filter (where active)::int,
         coalesce(sum(price_usd) filter (where active), 0), coalesce(sum(paid_usd), 0),
         coalesce(sum(price_usd - paid_usd) filter (where active), 0), (count(*) filter (where active and paid_usd < price_usd))::int,
         coalesce(sum(paid_usd) filter (where not active), 0)
    from rows;
$$;

-- the player's lessons: their own price and payment only, never other participants
create or replace function my_lessons(p_from timestamptz default now() - interval '30 days') returns table (
  lesson_id uuid, starts_at timestamptz, ends_at timestamptz, kind text, sport text, status text, coach_id uuid, coach_name text,
  place_club text, place_text text, price_usd numeric, paid_usd numeric)
language sql stable security definer set search_path = public as $$
  select l.id, lower(l.during), upper(l.during), l.kind, l.sport, l.status, l.coach_id, p.name, k.name, l.place_text, lp.price_usd, lp.paid_usd
    from lesson_participants lp join coach_clients c on c.id = lp.client_id and c.profile_id = auth.uid()
    join lessons l on l.id = lp.lesson_id join coaches co on co.id = l.coach_id join profiles p on p.id = co.profile_id
    left join clubs k on k.id = l.place_club_id
   where lp.status = 'in' and upper(l.during) >= p_from
   order by lower(l.during);
$$;

-- a cancelled court booking never cancels a lesson: the link goes and the coach is told
create or replace function lesson_booking_cancelled() returns trigger
language plpgsql security definer set search_path = public as $$
declare l record;
begin
  if new.status is distinct from old.status and new.status not in ('confirmed', 'pending') then
    for l in select id, coach_id, during from lessons where booking_id = new.id and status = 'scheduled' loop
      update lessons set booking_id = null, rev = rev + 1, updated_at = now() where id = l.id;
      insert into notifications (profile_id, kind, body, lesson_id)
      select c.profile_id, 'lesson_booking_unlinked', 'The court booking for your lesson was cancelled; the lesson is kept: ' || lesson_when(l.during), l.id
        from coaches c where c.id = l.coach_id;
    end loop;
  end if;
  return new;
end $$;
revoke all on function lesson_booking_cancelled() from public, anon, authenticated, service_role;
drop trigger if exists bookings_lesson_unlink on bookings;
create trigger bookings_lesson_unlink after update of status on bookings for each row execute function lesson_booking_cancelled();

-- ------------------------------------------------------------------ I. push: lessons, coach applications
create or replace function push_category(p_kind text) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind in ('booking_confirmed', 'booking_changed', 'booking_cancelled', 'booking_cancelled_platform') then 'bookings'
    when p_kind in ('join_request', 'join_accepted', 'join_declined', 'player_removed', 'player_left', 'player_joined',
                    'match_cancelled', 'match_full_waiting', 'booking_moved', 'booking_unlinked', 'court_resolved', 'court_lost') then 'games'
    -- 0157: account events; no preference of their own (they follow only the phone's permission, like the Bell)
    when p_kind in ('club_application', 'club_application_submitted', 'photo_approved', 'photo_declined',
                    'coach_application', 'coach_application_submitted') then 'account'
    -- 0159: lessons (a Lessons switch in the preferences is a later app change; until then the phone's permission)
    when p_kind in ('lesson_update', 'lesson_cancelled', 'lesson_left', 'lesson_booking_unlinked') then 'lessons'
  end;
$$;
create or replace function push_text(p_kind text, p_grouped boolean default false) returns text
language sql immutable set search_path = public as $$
  select case
    when p_kind = 'chat' and p_grouped then 'You have new messages.'
    when p_kind = 'chat' then 'You have a new message.'
    when push_category(p_kind) = 'games' then 'You have a game update.'
    when push_category(p_kind) = 'bookings' then 'You have a booking update.'
    when push_category(p_kind) = 'account' then 'You have an account update.'
    when push_category(p_kind) = 'lessons' then 'You have a lesson update.'
  end;
$$;
do $$
declare def text; old text := '''a'', n.application_id, ''c'', n.club_id'; new text; k int;
begin
  def := pg_get_functiondef('claim_push_work(integer)'::regprocedure);
  new := old || ', ''l'', n.lesson_id, ''ca'', n.coach_application_id';
  k := (length(def) - length(replace(def, old, ''))) / length(old);
  if k <> 1 then raise exception '0159: claim_push_work payload: % occurrences', k; end if;
  execute replace(def, old, new);
end $$;

-- ------------------------------------------------------------------ J. visibility: independent coaches
create or replace function coach_visible_to_me(p_coach uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select coach_profile_listable(p_coach) and (
    exists (select 1 from coaches c where c.id = p_coach and c.independent_at is not null)
    or exists (select 1 from coach_clubs cc join clubs k on k.id = cc.club_id
                where cc.coach_id = p_coach and cc.status = 'approved' and club_id_readable_by_me(k.id)));
$$;
create or replace function coaches_directory(p_governorate text default null, p_district text default null)
returns table (coach_id uuid, name text, sports sport[], levels player_level[], price_usd numeric, whatsapp text, club_id uuid, club_name text, club_slug text, town text)
language sql stable security definer set search_path = public as $$
  select * from (
    select c.id, p.name, c.sports, c.levels, c.price_usd, c.whatsapp, cl.id, cl.name, cl.slug, tw.name_en
      from coaches c
      join profiles p on p.id = c.profile_id
      join coach_clubs cc on cc.coach_id = c.id and cc.status = 'approved'
      join clubs cl on cl.id = cc.club_id and cl.active and club_visible_to_me(cl.id, cl.is_demo) and cl.fixture_retired_at is null
      left join towns tw on tw.id = cl.town_id
      left join districts d on d.code = tw.district_code
     where auth.uid() is not null and coach_profile_listable(c.id)
       and (p_governorate is null or d.governorate_code = p_governorate)
       and (p_district is null or d.code = p_district)
    union all
    -- 0159: independently approved coaches, once each, at their own town (no club)
    select c.id, p.name, c.sports, c.levels, c.price_usd, c.whatsapp, null::uuid, null::text, null::text, tw.name_en
      from coaches c
      join profiles p on p.id = c.profile_id
      left join towns tw on tw.id = c.town_id
      left join districts d on d.code = tw.district_code
     where auth.uid() is not null and c.independent_at is not null and coach_profile_listable(c.id)
       and (p_governorate is null or d.governorate_code = p_governorate)
       and (p_district is null or d.code = p_district)
  ) x order by 2, 8 nulls first;
$$;

-- ------------------------------------------------------------------ grants
do $$
declare f text;
begin
  foreach f in array array[
    'submit_coach_application(uuid,integer,jsonb)', 'withdraw_coach_application(uuid,integer)', 'my_coach_application()',
    'admin_decide_coach_application(uuid,text,text,integer)', 'admin_coach_applications(text)',
    'save_coach_offering(uuid,text,text,integer,numeric,integer)', 'remove_coach_offering(uuid)',
    'save_coach_qualification(uuid,text,text,integer)', 'remove_coach_qualification(uuid)',
    'set_coach_hours(jsonb)', 'set_coach_day(date,boolean,time without time zone,time without time zone)',
    'save_coach_client(uuid,text,text,text)', 'archive_coach_client(uuid,boolean)', 'coach_client_link_code(uuid)', 'accept_coach_client_link(text)',
    'create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)',
    'update_lesson(uuid,integer,timestamp with time zone,integer,integer,uuid,text,uuid,text)', 'cancel_lesson(uuid,integer,text)',
    'add_lesson_participant(uuid,uuid,numeric)', 'remove_lesson_participant(uuid,uuid)', 'leave_lesson(uuid)',
    'set_lesson_payment(uuid,numeric,text)', 'set_lesson_attendance(uuid,boolean)',
    'coach_revenue(date,date)', 'my_lessons(timestamp with time zone)'] loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;
