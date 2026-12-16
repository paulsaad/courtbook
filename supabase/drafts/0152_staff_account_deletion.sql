-- 0152 DRAFT (Aux, 16 Dec, revision 2) — account deletion for club staff, started in the app, with a controlled ownership
-- handover. A PROPOSAL for Main to review and own (Paul's decisions 5, and 16 Dec: kept in 0.9.0). Applied nowhere but
-- disposable local databases. Runs after 0150 (uses club_applicant_problem from the 0150 fixes).
--
-- Today (0086) a club member who taps Delete account is refused ('staff_role': "contact support"), because removing them
-- could leave a club without an owner. Both stores require that deletion can be STARTED in the app. Here:
--  * receptionists and managers, and owners of a club that has another owner: their club roles end (logged as 'left')
--    and the normal deletion runs at once. Bookings, payments and drawer records stay with the club, without the name
--    (0086's rules, unchanged);
--  * the SOLE owner of a club: the account is closed for activity now ('held', reason 'ownership_handover'), and one
--    handover per club is opened for MatchSlot. The club keeps working (its staff, bookings and money are untouched).
--    MatchSlot assigns a verified new owner or hides the club; when the last handover is resolved, the person's roles
--    end and the deletion continues by itself (any other hold, such as a legal hold, still applies). Nothing about the
--    club is deleted;
--  * platform admins are still refused (another admin removes the role first).
--
-- Revision 2 (reviewer, 16 Dec):
--  1. Apple revocation and every other caller: the staff path is INSIDE close_my_account, the one call the app, the
--     website and the Apple deletion route (/api/account/apple-delete, which revokes the Apple token after it) already
--     make. No caller changes; a staff member's Apple account is revoked exactly like a player's. The answer adds
--     `handovers` (how many clubs wait for a new owner) and keeps 0086's keys.
--  2. Concurrent ownership changes: the person's roles are read only AFTER every one of their clubs is locked
--     (lock_club_members, the lock every role change takes), re-checked until stable, so a promotion to owner committed
--     meanwhile is seen. A departure that would leave a club without an owner is refused in staff_leave_for_deletion
--     itself (defence in depth). Resolving a handover locks the new owner's profile BEFORE the club (the order account
--     deletion uses), so a new owner cannot start closing between the check and the assignment; a club that has gained
--     another owner meanwhile is closed as 'owner_present' without assigning anyone.

-- a new hold reason; release_held_deletion still refuses while the person holds a club role (deletion_refusal 'staff_role')
alter table account_deletions drop constraint account_deletions_held_reason_check;
alter table account_deletions add constraint account_deletions_held_reason_check check (
  (held_reason is null or held_reason in ('legal_hold', 'coach_has_bookings', 'suspended', 'ownership_handover'))
  and (status <> 'held' or held_reason is not null));

create table if not exists club_ownership_handovers (
  id           uuid primary key default gen_random_uuid(),
  club_id      uuid not null references clubs(id),
  from_profile uuid not null references profiles(id),
  deletion_id  uuid not null references account_deletions(id),
  status       text not null default 'pending' check (status in ('pending', 'new_owner', 'club_hidden', 'owner_present')),
  new_owner    uuid references profiles(id),
  reason       text,
  resolved_by  uuid references profiles(id),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  constraint club_ownership_handovers_one_open unique (club_id, from_profile, deletion_id)
);
alter table club_ownership_handovers enable row level security;
revoke all on club_ownership_handovers from public, anon, authenticated;

-- one membership ends because its person is leaving MatchSlot; never leaves a club without an owner unless MatchSlot
-- has just hidden it (p_orphan_ok, the handover's 'club_hidden' outcome)
create or replace function staff_leave_for_deletion(p_club uuid, p_profile uuid, p_reason text, p_orphan_ok boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  perform lock_club_members(p_club);
  select role into r from club_staff where club_id = p_club and profile_id = p_profile for update;
  if not found then return; end if;
  if r = 'owner' and not p_orphan_ok
     and not exists (select 1 from club_staff where club_id = p_club and role = 'owner' and profile_id <> p_profile) then
    raise exception 'would_leave_club_without_owner';
  end if;
  delete from club_staff where club_id = p_club and profile_id = p_profile;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (coalesce(auth.uid(), p_profile), 'self', p_club, p_profile, 'left', r, null, p_reason);
end $$;
revoke all on function staff_leave_for_deletion(uuid, uuid, text, boolean) from public, anon, authenticated;

-- the staff path of a person's own deletion (called from close_my_account, with its checks already passed)
create or replace function staff_close_internal(p_subject uuid, p_via text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m record; locked uuid[] := '{}'; now_clubs uuid[]; sole uuid[] := '{}'; d account_deletions; out jsonb;
begin
  if exists (select 1 from profiles where id = p_subject and 'admin' = any(roles)) then raise exception 'admin_role'; end if;
  perform 1 from profiles where id = p_subject for update;                -- one deletion at a time for this person
  select * into d from account_deletions where subject_id = p_subject and status in ('requested', 'closing', 'closed', 'held', 'data_removed');
  if found then   -- already closed (a second tap, a second phone): the same record, nothing new
    return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'closed_at', d.closing_at, 'new', false,
      'handovers', (select count(*) from club_ownership_handovers where deletion_id = d.id and status = 'pending'));
  end if;
  -- lock every club this person works at, in a fixed order, until the set read after locking is the set locked
  loop
    select coalesce(array_agg(club_id order by club_id), '{}') into now_clubs from club_staff where profile_id = p_subject;
    exit when now_clubs <@ locked;
    for m in select unnest(now_clubs) as club_id except select unnest(locked) order by 1 loop
      perform lock_club_members(m.club_id);
    end loop;
    locked := locked || now_clubs;
  end loop;
  -- roles read now, under the locks: a promotion committed while waiting is seen
  for m in select s.club_id from club_staff s where s.profile_id = p_subject and s.role = 'owner'
             and not exists (select 1 from club_staff o where o.club_id = s.club_id and o.role = 'owner' and o.profile_id <> p_subject)
           order by s.club_id loop
    sole := sole || m.club_id;
  end loop;
  -- roles elsewhere end first (the lock-out refuses this person's writes once a deletion row exists)
  for m in select club_id from club_staff where profile_id = p_subject and not (club_id = any(sole)) loop
    perform staff_leave_for_deletion(m.club_id, p_subject, 'account deletion');
  end loop;
  if cardinality(sole) = 0 then
    out := close_account_internal(p_subject, p_via);                     -- the normal path, now that no role remains
    return out || jsonb_build_object('handovers', 0);
  end if;
  insert into account_deletions (subject_id, requested_via, status, closing_at, held_reason, next_attempt_at)
  values (p_subject, p_via, 'held', now(), 'ownership_handover', now()) returning * into d;
  insert into club_ownership_handovers (club_id, from_profile, deletion_id) select unnest(sole), p_subject, d.id;
  return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'closed_at', d.closing_at, 'new', true,
    'handovers', cardinality(sole));
end $$;
revoke all on function staff_close_internal(uuid, text) from public, anon, authenticated;

-- close_my_account (0086/0112), same checks in the same order; a person with club roles takes the staff path
create or replace function close_my_account(p_via text default 'app'::text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_via is null or p_via not in ('app', 'web') then raise exception 'invalid_via'; end if;
  if p_via = 'app' and not deletion_processing_active() then raise exception 'processing_unavailable'; end if;
  if not recently_authenticated() then raise exception 'reauth_required'; end if;
  if exists (select 1 from club_staff where profile_id = auth.uid()) then return staff_close_internal(auth.uid(), p_via); end if;
  return close_account_internal(auth.uid(), p_via);
end $$;

-- MatchSlot resolves one handover: a verified new owner, or the club hidden. With a reason, logged.
create or replace function admin_resolve_ownership_handover(p_handover uuid, p_outcome text, p_new_owner uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h club_ownership_handovers; left_open int; hold text; problem text; outcome text := p_outcome;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;
  if p_outcome not in ('new_owner', 'club_hidden') then raise exception 'bad_outcome'; end if;
  select * into h from club_ownership_handovers where id = p_handover for update;
  if not found then raise exception 'not_found'; end if;
  if h.status <> 'pending' then return jsonb_build_object('status', h.status, 'replayed', true); end if;
  if p_outcome = 'new_owner' then
    if p_new_owner is null or p_new_owner = h.from_profile then raise exception 'owner_required'; end if;
    if p_new_owner = auth.uid() then raise exception 'self_assignment'; end if;
    -- the new owner's profile first, then the club: the order account deletion takes them in
    perform 1 from profiles where id = p_new_owner for update;
    if not found then raise exception 'owner_not_found'; end if;
    if deletion_requested(p_new_owner) or club_powers_barred(p_new_owner) then raise exception 'owner_account_closing'; end if;
    problem := club_applicant_problem(p_new_owner);
    if problem is not null then raise exception 'owner_%', problem; end if;
  end if;
  perform lock_club_members(h.club_id);
  if exists (select 1 from club_staff where club_id = h.club_id and role = 'owner' and profile_id <> h.from_profile) then
    outcome := 'owner_present';     -- the club gained an owner meanwhile: nobody else is assigned
  elsif outcome = 'new_owner' then
    insert into club_staff (club_id, profile_id, role, created_by) values (h.club_id, p_new_owner, 'owner', auth.uid())
    on conflict (club_id, profile_id) do update set role = 'owner';
    insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
    values (auth.uid(), 'admin', h.club_id, p_new_owner, 'owner_assigned', null, 'owner', 'ownership handover: ' || btrim(p_reason));
  else
    perform set_config('club090.onboarding_write', 'on', true);
    update clubs set active = false, unpublished_at = now(), unpublished_reason = left('ownership handover: ' || btrim(p_reason), 300) where id = h.club_id;
    perform set_config('club090.onboarding_write', 'off', true);
  end if;
  perform staff_leave_for_deletion(h.club_id, h.from_profile, 'account deletion (handover)', outcome = 'club_hidden');
  update club_ownership_handovers set status = outcome, new_owner = case when outcome = 'new_owner' then p_new_owner end,
         reason = btrim(p_reason), resolved_by = auth.uid(), resolved_at = now()
   where id = h.id returning * into h;
  select count(*) into left_open from club_ownership_handovers where deletion_id = h.deletion_id and status = 'pending';
  if left_open = 0 and not exists (select 1 from club_staff where profile_id = h.from_profile) then
    -- any other hold (legal hold, coach bookings, suspension) applies exactly as in close_account_internal
    hold := coalesce(deletion_refusal(h.from_profile), case when exists (select 1 from account_suspensions where profile_id = h.from_profile) then 'suspended' end);
    update account_deletions set status = case when hold is not null then 'held' when banned_at is not null then 'closed' else 'closing' end,
           held_reason = hold, next_attempt_at = now(), alerted_at = null
     where id = h.deletion_id and status = 'held' and held_reason = 'ownership_handover';
  end if;
  return jsonb_build_object('status', h.status, 'remaining', left_open);
end $$;

create or replace function admin_ownership_handovers() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'club_id', h.club_id, 'club', c.name, 'from_profile', h.from_profile,
    'status', h.status, 'created_at', h.created_at) order by h.created_at) from club_ownership_handovers h join clubs c on c.id = h.club_id
    where h.status = 'pending'), '[]'::jsonb);
end $$;

revoke all on function admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() from public, anon;
grant execute on function admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() to authenticated;
