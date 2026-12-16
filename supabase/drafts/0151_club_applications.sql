-- 0151 DRAFT (Aux, 16 Dec) — self-service club registration. A PROPOSAL for Main to review and own (shared contract,
-- #508 comment 7765837939). Not numbered, not in supabase/migrations, applied nowhere but disposable local databases.
--
-- What it adds: anyone signed in can apply to register a club from the app; MatchSlot reviews; approval creates the club
-- (hidden, not approved for bookings: the existing 0148 onboarding and publication rules then apply unchanged) and makes
-- the applicant its owner through the existing first-owner path (admin_set_club_owner, reason + log).
-- Nothing is granted by the client: an application is only a request. No upload: ownership is evidenced by a
-- registration / licence number and the applicant's declaration, checked by MatchSlot (photo uploads stay off).
--
-- v2 (16 Dec, reviewer findings): kinds new_club | claim_existing (an existing club is never re-created: a claim only
-- assigns the first owner of a club that has none); duplicate guard on approval; decisions bound to the reviewed
-- version; a reason AND independent verification evidence for every approval; idempotent create without the
-- concurrent-insert race; applicant eligibility (signed in, 18+ confirmed, e-mail confirmed, not suspended, not
-- closing) checked by every applicant function AND again at approval; an authorised manager never becomes owner: the
-- intended owner is a named, verified MatchSlot account; owner_publish_club lets the owner of an approved application
-- publish once the server's readiness allows.
--
-- Statuses:  draft --submit--> submitted --request_changes--> changes_requested --submit--> submitted ...
--            submitted --approve--> approved (club_id set) | --reject--> rejected (final unless resubmit_allowed)
--            draft | submitted | changes_requested --withdraw--> withdrawn
--            rejected with resubmit_allowed --save--> changes_requested (the applicant edits and submits again)

create table if not exists club_applications (
  id               uuid primary key default gen_random_uuid(),
  applicant_id     uuid not null references profiles(id) on delete cascade,
  request_id       uuid not null,                                   -- the phone's id for the first save (retries)
  status           text not null default 'draft'
                   check (status in ('draft','submitted','changes_requested','rejected','approved','withdrawn')),
  version          int  not null default 1,                         -- optimistic: every change bumps it
  club_name        text check (club_name is null or char_length(btrim(club_name)) between 2 and 80),
  sports           text[] not null default '{}',
  town_id          uuid references towns(id),
  address          text check (address is null or char_length(address) <= 200),
  lat              numeric check (lat is null or lat between 33 and 35),
  lng              numeric check (lng is null or lng between 35 and 37),
  contact_phone    text check (contact_phone is null or contact_phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  contact_email    text check (contact_email is null or (char_length(contact_email) <= 120 and contact_email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$')),
  kind             text not null default 'new_club' check (kind in ('new_club','claim_existing')),
  target_club_id   uuid references clubs(id),                       -- claim_existing: the club claimed
  applicant_role   text check (applicant_role is null or applicant_role in ('owner','manager_authorized')),
  owner_name       text check (owner_name is null or char_length(btrim(owner_name)) between 2 and 80),     -- manager_authorized
  owner_phone      text check (owner_phone is null or owner_phone ~ '^\+?[0-9][0-9 ()-]{5,24}$'),
  verification_ref text check (verification_ref is null or char_length(btrim(verification_ref)) between 3 and 60),   -- optional
  public_reference text check (public_reference is null or char_length(btrim(public_reference)) between 5 and 300),  -- where MatchSlot can find the club itself
  verification_evidence text,                                       -- MatchSlot's own, independent check (approval)
  owner_profile_id uuid references profiles(id),                    -- the verified owner (approval)
  declaration_at   timestamptz,                                     -- "I own or am authorised to register this club"
  courts_count     int check (courts_count is null or courts_count between 1 and 60),
  note             text check (note is null or char_length(note) <= 500),
  review_note      text,                                            -- MatchSlot's message to the applicant
  resubmit_allowed boolean not null default false,
  reviewed_by      uuid references profiles(id),
  club_id          uuid references clubs(id),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  submitted_at     timestamptz,
  decided_at       timestamptz,
  constraint club_applications_point_pair check ((lat is null) = (lng is null)),
  constraint club_applications_request unique (applicant_id, request_id),
  constraint club_applications_approved_club check ((status = 'approved') = (club_id is not null)),
  constraint club_applications_claim_target check ((kind = 'claim_existing') = (target_club_id is not null))
);
create index if not exists club_applications_by_applicant on club_applications (applicant_id, created_at desc);
create index if not exists club_applications_by_status on club_applications (status, submitted_at);
alter table club_applications enable row level security;
-- no table grants: every read and write goes through the functions below
revoke all on club_applications from public, anon, authenticated;

create table if not exists club_application_events (
  id bigint generated always as identity primary key,
  application_id uuid not null references club_applications(id) on delete cascade,
  actor uuid, action text not null, status_before text, status_after text, note text,
  at timestamptz not null default clock_timestamp()
);
alter table club_application_events enable row level security;
revoke all on club_application_events from public, anon, authenticated;

-- what still has to be filled before it can be submitted (codes the app turns into words)
create or replace function club_application_missing(a club_applications) returns text[]
language sql stable security definer set search_path = public as $$
  select array_remove(array[
    case when a.club_name is null then 'club_name' end,
    case when coalesce(array_length(a.sports, 1), 0) = 0 then 'sports' end,
    case when a.town_id is null then 'town' end,
    case when a.address is null or btrim(a.address) = '' then 'address' end,
    case when a.contact_phone is null then 'contact_phone' end,
    case when a.applicant_role is null then 'applicant_role' end,
    case when a.verification_ref is null and a.public_reference is null then 'verification' end,
    case when a.applicant_role = 'manager_authorized' and (a.owner_name is null or a.owner_phone is null) then 'owner_details' end,
    case when a.declaration_at is null then 'declaration' end
  ], null);
$$;

-- what the applicant sees (also what the admin sees, plus the applicant's name)
create or replace function club_application_json(a club_applications) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'id', a.id, 'status', a.status, 'version', a.version, 'club_name', a.club_name, 'sports', to_jsonb(a.sports),
    'town_id', a.town_id,
    'town', (select jsonb_build_object('name_en', t.name_en, 'name_ar', t.name_ar, 'district_code', t.district_code) from towns t where t.id = a.town_id),
    'address', a.address, 'lat', a.lat, 'lng', a.lng, 'contact_phone', a.contact_phone, 'contact_email', a.contact_email,
    'kind', a.kind, 'target_club_id', a.target_club_id, 'target_club_name', (select name from clubs where id = a.target_club_id),
    'applicant_role', a.applicant_role, 'owner_name', a.owner_name, 'owner_phone', a.owner_phone,
    'verification_ref', a.verification_ref, 'public_reference', a.public_reference, 'declared', a.declaration_at is not null,
    'courts_count', a.courts_count, 'note', a.note, 'review_note', a.review_note, 'resubmit_allowed', a.resubmit_allowed,
    'club_id', a.club_id, 'club_slug', (select slug from clubs where id = a.club_id),
    'created_at', a.created_at, 'updated_at', a.updated_at, 'submitted_at', a.submitted_at, 'decided_at', a.decided_at,
    'editable', a.status in ('draft','changes_requested') or (a.status = 'rejected' and a.resubmit_allowed),
    'missing', club_application_missing(a));
$$;

-- who may apply: signed in, 18+ confirmed (0080), e-mail confirmed, not suspended (0082), not closing (0086)
create or replace function club_applicant_problem(p_profile uuid) returns text
language sql stable security definer set search_path = public as $$
  select case
    when p_profile is null then 'not_authenticated'
    when exists (select 1 from account_deletions d where d.subject_id = p_profile and d.status not in ('done','cancelled')) then 'account_closing'
    when exists (select 1 from account_suspensions s where s.profile_id = p_profile) then 'suspended'
    when not exists (select 1 from profiles p where p.id = p_profile and p.age_confirmed_at is not null) then 'age_not_confirmed'
    when not exists (select 1 from auth.users u where u.id = p_profile and u.email_confirmed_at is not null) then 'email_not_confirmed'
  end;
$$;
revoke all on function club_applicant_problem(uuid) from public, anon, authenticated;

-- one jsonb array (not a set of jsonb): PostgREST answers it as a plain JSON array, unambiguously
create or replace function my_club_applications() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  return coalesce((select jsonb_agg(club_application_json(a) order by a.created_at desc) from club_applications a where a.applicant_id = auth.uid()), '[]'::jsonb);
end $$;

-- create (p_id null, idempotent by p_request) or update (p_id + p_version). Only the fields present in p_fields change.
create or replace function save_club_application(p_id uuid, p_version int, p_request uuid, p_fields jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications; f jsonb := coalesce(p_fields, '{}'::jsonb); open_count int; bad text; problem text;
begin
  problem := club_applicant_problem(auth.uid());
  if problem is not null then raise exception '%', problem; end if;
  select k into bad from jsonb_object_keys(f) k where k not in ('club_name','sports','town_id','address','lat','lng','contact_phone',
    'contact_email','applicant_role','owner_name','owner_phone','verification_ref','public_reference','declared','courts_count','note',
    'kind','target_club_id') limit 1;
  if bad is not null then raise exception 'bad_field'; end if;
  if p_id is null then
    if p_request is null then raise exception 'request_required'; end if;
    -- review (lines 113-118): the lock comes BEFORE the lookup, so two simultaneous creates with one request id are
    -- serialized and the second finds the first's row (before: both missed it and the second failed on the unique key)
    perform pg_advisory_xact_lock(hashtext('club_applications:' || auth.uid()::text));
    select * into a from club_applications where applicant_id = auth.uid() and request_id = p_request;
    if found then return club_application_json(a); end if;               -- a retry of a create whose answer was lost
    select count(*) into open_count from club_applications where applicant_id = auth.uid() and status in ('draft','submitted','changes_requested');
    if open_count >= 3 then raise exception 'too_many_open'; end if;
    if coalesce(f->>'kind', 'new_club') = 'claim_existing' then
      if not exists (select 1 from clubs c where c.id = nullif(f->>'target_club_id','')::uuid and c.fixture_retired_at is null) then raise exception 'bad_target'; end if;
      if exists (select 1 from club_staff where club_id = (f->>'target_club_id')::uuid and role = 'owner') then raise exception 'club_has_owner'; end if;
    elsif f ? 'target_club_id' then raise exception 'bad_target';
    end if;
    insert into club_applications (applicant_id, request_id, kind, target_club_id)
    values (auth.uid(), p_request, coalesce(f->>'kind', 'new_club'), nullif(f->>'target_club_id','')::uuid) returning * into a;
    insert into club_application_events (application_id, actor, action, status_after) values (a.id, auth.uid(), 'created', 'draft');
  else
    if f ? 'kind' or f ? 'target_club_id' then raise exception 'bad_field'; end if;   -- fixed at creation
    select * into a from club_applications where id = p_id and applicant_id = auth.uid() for update;
    if not found then raise exception 'not_found'; end if;
    if a.version <> p_version then raise exception 'changed_elsewhere'; end if;
    if not (a.status in ('draft','changes_requested') or (a.status = 'rejected' and a.resubmit_allowed)) then raise exception 'not_editable'; end if;
  end if;
  update club_applications set
    club_name        = case when f ? 'club_name' then nullif(btrim(f->>'club_name'), '') else club_name end,
    sports           = case when f ? 'sports' then coalesce((select array_agg(distinct s order by s) from jsonb_array_elements_text(f->'sports') s), '{}') else sports end,
    town_id          = case when f ? 'town_id' then nullif(f->>'town_id', '')::uuid else town_id end,
    address          = case when f ? 'address' then nullif(btrim(f->>'address'), '') else address end,
    lat              = case when f ? 'lat' then (f->>'lat')::numeric else lat end,
    lng              = case when f ? 'lng' then (f->>'lng')::numeric else lng end,
    contact_phone    = case when f ? 'contact_phone' then nullif(btrim(f->>'contact_phone'), '') else contact_phone end,
    contact_email    = case when f ? 'contact_email' then nullif(lower(btrim(f->>'contact_email')), '') else contact_email end,
    applicant_role   = case when f ? 'applicant_role' then nullif(f->>'applicant_role', '') else applicant_role end,
    owner_name       = case when f ? 'owner_name' then nullif(btrim(f->>'owner_name'), '') else owner_name end,
    owner_phone      = case when f ? 'owner_phone' then nullif(btrim(f->>'owner_phone'), '') else owner_phone end,
    public_reference = case when f ? 'public_reference' then nullif(btrim(f->>'public_reference'), '') else public_reference end,
    verification_ref = case when f ? 'verification_ref' then nullif(btrim(f->>'verification_ref'), '') else verification_ref end,
    declaration_at   = case when f ? 'declared' then (case when (f->>'declared')::boolean then coalesce(declaration_at, now()) end) else declaration_at end,
    courts_count     = case when f ? 'courts_count' then (f->>'courts_count')::int else courts_count end,
    note             = case when f ? 'note' then nullif(btrim(f->>'note'), '') else note end,
    status           = case when status = 'rejected' then 'changes_requested' else status end,
    version = version + case when p_id is null then 0 else 1 end, updated_at = now()
  where id = a.id returning * into a;
  if exists (select 1 from unnest(a.sports) s where not exists (select 1 from sports where code = s and active)) then raise exception 'bad_sport'; end if;
  return club_application_json(a);
exception
  when check_violation then raise exception 'bad_value';
  when invalid_text_representation or numeric_value_out_of_range or datatype_mismatch then raise exception 'bad_value';
  when foreign_key_violation then raise exception 'bad_town';
end $$;

create or replace function submit_club_application(p_id uuid, p_version int) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications; was text; problem text;
begin
  problem := club_applicant_problem(auth.uid());
  if problem is not null then raise exception '%', problem; end if;
  select * into a from club_applications where id = p_id and applicant_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'submitted' and a.version = p_version + 1 then return club_application_json(a); end if;  -- repeat of this submit
  if a.version <> p_version then raise exception 'changed_elsewhere'; end if;
  if a.status not in ('draft','changes_requested') then raise exception 'not_editable'; end if;
  if cardinality(club_application_missing(a)) > 0 then raise exception 'incomplete'; end if;
  was := a.status;
  update club_applications set status = 'submitted', submitted_at = now(), updated_at = now(), version = version + 1,
         resubmit_allowed = false where id = a.id returning * into a;
  insert into club_application_events (application_id, actor, action, status_before, status_after) values (a.id, auth.uid(), 'submitted', was, 'submitted');
  return club_application_json(a);
end $$;

create or replace function withdraw_club_application(p_id uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications; was text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into a from club_applications where id = p_id and applicant_id = auth.uid() for update;
  if not found then raise exception 'not_found'; end if;
  if a.status = 'withdrawn' then return club_application_json(a); end if;
  if a.status not in ('draft','submitted','changes_requested') then raise exception 'not_editable'; end if;
  was := a.status;
  update club_applications set status = 'withdrawn', updated_at = now(), version = version + 1 where id = a.id returning * into a;
  insert into club_application_events (application_id, actor, action, status_before, status_after) values (a.id, auth.uid(), 'withdrawn', was, 'withdrawn');
  return club_application_json(a);
end $$;

-- MatchSlot's side (website admin screen: Main)
create or replace function admin_club_applications(p_status text default 'submitted') returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(club_application_json(a) || jsonb_build_object('applicant_name', p.name, 'applicant_id', a.applicant_id)
    order by a.submitted_at nulls last, a.created_at)
    from club_applications a join profiles p on p.id = a.applicant_id where p_status is null or a.status = p_status), '[]'::jsonb);
end $$;

-- Review findings (lines 194-214): the decision names the VERSION reviewed (a resubmission or withdrawal in between makes
-- it refused); every decision needs a meaningful reason; an approval also records MatchSlot's OWN verification (not the
-- applicant's number alone); a new club is refused while a club of the same name in the same town, or within 200 m,
-- exists unless MatchSlot states why it is not a duplicate; approvals in one town are serialized; an existing club is
-- never created again (claim_existing only assigns the first owner of a club without one); the owner is the applicant
-- only when the applicant said "I own the club" — an authorised manager becomes MANAGER and the verified intended owner
-- (an existing MatchSlot account, never the reviewer) becomes owner.
create or replace function admin_decide_club_application(
  p_id uuid, p_version int, p_decision text, p_reason text,
  p_allow_resubmit boolean default false, p_verification text default null,
  p_owner_profile uuid default null, p_not_duplicate_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications; was text; v_club uuid; v_slug text; n int := 0; v_owner uuid; problem text; dup text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if p_decision not in ('approve','reject','request_changes') then raise exception 'bad_decision'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;
  select * into a from club_applications where id = p_id for update;
  if not found then raise exception 'not_found'; end if;
  if a.status <> 'submitted' then raise exception 'not_submitted'; end if;
  if a.version <> p_version then raise exception 'changed_since_review'; end if;
  if a.applicant_id = auth.uid() then raise exception 'self_review'; end if;
  was := a.status;
  if p_decision = 'approve' then
    if char_length(btrim(coalesce(p_verification, ''))) < 20 then raise exception 'verification_required'; end if;
    problem := club_applicant_problem(a.applicant_id);                       -- suspended / closing since submission
    if problem is not null then raise exception 'applicant_%', problem; end if;
    v_owner := case when a.applicant_role = 'owner' then a.applicant_id else p_owner_profile end;
    if a.applicant_role = 'owner' and p_owner_profile is not null and p_owner_profile <> a.applicant_id then raise exception 'owner_mismatch'; end if;
    if v_owner is null then raise exception 'owner_required'; end if;          -- manager_authorized: name the verified owner
    if v_owner = auth.uid() then raise exception 'self_assignment'; end if;
    problem := club_applicant_problem(v_owner);
    if problem is not null then raise exception 'owner_%', problem; end if;
    if a.kind = 'claim_existing' then
      v_club := a.target_club_id;
      perform 1 from clubs where id = v_club for update;
      if exists (select 1 from club_staff where club_id = v_club and role = 'owner') then raise exception 'club_has_owner'; end if;
    else
      perform pg_advisory_xact_lock(hashtext('club_applications:town:' || coalesce(a.town_id::text, '-')));
      select string_agg(c.slug, ', ') into dup from clubs c
       where c.fixture_retired_at is null and (
             (c.town_id is not distinct from a.town_id and regexp_replace(lower(c.name), '[^a-z0-9]+', '', 'g') = regexp_replace(lower(a.club_name), '[^a-z0-9]+', '', 'g'))
          or (a.lat is not null and c.lat is not null and abs(c.lat - a.lat) < 0.0018 and abs(c.lng - a.lng) < 0.0022));
      if dup is not null and char_length(btrim(coalesce(p_not_duplicate_reason, ''))) < 10 then raise exception 'possible_duplicate: %', dup; end if;
      v_slug := trim(both '-' from regexp_replace(lower(a.club_name), '[^a-z0-9]+', '-', 'g'));
      if v_slug = '' then v_slug := 'club'; end if;
      while exists (select 1 from clubs where slug = v_slug || case when n = 0 then '' else '-' || n end) loop n := n + 1; end loop;
      v_slug := v_slug || case when n = 0 then '' else '-' || n end;
      insert into clubs (name, slug, town_id, address, lat, lng, contact_phone, contact_email)
      values (btrim(a.club_name), v_slug, a.town_id, a.address, a.lat, a.lng, a.contact_phone, a.contact_email)
      returning id into v_club;                                     -- clubs_new_club_record: hidden, not approved
    end if;
    perform admin_set_club_owner(v_club, v_owner, 'club application ' || a.id::text || ': ' || btrim(p_reason));
    if v_owner <> a.applicant_id then                               -- the authorised applicant works there as manager
      insert into club_staff (club_id, profile_id, role, created_by) values (v_club, a.applicant_id, 'manager', auth.uid())
      on conflict (club_id, profile_id) do nothing;
      insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
      values (auth.uid(), 'admin', v_club, a.applicant_id, 'role_changed', null, 'manager', 'club application ' || a.id::text);
    end if;
    update club_applications set status = 'approved', club_id = v_club, owner_profile_id = v_owner, review_note = btrim(p_reason),
           verification_evidence = btrim(p_verification), reviewed_by = auth.uid(), decided_at = now(), updated_at = now(),
           version = version + 1 where id = a.id returning * into a;
  else
    update club_applications set status = case p_decision when 'reject' then 'rejected' else 'changes_requested' end,
           review_note = btrim(p_reason), resubmit_allowed = (p_decision = 'reject' and coalesce(p_allow_resubmit, false)),
           reviewed_by = auth.uid(), decided_at = now(), updated_at = now(), version = version + 1 where id = a.id returning * into a;
  end if;
  insert into club_application_events (application_id, actor, action, status_before, status_after, note)
  values (a.id, auth.uid(), p_decision, was, a.status, btrim(p_reason) || coalesce(' | verification: ' || btrim(p_verification), '')
          || coalesce(' | not a duplicate: ' || btrim(p_not_duplicate_reason), ''));
  return club_application_json(a);
end $$;

-- An approved application's club: its owner publishes (and hides) it once the server's readiness allows. The approval
-- of the application is MatchSlot's verification, so approved_at is set here (0148's approval semantics stay for the
-- other clubs); clubs_publish_guard still refuses while any required item is missing (club_not_ready: …).
create or replace function owner_publish_club(p_club uuid, p_published boolean, p_reason text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare c clubs; problem text;
begin
  problem := club_applicant_problem(auth.uid());
  if problem is not null then raise exception '%', problem; end if;
  if not exists (select 1 from club_staff where club_id = p_club and profile_id = auth.uid() and role = 'owner') then raise exception 'forbidden'; end if;
  if not exists (select 1 from club_applications where club_id = p_club and status = 'approved') then raise exception 'not_self_service_club'; end if;
  select * into c from clubs where id = p_club for update;
  if p_published = c.active then return jsonb_build_object('published', c.active, 'replayed', true); end if;
  if not p_published and char_length(btrim(coalesce(p_reason, ''))) < 3 then raise exception 'reason_required'; end if;
  perform set_config('club090.onboarding_write', 'on', true);
  if p_published then
    update clubs set approved_at = coalesce(approved_at, now()), approved_by = coalesce(approved_by, auth.uid()),
           approval_reason = coalesce(approval_reason, 'approved club application'), active = true, unpublished_at = null, unpublished_reason = null
     where id = p_club;
  else
    update clubs set active = false, unpublished_at = now(), unpublished_reason = btrim(p_reason) where id = p_club;
  end if;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'owner', p_club, auth.uid(), case when p_published then 'club_published' else 'club_unpublished' end, null, null, coalesce(btrim(p_reason), 'ready'));
  return jsonb_build_object('published', p_published, 'replayed', false);
end $$;

revoke all on function club_application_json(club_applications), club_application_missing(club_applications) from public, anon, authenticated;
revoke all on function my_club_applications(), save_club_application(uuid, int, uuid, jsonb), submit_club_application(uuid, int),
  withdraw_club_application(uuid), admin_club_applications(text), admin_decide_club_application(uuid, int, text, text, boolean, text, uuid, text),
  owner_publish_club(uuid, boolean, text) from public, anon;
grant execute on function my_club_applications(), save_club_application(uuid, int, uuid, jsonb), submit_club_application(uuid, int),
  withdraw_club_application(uuid), admin_club_applications(text), admin_decide_club_application(uuid, int, text, text, boolean, text, uuid, text),
  owner_publish_club(uuid, boolean, text) to authenticated;
