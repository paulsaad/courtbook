-- 0152 DRAFT (Aux, 16 Dec) — account deletion for club staff, started in the app, with a controlled ownership handover.
-- A PROPOSAL for Main to review and own (Paul's decision 5). Applied nowhere but disposable local databases.
--
-- Today (0086) a club member who taps Delete account is refused ('staff_role': "contact support"), because removing them
-- could leave a club without an owner. Both stores require that deletion can be STARTED in the app. Here:
--  * receptionists and managers, and owners of a club that has another owner: their club roles end (logged as 'left')
--    and the normal deletion runs at once. Bookings, payments and drawer records stay with the club, without the name
--    (0086's rules, unchanged);
--  * the SOLE owner of a club: the account is closed for activity now ('held', reason 'ownership_handover'), and one
--    handover per club is opened for MatchSlot. The club keeps working (its staff, bookings and money are untouched).
--    MatchSlot either assigns a verified new owner or hides the club; when the last handover is resolved, the person's
--    roles end and the deletion continues automatically. Nothing about the club is deleted.
--  * platform admins are still refused (their role is removed by another admin first).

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
  status       text not null default 'pending' check (status in ('pending','new_owner','club_hidden')),
  new_owner    uuid references profiles(id),
  reason       text,
  resolved_by  uuid references profiles(id),
  created_at   timestamptz not null default now(),
  resolved_at  timestamptz,
  constraint club_ownership_handovers_one_open unique (club_id, from_profile, deletion_id)
);
alter table club_ownership_handovers enable row level security;
revoke all on club_ownership_handovers from public, anon, authenticated;

-- one membership ends because its person is leaving MatchSlot
create or replace function staff_leave_for_deletion(p_club uuid, p_profile uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  perform lock_club_members(p_club);
  select role into r from club_staff where club_id = p_club and profile_id = p_profile for update;
  if not found then return; end if;
  delete from club_staff where club_id = p_club and profile_id = p_profile;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (coalesce(auth.uid(), p_profile), 'self', p_club, p_profile, 'left', r, null, p_reason);
end $$;
revoke all on function staff_leave_for_deletion(uuid, uuid, text) from public, anon, authenticated;

create or replace function request_staff_account_deletion(p_via text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); m record; sole uuid[] := '{}'; d account_deletions; out jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_via is null or p_via not in ('app','web') then raise exception 'invalid_via'; end if;
  if p_via = 'app' and not deletion_processing_active() then raise exception 'processing_unavailable'; end if;
  if not recently_authenticated() then raise exception 'reauth_required'; end if;
  if exists (select 1 from profiles where id = me and 'admin' = any(roles)) then raise exception 'admin_role'; end if;
  perform 1 from profiles where id = me for update;                       -- one request at a time for this person
  select * into d from account_deletions where subject_id = me and status in ('requested','closing','closed','held','data_removed');
  if found then
    return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'new', false,
      'handovers', (select count(*) from club_ownership_handovers where deletion_id = d.id and status = 'pending'));
  end if;
  for m in select s.club_id, s.role from club_staff s where s.profile_id = me order by s.club_id loop
    perform lock_club_members(m.club_id);
    if m.role = 'owner' and not exists (select 1 from club_staff o where o.club_id = m.club_id and o.role = 'owner' and o.profile_id <> me) then
      sole := sole || m.club_id;
    end if;
  end loop;
  if cardinality(sole) = 0 then
    for m in select club_id from club_staff where profile_id = me loop
      perform staff_leave_for_deletion(m.club_id, me, 'account deletion');
    end loop;
    out := close_account_internal(me, p_via);                              -- the normal path, now that no role remains
    return out || jsonb_build_object('handovers', 0);
  end if;
  -- sole owner somewhere: roles elsewhere end first (the lock-out refuses this person's writes once the deletion row
  -- exists), then the account is closed for activity; the owner roles stay until MatchSlot hands each club over
  for m in select club_id from club_staff where profile_id = me and not (club_id = any(sole)) loop
    perform staff_leave_for_deletion(m.club_id, me, 'account deletion');
  end loop;
  insert into account_deletions (subject_id, requested_via, status, closing_at, held_reason, next_attempt_at)
  values (me, p_via, 'held', now(), 'ownership_handover', now()) returning * into d;
  insert into club_ownership_handovers (club_id, from_profile, deletion_id) select unnest(sole), me, d.id;
  return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'new', true, 'handovers', cardinality(sole));
end $$;

-- MatchSlot resolves one handover: a verified new owner, or the club hidden. With a reason, logged.
create or replace function admin_resolve_ownership_handover(p_handover uuid, p_outcome text, p_new_owner uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h club_ownership_handovers; left_open int; hold text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;
  if p_outcome not in ('new_owner','club_hidden') then raise exception 'bad_outcome'; end if;
  select * into h from club_ownership_handovers where id = p_handover for update;
  if not found then raise exception 'not_found'; end if;
  if h.status <> 'pending' then return jsonb_build_object('status', h.status, 'replayed', true); end if;
  perform lock_club_members(h.club_id);
  if p_outcome = 'new_owner' then
    if p_new_owner is null or p_new_owner = h.from_profile then raise exception 'owner_required'; end if;
    if p_new_owner = auth.uid() then raise exception 'self_assignment'; end if;
    if exists (select 1 from account_deletions where subject_id = p_new_owner and status not in ('done','cancelled')) then raise exception 'owner_account_closing'; end if;
    insert into club_staff (club_id, profile_id, role, created_by) values (h.club_id, p_new_owner, 'owner', auth.uid())
    on conflict (club_id, profile_id) do update set role = 'owner';
    insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
    values (auth.uid(), 'admin', h.club_id, p_new_owner, 'owner_assigned', null, 'owner', 'ownership handover: ' || btrim(p_reason));
  else
    perform set_config('club090.onboarding_write', 'on', true);
    update clubs set active = false, unpublished_at = now(), unpublished_reason = 'ownership handover: ' || btrim(p_reason) where id = h.club_id;
    perform set_config('club090.onboarding_write', 'off', true);
  end if;
  perform staff_leave_for_deletion(h.club_id, h.from_profile, 'account deletion (handover)');
  update club_ownership_handovers set status = p_outcome, new_owner = p_new_owner, reason = btrim(p_reason), resolved_by = auth.uid(), resolved_at = now()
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

revoke all on function request_staff_account_deletion(text), admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() from public, anon;
grant execute on function request_staff_account_deletion(text), admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() to authenticated;
