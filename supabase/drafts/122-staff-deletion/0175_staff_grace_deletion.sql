-- DRAFT v2 (not in any stage; Paul's M4 26-27 Dec, security review M6 27 Dec). Would be S18's first file, after S17.
-- A deletion route for club team members who cannot use the immediate close (Apple Hide My Email, stale session, no
-- sign-in code). No iPhone, nothing bypassed. v2 after the security review:
--
--   * club team members may use the 24-hour request (request_account_deletion), exactly as players do: the account is
--     locked at once (refuse_writes_by_closed_account) and ITS club powers are barred at once (club_powers_barred covers
--     'requested'). NOTHING else changes at the request: no club is hidden, no role ends, no booking moves. So a stale or
--     stolen session that asks cannot take a club off the map, and "Keep my account" restores everything by itself.
--   * after 24 hours (the worker's promote_due_requests), the request goes through the SAME staff rules as the
--     immediate close (staff_close_internal): roles at clubs with another operational owner end (club_access_log); a
--     club whose only operational owner this was is hidden then (existing bookings, staff and records stay) and the
--     account is held for MatchSlot's hand-over ('held' / 'ownership_handover'); it is not deleted before.
--   * an immediate close of an account that already has an open request now closes it through those rules
--     (staff_close_internal used to return the open request unchanged).
--   * ADMINS: unchanged, refused on both routes (admin_role). Another admin (or the database owner) removes the admin
--     role first; then the person deletes as anyone else. No self-service path around that separation of duties. An
--     owner who is also an admin is refused as an admin.
--   * the worker: one request that fails (any error) no longer stops the others; it stays 'requested' and appears in
--     deletions_needing_attention after 25 hours. Each promotion is one subtransaction: all of it or none.
-- Requires 0170 (the clean-up mark): a promotion inside an immediate close runs as the locked account itself.

-- the clubs this person works at, locked in a fixed order until the set read after locking is the set locked (as in
-- staff_close_internal); returns the clubs where they are the only operational owner
create or replace function staff_lock_clubs_sole(p_subject uuid) returns uuid[]
language plpgsql security definer set search_path = public as $$
declare m record; locked uuid[] := '{}'; now_clubs uuid[]; sole uuid[] := '{}';
begin
  loop
    select coalesce(array_agg(club_id order by club_id), '{}') into now_clubs from club_staff where profile_id = p_subject;
    exit when now_clubs <@ locked;
    for m in select unnest(now_clubs) as club_id except select unnest(locked) order by 1 loop
      perform lock_club_members(m.club_id);
    end loop;
    locked := locked || now_clubs;
  end loop;
  for m in select s.club_id from club_staff s where s.profile_id = p_subject and s.role = 'owner'
             and not club_operational_owner_exists(s.club_id, p_subject) order by s.club_id loop
    sole := sole || m.club_id;
  end loop;
  return sole;
end $$;
revoke all on function staff_lock_clubs_sole(uuid) from public, anon, authenticated;

-- the staff side of a promotion (row already locked by promote_request, status 'requested')
create or replace function staff_promote_internal(p_id uuid) returns account_deletions
language plpgsql security definer set search_path = public as $$
declare d account_deletions%rowtype; m record; sole uuid[];
begin
  select * into d from account_deletions where id = p_id and status = 'requested' for update;
  if not found then select * into d from account_deletions where id = p_id; return d; end if;
  -- inside an immediate close the caller IS the locked account: its own clean-up writes pass (0170's mark), nothing else
  perform set_config('matchslot.closing_cleanup', d.subject_id::text, true);
  sole := staff_lock_clubs_sole(d.subject_id);
  for m in select club_id from club_staff where profile_id = d.subject_id and not (club_id = any(sole)) order by club_id loop
    perform staff_leave_for_deletion(m.club_id, d.subject_id, 'account deletion');
  end loop;
  for m in select unnest(sole) as club_id order by 1 loop   -- hidden now, at the promotion (v2: never at the request)
    perform club_hide_without_owner(m.club_id, 'automatic: no eligible owner (the last owner is closing their account)', d.subject_id);
  end loop;
  insert into club_ownership_handovers (club_id, from_profile, deletion_id) select unnest(sole), d.subject_id, d.id;
  perform set_config('matchslot.closing_cleanup', '', true);
  -- last: the AFTER triggers on account_deletions set and clear the mark themselves
  update account_deletions
     set status = case when cardinality(sole) = 0 then 'closing' else 'held' end,
         held_reason = case when cardinality(sole) = 0 then null else 'ownership_handover' end,
         closing_at = now(), next_attempt_at = now()
   where id = d.id returning * into d;
  return d;
end $$;
revoke all on function staff_promote_internal(uuid) from public, anon, authenticated;

create or replace function promote_request(p_id uuid) returns account_deletions
language plpgsql security definer set search_path = public as $$
declare d account_deletions%rowtype; refusal text; hold text;
begin
  select * into d from account_deletions where id = p_id and status = 'requested' for update;
  if not found then select * into d from account_deletions where id = p_id; return d; end if;
  refusal := deletion_refusal(d.subject_id);
  if refusal = 'admin_role' then raise exception 'admin_role'; end if;            -- unchanged: a person removes the role first
  if refusal = 'staff_role' then return staff_promote_internal(d.id); end if;      -- 0175: the staff rules, not a refusal
  hold := coalesce(refusal, case when exists (select 1 from account_suspensions where profile_id = d.subject_id) then 'suspended' end);
  update account_deletions set status = case when hold is null then 'closing' else 'held' end, held_reason = hold,
    closing_at = now(), next_attempt_at = now()
   where id = d.id returning * into d;
  return d;
end $$;
revoke all on function promote_request(uuid) from public, anon, authenticated;

create or replace function request_account_deletion(p_via text default 'app') returns jsonb
language plpgsql security definer set search_path = public as $$
declare d account_deletions%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_via not in ('app', 'web') then raise exception 'invalid_via'; end if;
  -- admins: a person removes the admin role first (unchanged); club team members: allowed from 0175 (nothing changes at
  -- the clubs until the request is promoted after 24 hours)
  if exists (select 1 from profiles where id = auth.uid() and 'admin' = any(roles)) then raise exception 'admin_role'; end if;
  perform 1 from profiles where id = auth.uid() for update;
  select * into d from account_deletions where subject_id = auth.uid() and status in ('requested', 'closing', 'closed', 'held', 'data_removed');
  if not found then
    insert into account_deletions (subject_id, requested_via) values (auth.uid(), p_via) returning * into d;
  end if;
  return jsonb_build_object('status', d.status, 'requested_at', d.requested_at);
end $$;

create or replace function promote_due_requests(p_grace interval default interval '24 hours') returns integer
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0;
begin
  if auth.uid() is not null then raise exception 'forbidden'; end if;
  for r in select id from account_deletions where status = 'requested' and requested_at < now() - p_grace order by requested_at
           for update skip locked loop
    begin
      perform promote_request(r.id);
      n := n + 1;
    exception when others then null;   -- 0175: any failure leaves THIS request 'requested' (whole promotion undone) and
                                       -- never stops the others; deletions_needing_attention lists it after 25 hours
    end;
  end loop;
  return n;
end $$;
revoke all on function promote_due_requests(interval) from public, anon, authenticated;

-- an immediate close of an account with an open request closes it now, through the staff rules
create or replace function staff_close_internal(p_subject uuid, p_via text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare m record; sole uuid[]; d account_deletions; out jsonb;
begin
  if exists (select 1 from profiles where id = p_subject and 'admin' = any(roles)) then raise exception 'admin_role'; end if;
  perform 1 from profiles where id = p_subject for update;
  select * into d from account_deletions where subject_id = p_subject and status in ('requested', 'closing', 'closed', 'held', 'data_removed');
  if found then
    if d.status = 'requested' then d := promote_request(d.id); end if;   -- 0175: was returned unchanged
    return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'closed_at', d.closing_at, 'new', false,
      'handovers', (select count(*) from club_ownership_handovers where deletion_id = d.id and status = 'pending'));
  end if;
  sole := staff_lock_clubs_sole(p_subject);
  for m in select club_id from club_staff where profile_id = p_subject and not (club_id = any(sole)) loop
    perform staff_leave_for_deletion(m.club_id, p_subject, 'account deletion');
  end loop;
  if cardinality(sole) = 0 then
    out := close_account_internal(p_subject, p_via);
    return out || jsonb_build_object('handovers', 0);
  end if;
  for m in select unnest(sole) as club_id order by 1 loop
    perform club_hide_without_owner(m.club_id, 'automatic: no eligible owner (the last owner is closing their account)', p_subject);
  end loop;
  insert into account_deletions (subject_id, requested_via, status, closing_at, held_reason, next_attempt_at)
  values (p_subject, p_via, 'held', now(), 'ownership_handover', now()) returning * into d;
  insert into club_ownership_handovers (club_id, from_profile, deletion_id) select unnest(sole), p_subject, d.id;
  return jsonb_build_object('status', d.status, 'held_reason', d.held_reason, 'closed_at', d.closing_at, 'new', true,
    'handovers', cardinality(sole));
end $$;
revoke all on function staff_close_internal(uuid, text) from public, anon, authenticated;
