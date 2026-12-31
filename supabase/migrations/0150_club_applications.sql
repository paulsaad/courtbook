-- 0150 (16 Dec, 0.9.0 club-first onboarding; Paul's brief WS3–WS6) — self-service club applications, MatchSlot's review,
-- owner publication after approval, and the administrator notification outbox. Apply with psql -1 (no BEGIN/COMMIT of
-- its own: the applier's transaction also writes the staging_meta.applied record).
--
-- Two ways a club comes to MatchSlot, ONE approval of legitimacy each:
--   1. Paul creates the club (the admin page, unchanged) and assigns its first owner by email (0140/0148, unchanged), or
--      the owner applies for that existing club (kind 'claim' below);
--   2. anyone signed in applies for a NEW club (kind 'new_club'): club details, location and contact, ownership
--      verification. Paul reviews it on the admin dashboard and approves, rejects or asks for changes, with a reason.
-- Approval (admin_decide_club_application) creates the club unpublished (or, for a claim, takes the existing one),
-- records MatchSlot's approval of its legitimacy, and makes the applicant its owner — in one transaction, logged. The
-- owner then configures the club with the existing screens and PUBLISHES it themself (club_set_published) once every
-- required readiness item passes. Approval never publishes; an unapproved or unconfigured club is never public
-- (0081/0148 guards, unchanged) and a player cannot book an unpublished club (unchanged).
--
-- Safety properties (each tested in supabase/tests/club090/club_applications.sh):
--   * choosing "Club Owner" grants nothing: membership comes only from an approved application or Paul's assignment;
--   * applications and verification details are readable only by their applicant and by platform admins (no table
--     access at all for clients; functions only);
--   * duplicates: one open application per applicant per club name and country; a new club whose name matches an
--     existing club is never created ('duplicate_club'); competing applications are shown to Paul side by side;
--   * no silent ownership overwrite: a claim on a club that already has an owner is refused ('club_has_owner');
--   * no self-approval ('self_approval'), no approval by a non-admin or a barred admin, no decision on a stale view
--     ('stale_revision'), no second decision (row lock + state check): concurrent and repeated approvals are safe;
--   * every submission, decision, club creation and owner assignment is recorded (club_application_events, append only;
--     club_access_log for the club);
--   * each submission queues exactly one email to Paul (dedupe key); delivery is retried with back-off and failures are
--     visible on the dashboard; the email carries a summary and a link to the signed-in dashboard, never a decision link.

-- ------------------------------------------------------------------ countries (country-aware, Lebanon enabled)
create table if not exists club_countries (
  code text primary key check (code ~ '^[A-Z]{2}$'),
  name text not null,
  enabled boolean not null default false,
  timezone text not null,
  phone_prefix text not null check (phone_prefix ~ '^\+[0-9]{1,4}$'),
  min_lat numeric(9,6) not null, max_lat numeric(9,6) not null,
  min_lng numeric(9,6) not null, max_lng numeric(9,6) not null
);
insert into club_countries (code, name, enabled, timezone, phone_prefix, min_lat, max_lat, min_lng, max_lng)
values ('LB', 'Lebanon', true, 'Asia/Beirut', '+961', 33, 35, 35, 37)
on conflict (code) do nothing;
alter table club_countries enable row level security;
drop policy if exists "club_countries: read" on club_countries;
create policy "club_countries: read" on club_countries for select using (true);
revoke all on club_countries from anon, authenticated;
grant select on club_countries to authenticated;   -- signed-in only: the public tables (core I7) stay as they are

alter table clubs add column if not exists country text not null default 'LB' references club_countries(code);

-- ------------------------------------------------------------------ applications
create table if not exists club_applications (
  id uuid primary key default gen_random_uuid(),
  applicant uuid not null references profiles(id),
  kind text not null default 'new_club' check (kind in ('new_club', 'claim')),
  target_club uuid references clubs(id),
  status text not null default 'draft' check (status in ('draft', 'submitted', 'changes_requested', 'approved', 'rejected', 'withdrawn')),
  revision int not null default 0 check (revision >= 0),
  -- step 1: club details
  country text not null default 'LB' references club_countries(code),
  club_name text check (char_length(club_name) between 2 and 80),
  sports text[] not null default '{}' check (cardinality(sports) <= 10),
  description text check (char_length(description) <= 600),
  -- step 2: location and contact
  town_id uuid references towns(id),
  address text check (char_length(address) <= 200),
  lat numeric(9,6), lng numeric(9,6),
  phone text check (phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  email text check (char_length(email) <= 120 and email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  website text check (char_length(website) <= 200 and website ~* '^https://'),
  social text check (char_length(social) <= 200),
  -- step 3: ownership verification
  applicant_name text check (char_length(applicant_name) between 2 and 80),
  applicant_phone text check (applicant_phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  relationship text check (relationship in ('owner', 'co_owner', 'authorized_manager')),
  verification_method text check (verification_method in ('registration_number', 'official_page_code', 'club_phone_callback', 'other')),
  evidence text check (char_length(evidence) <= 600),
  -- Paul (16 Dec): a mandatory declaration, saved with step 3: the applicant confirms their authority to act for the club
  -- and that the information is accurate (wording version in declaration_version). MatchSlot still verifies independently.
  declaration_at timestamptz,
  declaration_version text check (declaration_version in ('v1')),
  check ((declaration_at is null) = (declaration_version is null)),
  verification_code text not null default upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8)),
  -- MatchSlot's decision
  submitted_at timestamptz, decided_at timestamptz, decided_by uuid references profiles(id),
  decision_reason text check (char_length(decision_reason) <= 600),
  verified_by_method text check (verified_by_method in ('registration_number', 'official_page_code', 'club_phone_callback', 'in_person', 'other')),
  club_id uuid references clubs(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  erased_at timestamptz,
  -- a client's id for the first save: a retry after a lost answer finds the same application (Aux's #510 design)
  request_id uuid,
  check ((lat is null) = (lng is null)),
  check ((kind = 'claim') = (target_club is not null)),
  check (status <> 'approved' or club_id is not null),
  check (status not in ('approved', 'rejected', 'changes_requested') or (decided_at is not null and decided_by is not null and decision_reason is not null))
);
-- the name as a duplicate check sees it: lower case, without spaces or punctuation (any script)
create or replace function club_name_key(p text) returns text language sql immutable as $$
  select nullif(regexp_replace(lower(btrim(coalesce(p, ''))), '[[:space:][:punct:]]+', '', 'g'), '') $$;
revoke all on function club_name_key(text) from public, anon, authenticated;
alter table club_applications add column if not exists name_key text generated always as (club_name_key(club_name)) stored;
-- one open application per applicant per club name and country (a double click or a second tab cannot open two)
create unique index if not exists club_applications_request on club_applications (applicant, request_id) where request_id is not null;
create unique index if not exists club_applications_one_open
  on club_applications (applicant, country, name_key) where status in ('draft', 'submitted', 'changes_requested') and name_key is not null;
create unique index if not exists club_applications_one_open_claim
  on club_applications (applicant, target_club) where status in ('draft', 'submitted', 'changes_requested') and target_club is not null;
create index if not exists club_applications_name on club_applications (country, name_key);
create index if not exists club_applications_status on club_applications (status, submitted_at);
alter table club_applications enable row level security;   -- no policy: clients go through the functions below
revoke all on club_applications from anon, authenticated;
drop trigger if exists club_applications_closing on club_applications;
create trigger club_applications_closing before insert on club_applications for each row
  execute function block_new_activity_after_deletion_request('applicant');

-- the audit log of every application (append only)
create table if not exists club_application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references club_applications(id),
  at timestamptz not null default now(),
  actor uuid references profiles(id),
  actor_kind text not null check (actor_kind in ('applicant', 'admin', 'system')),
  action text not null check (action in ('created', 'updated', 'submitted', 'withdrawn', 'changes_requested', 'approved',
                                         'rejected', 'club_created', 'owner_assigned', 'notified', 'notify_failed', 'erased', 'viewed')),
  revision int,
  reason text check (char_length(reason) <= 600)
);
create index if not exists club_application_events_app on club_application_events (application_id, id);
alter table club_application_events enable row level security;
revoke all on club_application_events from anon, authenticated;
create or replace function club_application_events_append_only() returns trigger language plpgsql as $$
begin raise exception 'append_only'; end $$;
revoke all on function club_application_events_append_only() from public, anon, authenticated;
drop trigger if exists club_application_events_append_only on club_application_events;
create trigger club_application_events_append_only before update or delete on club_application_events
  for each row execute function club_application_events_append_only();

-- ------------------------------------------------------------------ the administrator notification outbox
create table if not exists admin_notifications (
  id uuid primary key default gen_random_uuid(),
  kind text not null check (kind in ('club_application_submitted')),
  application_id uuid references club_applications(id),
  dedupe_key text not null unique,
  status text not null default 'pending' check (status in ('pending', 'sent', 'dead')),
  attempts int not null default 0,
  next_attempt_at timestamptz not null default now(),
  lease_until timestamptz,
  lease_token uuid,
  last_error text check (last_error is null or last_error ~ '^[a-z0-9_:.-]{1,80}$'),
  created_at timestamptz not null default now(),
  sent_at timestamptz
);
create index if not exists admin_notifications_due on admin_notifications (status, next_attempt_at);
alter table admin_notifications enable row level security;
revoke all on admin_notifications from anon, authenticated;

-- ------------------------------------------------------------------ internal helpers
create or replace function club_app_log(p_app uuid, p_kind text, p_action text, p_reason text default null) returns void
language sql security definer set search_path = public as $$
  insert into club_application_events (application_id, actor, actor_kind, action, revision, reason)
  select p_app, auth.uid(), p_kind, p_action, a.revision, left(p_reason, 600) from club_applications a where a.id = p_app $$;
revoke all on function club_app_log(uuid, text, text, text) from public, anon, authenticated;

create or replace function club_app_admin() returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and is_admin() and not club_powers_barred(auth.uid()) $$;
revoke all on function club_app_admin() from public, anon, authenticated;

-- what is still missing before an application can be submitted (null = complete)
create or replace function club_application_missing(a club_applications) returns text
language plpgsql stable security definer set search_path = public as $$
declare m text[] := '{}'; c club_countries%rowtype;
begin
  select * into c from club_countries where code = a.country;
  if not found or not c.enabled then m := array_append(m, 'country'); end if;
  if a.kind = 'new_club' then
    if a.club_name is null then m := array_append(m, 'club_name'); end if;
    if cardinality(a.sports) = 0 then m := array_append(m, 'sports'); end if;
    if a.address is null and a.town_id is null then m := array_append(m, 'address'); end if;
    if a.phone is null then m := array_append(m, 'phone'); end if;
  end if;
  if a.lat is not null and found and not (a.lat between c.min_lat and c.max_lat and a.lng between c.min_lng and c.max_lng) then
    m := array_append(m, 'map_point');
  end if;
  if a.applicant_name is null then m := array_append(m, 'applicant_name'); end if;
  if a.applicant_phone is null then m := array_append(m, 'applicant_phone'); end if;
  if a.relationship is null then m := array_append(m, 'relationship'); end if;
  if a.verification_method is null then m := array_append(m, 'verification_method'); end if;
  if nullif(btrim(coalesce(a.evidence, '')), '') is null then m := array_append(m, 'evidence'); end if;
  if a.declaration_at is null then m := array_append(m, 'declaration'); end if;
  return nullif(array_to_string(m, ', '), '');
end $$;
revoke all on function club_application_missing(club_applications) from public, anon, authenticated;

-- clubs and other applications this one may duplicate (for Paul and, without names of others, for the applicant)
create or replace function club_application_matches(p_app uuid)
returns table (match_kind text, ref uuid, name text, detail text)
language sql stable security definer set search_path = public as $$
  with a as (select * from club_applications where id = p_app)
  select 'club', c.id, c.name, case when c.active then 'published' else 'not published' end
    from clubs c, a where a.kind = 'new_club' and c.country = a.country and c.fixture_retired_at is null
     and club_name_key(c.name) = a.name_key
  union all
  select 'club_phone', c.id, c.name, 'same contact phone'
    from clubs c, a where a.phone is not null and c.contact_phone is not null and c.fixture_retired_at is null
     and regexp_replace(c.contact_phone, '[^0-9]', '', 'g') = regexp_replace(a.phone, '[^0-9]', '', 'g')
  union all
  select 'application', o.id, o.club_name, o.status
    from club_applications o, a where o.id <> a.id and o.country = a.country
     and ((o.name_key = a.name_key) or (o.target_club is not null and o.target_club = a.target_club))
     and o.status in ('submitted', 'changes_requested', 'approved')
$$;
revoke all on function club_application_matches(uuid) from public, anon, authenticated;

-- a free slug for a new club's name ('club' when the name has no Latin letters or digits)
create or replace function club_free_slug(p_name text) returns text
language plpgsql stable security definer set search_path = public as $$
declare base text := coalesce(nullif(btrim(regexp_replace(lower(coalesce(p_name, '')), '[^a-z0-9]+', '-', 'g'), '-'), ''), 'club');
        s text; n int := 1;
begin
  base := left(base, 50); s := base;
  while exists (select 1 from clubs where slug = s) loop n := n + 1; s := base || '-' || n; end loop;
  return s;
end $$;
revoke all on function club_free_slug(text) from public, anon, authenticated;

-- ------------------------------------------------------------------ the applicant
-- R3/R4 (Aux, review 16 Dec): who may apply or own a club: not restricted, 18+ confirmed, e-mail confirmed.
create or replace function club_applicant_problem(p uuid) returns text
language plpgsql stable security definer set search_path = public, auth as $$
begin
  if p is null then return 'not_authenticated'; end if;
  if club_powers_barred(p) then return 'restricted'; end if;
  if not exists (select 1 from profiles where id = p and age_confirmed_at is not null) then return 'age_not_confirmed'; end if;
  if not exists (select 1 from auth.users where id = p and email_confirmed_at is not null) then return 'email_not_confirmed'; end if;
  return null;
end $$;
revoke all on function club_applicant_problem(uuid) from public, anon, authenticated;

create or replace function club_applicant_check(p uuid) returns void
language plpgsql stable security definer set search_path = public as $$
declare problem text := club_applicant_problem(p);
begin
  if problem = 'restricted' then raise exception 'account_restricted'; end if;
  if problem is not null then raise exception '%', problem; end if;
end $$;
revoke all on function club_applicant_check(uuid) from public, anon, authenticated;

-- R5 (admin panel): MatchSlot names the verified owner of an authorised manager's club by e-mail; the panel shows who
-- that account is and whether it can own a club before approving. Admins only.
create or replace function admin_account_by_email(p_email text) returns jsonb
language plpgsql stable security definer set search_path = public, auth as $$
declare u uuid;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;
  select x.id into u from auth.users x where lower(x.email) = lower(btrim(coalesce(p_email, '')));
  if u is null then return null; end if;
  return jsonb_build_object('id', u, 'name', (select name from profiles where id = u), 'problem', club_applicant_problem(u),
                            'closing', deletion_requested(u) or club_powers_barred(u));
end $$;

-- Save one step of a draft (or of an application sent back for changes). Creates the draft when p_id is null.
-- p_data keys by step: 1 kind, target_club_slug, country, club_name, sports, description; 2 town_id, address, lat, lng,
-- phone, email, website, social; 3 applicant_name, applicant_phone, relationship, verification_method, evidence.
create or replace function club_application_save(p_id uuid, p_step int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype; o club_applications%rowtype; me uuid := auth.uid(); t uuid; v text; replay boolean := false;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  perform club_applicant_check(me);                                                    -- R3/R4
  if p_step not in (1, 2, 3) or p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'bad_value'; end if;
  if p_id is null and p_data ? 'request_id' then   -- a repeated first save (lost answer, double tap) continues the same application
    begin t := (p_data ->> 'request_id')::uuid; exception when invalid_text_representation then raise exception 'bad_value'; end;
    -- R7: two first saves with one request id at the same moment: the second waits for the first, then finds it
    perform pg_advisory_xact_lock(hashtextextended('club_application_request:' || me || ':' || t, 0));
    select id into p_id from club_applications where applicant = me and request_id = t;
    replay := p_id is not null;
  end if;
  if p_id is null then
    if p_step <> 1 then raise exception 'bad_value'; end if;
    if (select count(*) from club_applications where applicant = me and status in ('draft', 'submitted', 'changes_requested')) >= 3 then
      raise exception 'too_many_open_applications';
    end if;
    if (select count(*) from club_applications where applicant = me and created_at > now() - interval '1 day') >= 10 then
      raise exception 'too_many_applications_today';
    end if;
    insert into club_applications (applicant, request_id) values (me, nullif(p_data ->> 'request_id', '')::uuid) returning * into a;
    perform club_app_log(a.id, 'applicant', 'created');
  else
    select * into a from club_applications where id = p_id and applicant = me for update;
    if not found then raise exception 'not_found'; end if;
    if a.status not in ('draft', 'changes_requested') then raise exception 'not_editable'; end if;
    -- R6 (review 16 Dec, required; Aux's qualified first-save protection, b4c5c7ab, adopted): every edit of an existing
    -- application names the revision its screen saw; a save without it is refused, and one from a screen that has not
    -- seen the latest save is refused as stale.
    -- A repeated FIRST save (found by its request id, so it carries no revision) may only repeat itself: it is
    -- accepted while the application is still exactly that first save (revision 1); after any later edit it is
    -- refused as stale and never overwrites the newer edit.
    if replay then
      if p_step <> 1 then raise exception 'bad_value'; end if;
      if a.revision <> 1 then raise exception 'stale_revision'; end if;
      -- the same first save again: nothing is written, the draft is answered as it is (so any number of repeats,
      -- simultaneous or late, leave it exactly as the first one did)
      return jsonb_build_object('id', a.id, 'status', a.status, 'revision', a.revision, 'missing', club_application_missing(a),
                                'declared', a.declaration_at is not null, 'replayed', true);
    elsif not (p_data ? 'revision') then
      raise exception 'revision_required';
    elsif (p_data ->> 'revision') is distinct from a.revision::text then
      raise exception 'stale_revision';
    end if;
  end if;
  o := a;   -- the application as it was, to tell whether its details change (declaration reconfirmation)
  begin
    if p_step = 1 then
      a.kind := coalesce(p_data ->> 'kind', a.kind);
      if a.kind not in ('new_club', 'claim') then raise exception 'bad_value'; end if;
      if a.kind = 'claim' then
        select id into t from clubs where slug = p_data ->> 'target_club_slug' and fixture_retired_at is null and not is_demo;
        if t is null then raise exception 'club_not_found'; end if;
        if exists (select 1 from club_staff where club_id = t and role = 'owner') then raise exception 'club_has_owner'; end if;
        a.target_club := t;
        a.club_name := (select name from clubs where id = t);
      else
        a.target_club := null;
        a.club_name := nullif(btrim(p_data ->> 'club_name'), '');
      end if;
      a.country := coalesce(nullif(p_data ->> 'country', ''), a.country);
      if not exists (select 1 from club_countries where code = a.country and enabled) then raise exception 'country_not_available'; end if;
      a.sports := coalesce((select array_agg(distinct s order by s) from jsonb_array_elements_text(coalesce(p_data -> 'sports', '[]')) s), '{}');
      if exists (select 1 from unnest(a.sports) s where s not in (select code::text from sports)) then raise exception 'bad_sport'; end if;
      a.description := nullif(btrim(p_data ->> 'description'), '');
    elsif p_step = 2 then
      a.town_id := nullif(p_data ->> 'town_id', '')::uuid;
      a.address := nullif(btrim(p_data ->> 'address'), '');
      a.lat := nullif(p_data ->> 'lat', '')::numeric; a.lng := nullif(p_data ->> 'lng', '')::numeric;
      a.phone := nullif(btrim(p_data ->> 'phone'), '');
      a.email := nullif(lower(btrim(p_data ->> 'email')), '');
      a.website := nullif(btrim(p_data ->> 'website'), '');
      a.social := nullif(btrim(p_data ->> 'social'), '');
    else
      a.applicant_name := nullif(btrim(p_data ->> 'applicant_name'), '');
      a.applicant_phone := nullif(btrim(p_data ->> 'applicant_phone'), '');
      a.relationship := nullif(p_data ->> 'relationship', '');
      a.verification_method := nullif(p_data ->> 'verification_method', '');
      a.evidence := nullif(btrim(p_data ->> 'evidence'), '');
      -- the declaration is given (or withdrawn) with every step-3 save; never kept silently from an earlier one
      if coalesce(p_data ->> 'declaration', 'false') not in ('true', 'false') then raise exception 'bad_value'; end if;
      a.declaration_at := case when (p_data ->> 'declaration') = 'true' then now() end;
      a.declaration_version := case when (p_data ->> 'declaration') = 'true' then 'v1' end;
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'bad_value';
  end;
  -- Paul (16 Dec): a declaration covers the details it was given for. When the club's details or its location and
  -- contact change, it must be given again (step 3 asks for it on every save in any case).
  if p_step in (1, 2) and (o.kind, o.target_club, o.country, o.club_name, o.sports, o.description, o.town_id, o.address, o.lat,
                           o.lng, o.phone, o.email, o.website, o.social)
       is distinct from (a.kind, a.target_club, a.country, a.club_name, a.sports, a.description, a.town_id, a.address, a.lat,
                         a.lng, a.phone, a.email, a.website, a.social) then
    a.declaration_at := null; a.declaration_version := null;
  end if;
  update club_applications set kind = a.kind, target_club = a.target_club, country = a.country, club_name = a.club_name,
         sports = a.sports, description = a.description, town_id = a.town_id, address = a.address, lat = a.lat, lng = a.lng,
         phone = a.phone, email = a.email, website = a.website, social = a.social, applicant_name = a.applicant_name,
         applicant_phone = a.applicant_phone, relationship = a.relationship, verification_method = a.verification_method,
         evidence = a.evidence, declaration_at = a.declaration_at, declaration_version = a.declaration_version,
         revision = revision + 1, updated_at = now()     -- R6: every save is a new revision
   where id = a.id;
  if p_id is not null then perform club_app_log(a.id, 'applicant', 'updated', 'step ' || p_step); end if;
  select * into a from club_applications where id = a.id;
  return jsonb_build_object('id', a.id, 'status', a.status, 'revision', a.revision, 'missing', club_application_missing(a),
                            'declared', a.declaration_at is not null);
exception
  when unique_violation then raise exception 'application_already_open';
  when check_violation then raise exception 'bad_value';
  when foreign_key_violation then raise exception 'bad_value';
end $$;

-- Submit (or resubmit after changes). p_revision is the revision the applicant's screen shows: a repeated click or a
-- second tab answers the existing submission instead of submitting twice. Queues exactly one email to MatchSlot.
create or replace function club_application_submit(p_id uuid, p_revision int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype; me uuid := auth.uid(); missing text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select * into a from club_applications where id = p_id and applicant = me for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'submitted' and a.revision = p_revision + 1 then
    return jsonb_build_object('status', a.status, 'revision', a.revision, 'replayed', true);
  end if;
  if a.status not in ('draft', 'changes_requested') then raise exception 'not_editable'; end if;
  if a.revision <> p_revision then raise exception 'stale_revision'; end if;
  if deletion_requested(me) then raise exception 'account_deletion_requested'; end if;
  perform club_applicant_check(me);                                                    -- R3/R4
  missing := club_application_missing(a);
  if missing is not null then raise exception 'application_incomplete' using detail = missing; end if;
  if a.kind = 'claim' and exists (select 1 from club_staff where club_id = a.target_club and role = 'owner') then
    raise exception 'club_has_owner';
  end if;
  update club_applications set status = 'submitted', revision = revision + 1, submitted_at = now(), updated_at = now()
   where id = a.id returning * into a;
  perform club_app_log(a.id, 'applicant', 'submitted');
  insert into admin_notifications (kind, application_id, dedupe_key)
  values ('club_application_submitted', a.id, 'club_application_submitted:' || a.id || ':' || a.revision)
  on conflict (dedupe_key) do nothing;
  return jsonb_build_object('status', a.status, 'revision', a.revision, 'replayed', false);
end $$;

create or replace function club_application_withdraw(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into a from club_applications where id = p_id and applicant = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'withdrawn' then return 'withdrawn'; end if;
  if a.status not in ('draft', 'submitted', 'changes_requested') then raise exception 'not_editable'; end if;
  update club_applications set status = 'withdrawn', updated_at = now() where id = a.id;
  perform club_app_log(a.id, 'applicant', 'withdrawn');
  return 'withdrawn';
end $$;

-- The applicant's own applications (the status page)
create or replace function my_club_applications()
returns table (id uuid, kind text, status text, revision int, club_name text, country text, created_at timestamptz,
               submitted_at timestamptz, decided_at timestamptz, decision_reason text, club_slug text, missing text,
               relationship text)
language sql stable security definer set search_path = public as $$
  select a.id, a.kind, a.status, a.revision, a.club_name, a.country, a.created_at, a.submitted_at, a.decided_at,
         case when a.status in ('approved', 'rejected', 'changes_requested') then a.decision_reason end,
         (select slug from clubs where id = a.club_id), club_application_missing(a),
         a.relationship   -- review 16 Dec: an authorised manager's approval reads differently (the named owner owns it)
    from club_applications a where a.applicant = auth.uid() and a.erased_at is null
   order by a.created_at desc $$;

-- One of the applicant's own applications, every field they entered (never another person's)
create or replace function my_club_application(p_id uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select to_jsonb(a) - 'decided_by' - 'name_key' - 'verified_by_method'
         || jsonb_build_object('missing', club_application_missing(a),
                               'target_club_slug', (select slug from clubs where id = a.target_club),
                               'club_slug', (select slug from clubs where id = a.club_id),
                               'possible_duplicate', exists (select 1 from club_application_matches(a.id) m where m.match_kind = 'club'))
    from club_applications a where a.id = p_id and a.applicant = auth.uid() and a.erased_at is null $$;

-- Clubs a signed-in person may claim: published (or in service before 0.9.0), real (not demo, not a retired fixture)
-- and without an owner. Names and addresses only, which are public on the club page already.
create or replace function claimable_clubs() returns table (slug text, name text, town text)
language sql stable security definer set search_path = public as $$
  select c.slug, c.name, (select t.name_en from towns t where t.id = c.town_id)
    from clubs c
   where auth.uid() is not null and (c.active or c.in_service_before_090) and not c.is_demo and c.fixture_retired_at is null
     and not exists (select 1 from club_staff s where s.club_id = c.id and s.role = 'owner')
   order by c.name $$;

-- ------------------------------------------------------------------ MatchSlot (platform admins)
create or replace function admin_club_applications(p_status text default null)
returns table (id uuid, kind text, status text, revision int, club_name text, country text, town text, applicant_name text,
               submitted_at timestamptz, decided_at timestamptz, matches int, notify_status text, notify_error text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;
  return query
  select a.id, a.kind, a.status, a.revision, a.club_name, a.country, (select t.name_en from towns t where t.id = a.town_id),
         a.applicant_name, a.submitted_at, a.decided_at, (select count(*)::int from club_application_matches(a.id)),
         (select n.status from admin_notifications n where n.application_id = a.id order by n.created_at desc limit 1),
         (select n.last_error from admin_notifications n where n.application_id = a.id order by n.created_at desc limit 1)
    from club_applications a
   where a.status <> 'draft' and (p_status is null or a.status = p_status)
   order by (a.status = 'submitted') desc, a.submitted_at desc nulls last;
end $$;

-- One application for review: every field, the possible duplicates, the history and the email delivery. Reading it is
-- MatchSlot's work; it is recorded once per admin per day (verification details are personal data).
create or replace function admin_club_application(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare a club_applications%rowtype; email text;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;
  select * into a from club_applications where id = p_id and status <> 'draft';
  if not found then raise exception 'not_found'; end if;
  -- WS5: who opened the verification details is recorded (personal data), at most once per admin per 10 minutes
  if not exists (select 1 from club_application_events where application_id = a.id and action = 'viewed'
                  and actor = auth.uid() and at > now() - interval '10 minutes') then
    perform club_app_log(a.id, 'admin', 'viewed');
  end if;
  select u.email into email from auth.users u where u.id = a.applicant;
  return to_jsonb(a) - 'name_key'
    || jsonb_build_object(
         'applicant_account_email', email,
         'applicant_is_me', a.applicant = auth.uid(),
         'town', (select t.name_en from towns t where t.id = a.town_id),
         'target_club_slug', (select slug from clubs where id = a.target_club),
         'target_club_has_owner', exists (select 1 from club_staff where club_id = a.target_club and role = 'owner'),
         'club_slug', (select slug from clubs where id = a.club_id),
         'missing', club_application_missing(a),
         'matches', coalesce((select jsonb_agg(to_jsonb(m)) from club_application_matches(a.id) m), '[]'),
         'events', coalesce((select jsonb_agg(jsonb_build_object('at', e.at, 'actor_kind', e.actor_kind, 'action', e.action,
                                                                'revision', e.revision, 'reason', e.reason) order by e.id)
                               from club_application_events e where e.application_id = a.id), '[]'),
         'notifications', coalesce((select jsonb_agg(jsonb_build_object('status', n.status, 'attempts', n.attempts,
                                                                       'last_error', n.last_error, 'sent_at', n.sent_at,
                                                                       'next_attempt_at', n.next_attempt_at) order by n.created_at)
                                      from admin_notifications n where n.application_id = a.id), '[]'));
end $$;

-- The decision. p_decision: approve | reject | request_changes. p_revision: the revision on Paul's screen (a decision on
-- an older view is refused). p_verified_by: how the ownership was checked (required to approve).
create or replace function admin_decide_club_application(p_id uuid, p_decision text, p_reason text, p_revision int,
                                                         p_verified_by text default null, p_owner uuid default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype; c clubs%rowtype; me uuid := auth.uid(); new_club uuid; tz text; owner uuid; problem text;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;
  if p_decision not in ('approve', 'reject', 'request_changes') then raise exception 'bad_value'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;   -- R1
  select * into a from club_applications where id = p_id for update;
  if not found or a.status = 'draft' then raise exception 'not_found'; end if;
  if a.applicant = me then raise exception 'self_approval'; end if;
  if a.status <> 'submitted' then
    -- a repeat of the decision already taken (a double click, a lost answer) answers it; anything else is refused
    if a.revision = p_revision and ((p_decision = 'approve' and a.status = 'approved') or (p_decision = 'reject' and a.status = 'rejected')
        or (p_decision = 'request_changes' and a.status = 'changes_requested')) then
      return jsonb_build_object('status', a.status, 'club_slug', (select slug from clubs where id = a.club_id), 'replayed', true);
    end if;
    raise exception 'already_decided';
  end if;
  if a.revision <> p_revision then raise exception 'stale_revision'; end if;
  if p_decision = 'reject' then
    update club_applications set status = 'rejected', decided_at = now(), decided_by = me, decision_reason = btrim(p_reason), updated_at = now() where id = a.id;
    perform club_app_log(a.id, 'admin', 'rejected', p_reason);
    return jsonb_build_object('status', 'rejected', 'replayed', false);
  elsif p_decision = 'request_changes' then
    update club_applications set status = 'changes_requested', decided_at = now(), decided_by = me, decision_reason = btrim(p_reason), updated_at = now() where id = a.id;
    perform club_app_log(a.id, 'admin', 'changes_requested', p_reason);
    return jsonb_build_object('status', 'changes_requested', 'replayed', false);
  end if;
  -- approve
  if p_verified_by is null or p_verified_by not in ('registration_number', 'official_page_code', 'club_phone_callback', 'in_person', 'other') then
    raise exception 'verification_required';
  end if;
  if club_application_missing(a) is not null then raise exception 'application_incomplete'; end if;
  if deletion_requested(a.applicant) or club_powers_barred(a.applicant) then raise exception 'applicant_restricted'; end if;
  problem := club_applicant_problem(a.applicant);
  if problem is not null then raise exception 'applicant_%', problem; end if;                                   -- R3/R4
  -- R5: an owner or co-owner who applied becomes owner; an authorised manager never does. MatchSlot names the owner it
  -- verified (an existing account, not the applicant, not the admin), who must be eligible and not closing; the
  -- applicant is added as manager. The owner's profile row is locked first (the order account deletion uses), so the
  -- owner cannot start closing between this check and the assignment.
  if a.relationship = 'authorized_manager' then
    if p_owner is null then raise exception 'owner_required'; end if;
    if p_owner = a.applicant then raise exception 'owner_mismatch'; end if;
    if p_owner = me then raise exception 'self_assignment'; end if;
    owner := p_owner;
  else
    if p_owner is not null and p_owner <> a.applicant then raise exception 'owner_mismatch'; end if;
    owner := a.applicant;
  end if;
  perform 1 from profiles where id = owner for update;
  if not found then raise exception 'owner_not_found'; end if;
  if deletion_requested(owner) or club_powers_barred(owner) then raise exception 'owner_restricted'; end if;
  problem := club_applicant_problem(owner);
  if problem is not null then raise exception 'owner_%', problem; end if;
  perform set_config('club090.onboarding_write', 'on', true);
  if a.kind = 'claim' then
    select * into c from clubs where id = a.target_club for no key update;
    if not found or c.fixture_retired_at is not null or c.is_demo then raise exception 'club_not_found'; end if;
    perform lock_club_members(c.id);
    if exists (select 1 from club_staff where club_id = c.id and role = 'owner') then raise exception 'club_has_owner'; end if;
    new_club := c.id;
    if c.approved_at is null then
      update clubs set approved_at = now(), approved_by = me, approval_reason = left('club application ' || a.id || ': ' || btrim(p_reason), 600) where id = c.id;
      insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
      values (me, 'admin', c.id, null, 'club_approved', null, null, left('club application ' || a.id || ': ' || btrim(p_reason), 600));
    end if;
  else
    -- a new club: never a second club with the same name in the country (Paul rejects, asks for changes, or the
    -- applicant claims the existing club instead)
    perform pg_advisory_xact_lock(hashtext('club_name:' || a.country || ':' || a.name_key));
    if exists (select 1 from clubs where country = a.country and fixture_retired_at is null and club_name_key(name) = a.name_key) then
      raise exception 'duplicate_club';
    end if;
    select timezone into tz from club_countries where code = a.country;
    insert into clubs (name, slug, country, timezone, town_id, address, lat, lng, contact_phone, contact_email, description, active)
    values (a.club_name, club_free_slug(a.club_name), a.country, tz, a.town_id, a.address, a.lat, a.lng, a.phone, a.email,
            a.description, false)
    returning id into new_club;
    update clubs set approved_at = now(), approved_by = me, approval_reason = left('club application ' || a.id || ': ' || btrim(p_reason), 600)
     where id = new_club;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
    values (me, 'admin', new_club, null, 'club_approved', null, null, left('club application ' || a.id || ': ' || btrim(p_reason), 600));
    perform club_app_log(a.id, 'admin', 'club_created');
    perform lock_club_members(new_club);
  end if;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_staff (club_id, profile_id, role, created_by) values (new_club, owner, 'owner', me)
  on conflict (club_id, profile_id) do update set role = 'owner';
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (me, 'admin', new_club, owner, 'owner_assigned', null, 'owner', left('club application ' || a.id || ': ' || btrim(p_reason), 600));
  if owner <> a.applicant then   -- R5: the authorised manager joins as manager (never above it)
    insert into club_staff (club_id, profile_id, role, created_by) values (new_club, a.applicant, 'manager', me)
    on conflict (club_id, profile_id) do nothing;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
    values (me, 'admin', new_club, a.applicant, 'role_changed', null, 'manager', left('club application ' || a.id || ': authorised manager', 600));
  end if;
  update club_applications set status = 'approved', decided_at = now(), decided_by = me, decision_reason = btrim(p_reason),
         verified_by_method = p_verified_by, club_id = new_club, updated_at = now()
   where id = a.id;
  perform club_app_log(a.id, 'admin', 'owner_assigned');
  perform club_app_log(a.id, 'admin', 'approved', p_reason);
  return jsonb_build_object('status', 'approved', 'club_slug', (select slug from clubs where id = new_club), 'replayed', false);
end $$;

-- ------------------------------------------------------------------ the owner publishes (after MatchSlot's approval)
-- A club's owner makes it visible once MatchSlot has approved it and every required readiness item passes (the same
-- answer approval, the admin's publication and the direct-update guard give: club_publish_blockers), or hides it with a
-- reason. Bookings already made stay valid. Platform admins keep admin_set_club_published (unchanged).
create or replace function club_set_published(p_club uuid, p_published boolean, p_reason text default null) returns text
language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype; missing text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_published is null then raise exception 'bad_value'; end if;
  select * into c from clubs where id = p_club for no key update;
  if not found or c.fixture_retired_at is not null then raise exception 'not_found'; end if;
  if club_powers_barred(auth.uid()) or club_rank(p_club) < 3 then raise exception 'not_found'; end if;
  if p_published = c.active then return club_onboarding_state(p_club); end if;
  perform set_config('club090.onboarding_write', 'on', true);
  if p_published then
    if c.approved_at is null and not c.is_demo then raise exception 'club_not_approved'; end if;
    missing := club_publish_blockers(p_club);
    if missing is not null then raise exception 'club_not_ready' using detail = missing; end if;
    update clubs set active = true, first_published_at = coalesce(first_published_at, now()), unpublished_at = null, unpublished_reason = null where id = p_club;
  else
    if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
    update clubs set active = false, unpublished_at = now(), unpublished_reason = left(btrim(p_reason), 300) where id = p_club;
  end if;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'owner', p_club, null, case when p_published then 'club_published' else 'club_unpublished' end, null, null,
          coalesce(nullif(left(btrim(p_reason), 300), ''), 'published by the owner'));
  return club_onboarding_state(p_club);
end $$;

-- ------------------------------------------------------------------ email delivery (server key only)
-- Claim due notifications for one sending run: a lease of 5 minutes, so two runs never send the same email; an expired
-- lease (a crashed run) is claimed again. Returns what the email needs and nothing more (no verification details).
create or replace function claim_admin_notifications(p_limit int) returns table (id uuid, lease uuid, kind text,
  application_id uuid, club_name text, country text, town text, applicant_name text, kind_of_application text,
  submitted_at timestamptz, revision int, matches int)
language plpgsql volatile security definer set search_path = public as $$
declare tok uuid := gen_random_uuid();
begin
  return query
  with due as (
    select n.id from admin_notifications n
     where n.status = 'pending' and n.next_attempt_at <= now() and (n.lease_until is null or n.lease_until < now())
     order by n.next_attempt_at limit greatest(1, least(p_limit, 50)) for update skip locked),
  upd as (update admin_notifications n set lease_until = now() + interval '5 minutes', lease_token = tok, attempts = n.attempts + 1
            from due where n.id = due.id returning n.*)
  select u.id, tok, u.kind, u.application_id, a.club_name, a.country, (select t.name_en from towns t where t.id = a.town_id),
         a.applicant_name, a.kind, a.submitted_at, a.revision, (select count(*)::int from club_application_matches(a.id))
    from upd u join club_applications a on a.id = u.application_id;
end $$;

-- Record one attempt's outcome. Only the run holding the lease may record it. A failure waits 5 min, 15, 45, 2 h 15 …
-- (capped at 6 h); after 12 attempts the notification is 'dead' and stays visible on the dashboard as undelivered.
create or replace function finish_admin_notification(p_id uuid, p_lease uuid, p_ok boolean, p_error text default null) returns text
language plpgsql volatile security definer set search_path = public as $$
declare n admin_notifications%rowtype; err text := left(lower(regexp_replace(coalesce(p_error, 'send_failed'), '[^a-zA-Z0-9_:.-]+', '_', 'g')), 80);
begin
  select * into n from admin_notifications where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if n.lease_token is distinct from p_lease then return 'lease_lost'; end if;
  if p_ok then
    update admin_notifications set status = 'sent', sent_at = now(), lease_until = null, lease_token = null, last_error = null where id = p_id;
    insert into club_application_events (application_id, actor_kind, action, revision) select n.application_id, 'system', 'notified', a.revision from club_applications a where a.id = n.application_id;
    return 'sent';
  end if;
  update admin_notifications set status = case when n.attempts >= 12 then 'dead' else 'pending' end,
         next_attempt_at = now() + least(interval '6 hours', interval '5 minutes' * power(3, greatest(n.attempts - 1, 0))),
         lease_until = null, lease_token = null, last_error = err where id = p_id;
  insert into club_application_events (application_id, actor_kind, action, revision, reason)
  select n.application_id, 'system', 'notify_failed', a.revision, err from club_applications a where a.id = n.application_id;
  return case when n.attempts >= 12 then 'dead' else 'retry' end;
end $$;

-- Paul can put an undelivered notification back in the queue (the dashboard's "Send again")
create or replace function admin_retry_notification(p_application uuid) returns int
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;
  update admin_notifications set status = 'pending', next_attempt_at = now(), attempts = 0
   where application_id = p_application and status = 'dead';
  get diagnostics n = row_count;
  return n;
end $$;

-- ------------------------------------------------------------------ account deletion
-- When an applicant's account data is removed (account_deletions.data_removed_at set by the deletion worker), their
-- open applications are withdrawn and the personal and verification details of every application are erased. The
-- decision record (status, club name, dates, reasons, the created club) is kept as MatchSlot's record of the club's
-- origin. A club owner cannot be deleted at all while a member (deletion_refusal 'staff_role', unchanged).
create or replace function club_applications_erase_for(p_subject uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  for r in select id from club_applications where applicant = p_subject and erased_at is null loop
    update club_applications set status = case when status in ('draft', 'submitted', 'changes_requested') then 'withdrawn' else status end,
           applicant_name = null, applicant_phone = null, evidence = null, verification_method = null, relationship = null,
           email = null, phone = case when status = 'approved' then phone end, website = null, social = null,
           verification_code = 'ERASED', erased_at = now(), updated_at = now()
     where id = r.id;
    insert into club_application_events (application_id, actor_kind, action) values (r.id, 'system', 'erased');
  end loop;
  update admin_notifications set status = 'dead', last_error = 'applicant_erased'
   where status = 'pending' and application_id in (select id from club_applications where applicant = p_subject);
end $$;
revoke all on function club_applications_erase_for(uuid) from public, anon, authenticated;

create or replace function club_applications_on_data_removed() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.data_removed_at is not null and old.data_removed_at is null then perform club_applications_erase_for(new.subject_id); end if;
  return new;
end $$;
revoke all on function club_applications_on_data_removed() from public, anon, authenticated;
drop trigger if exists club_applications_on_data_removed on account_deletions;
create trigger club_applications_on_data_removed after update of data_removed_at on account_deletions
  for each row execute function club_applications_on_data_removed();

-- ------------------------------------------------------------------ grants
revoke all on function club_application_save(uuid, int, jsonb) from public, anon;
revoke all on function club_application_submit(uuid, int) from public, anon;
revoke all on function club_application_withdraw(uuid) from public, anon;
revoke all on function my_club_applications() from public, anon;
revoke all on function my_club_application(uuid) from public, anon;
revoke all on function admin_club_applications(text) from public, anon;
revoke all on function admin_club_application(uuid) from public, anon;
revoke all on function admin_decide_club_application(uuid, text, text, int, text, uuid) from public, anon;
revoke all on function admin_retry_notification(uuid) from public, anon;
revoke all on function club_set_published(uuid, boolean, text) from public, anon;
revoke all on function claimable_clubs() from public, anon;
revoke all on function admin_account_by_email(text) from public, anon;
grant execute on function club_application_save(uuid, int, jsonb), club_application_submit(uuid, int),
  club_application_withdraw(uuid), my_club_applications(), my_club_application(uuid), admin_club_applications(text),
  admin_club_application(uuid), admin_decide_club_application(uuid, text, text, int, text, uuid), admin_retry_notification(uuid),
  club_set_published(uuid, boolean, text), claimable_clubs(), admin_account_by_email(text) to authenticated;
revoke all on function claim_admin_notifications(int) from public, anon, authenticated;
revoke all on function finish_admin_notification(uuid, uuid, boolean, text) from public, anon, authenticated;
grant execute on function claim_admin_notifications(int), finish_admin_notification(uuid, uuid, boolean, text) to service_role;

-- closing check (the 0149 rule, extended): the functions a client role can execute are exactly 0149's reviewed list
-- plus these twelve; every helper above has no client EXECUTE.
do $$
declare added text[] := array['admin_club_application(uuid)', 'admin_club_applications(text)',
          'admin_decide_club_application(uuid,text,text,integer,text,uuid)', 'admin_account_by_email(text)', 'admin_retry_notification(uuid)',
          'club_application_save(uuid,integer,jsonb)', 'club_application_submit(uuid,integer)',
          'club_application_withdraw(uuid)', 'club_set_published(uuid,boolean,text)', 'my_club_application(uuid)', 'claimable_clubs()',
          'my_club_applications()'];
        internal text[] := array['club_name_key(text)', 'club_app_log(uuid,text,text,text)', 'club_app_admin()',
          'club_application_missing(club_applications)', 'club_application_matches(uuid)', 'club_free_slug(text)',
          'claim_admin_notifications(integer)', 'finish_admin_notification(uuid,uuid,boolean,text)',
          'club_applications_erase_for(uuid)', 'club_applications_on_data_removed()', 'club_application_events_append_only()',
          'club_applicant_problem(uuid)', 'club_applicant_check(uuid)'];
        bad text;
begin
  select string_agg(x, ', ') into bad from unnest(added) x
   where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute')
      or not has_function_privilege('authenticated', to_regprocedure(x), 'execute');
  if bad is not null then raise exception '0150: client functions with the wrong grants: %', bad; end if;
  select string_agg(x, ', ') into bad from unnest(internal) x
   where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute')
      or has_function_privilege('authenticated', to_regprocedure(x), 'execute');
  if bad is not null then raise exception '0150: internal helpers missing or executable by a client role: %', bad; end if;
end $$;
