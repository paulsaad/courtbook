-- DRAFT (Aux, 16 Dec) — fixes to Main's 0150 for the reviewer's registration findings, for Main to fold INTO 0150
-- (0150 is not applied anywhere yet). Applied after 0150 on disposable local databases only. Each fix is named:
--   R1  a decision's reason has at least 10 characters (approve, reject, request changes);
--   R3  an applicant (and a named owner) must have confirmed being 18 or over;
--   R4  ... and must have confirmed their e-mail address;
--   R5  an authorised manager is never made owner: MatchSlot names the verified owner (p_owner), the applicant joins as
--       manager; owner and co-owner applicants become owner as before;
--   R6  every save is a new revision; a save carrying an older `revision` is refused (stale_revision). Opt-in per call,
--       so the website's form (which keeps each save's revision) works unchanged;
--   R7  two first saves with one request_id at the same moment are serialised: both answer the same application.
-- Signature change: admin_decide_club_application gains `p_owner uuid default null` (the admin panel's named call keeps
-- working; the panel needs an owner field for authorised-manager applications). 0150's closing grants check must name
-- the new signature and the two new internal helpers.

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

create or replace function club_application_save(p_id uuid, p_step int, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a club_applications%rowtype; me uuid := auth.uid(); t uuid; v text;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  perform club_applicant_check(me);                                                    -- R3/R4
  if p_step not in (1, 2, 3) or p_data is null or jsonb_typeof(p_data) <> 'object' then raise exception 'bad_value'; end if;
  if p_id is null and p_data ? 'request_id' then   -- a repeated first save (lost answer, double tap) continues the same application
    begin t := (p_data ->> 'request_id')::uuid; exception when invalid_text_representation then raise exception 'bad_value'; end;
    -- R7: two first saves with one request id at the same moment: the second waits for the first, then finds it
    perform pg_advisory_xact_lock(hashtextextended('club_application_request:' || me || ':' || t, 0));
    select id into p_id from club_applications where applicant = me and request_id = t;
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
    -- R6: a save from a screen that has not seen the latest save is refused (the client re-reads and shows it)
    if p_data ? 'revision' and (p_data ->> 'revision') is distinct from a.revision::text then raise exception 'stale_revision'; end if;
  end if;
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
    end if;
  exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'bad_value';
  end;
  update club_applications set kind = a.kind, target_club = a.target_club, country = a.country, club_name = a.club_name,
         sports = a.sports, description = a.description, town_id = a.town_id, address = a.address, lat = a.lat, lng = a.lng,
         phone = a.phone, email = a.email, website = a.website, social = a.social, applicant_name = a.applicant_name,
         applicant_phone = a.applicant_phone, relationship = a.relationship, verification_method = a.verification_method,
         evidence = a.evidence, revision = revision + 1, updated_at = now()     -- R6: every save is a new revision
   where id = a.id;
  if p_id is not null then perform club_app_log(a.id, 'applicant', 'updated', 'step ' || p_step); end if;
  select * into a from club_applications where id = a.id;
  return jsonb_build_object('id', a.id, 'status', a.status, 'revision', a.revision, 'missing', club_application_missing(a));
exception
  when unique_violation then raise exception 'application_already_open';
  when check_violation then raise exception 'bad_value';
  when foreign_key_violation then raise exception 'bad_value';
end $$;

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

drop function if exists admin_decide_club_application(uuid, text, text, int, text);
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

revoke all on function admin_decide_club_application(uuid, text, text, int, text, uuid) from public, anon;
grant execute on function admin_decide_club_application(uuid, text, text, int, text, uuid) to authenticated;
