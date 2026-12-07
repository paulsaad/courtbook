-- PROTOTYPE (7 Dec, §11–§15): club roles, enforcement, staff lifecycle. NOT a migration. Applied only by build.sh to a
-- disposable copy of courtbook_test (the candidate's full chain). The design it proves: docs/club/ARCHITECTURE.md.

-- 1. roles on the existing membership table (one row = access; no row = none)
alter table club_staff drop constraint if exists club_staff_role_check;
update club_staff set role = 'manager' where role in ('staff', 'manager');          -- migration rule: existing members -> manager
alter table club_staff add constraint club_staff_role_check check (role in ('owner', 'manager', 'receptionist'));
alter table club_staff alter column role set default 'receptionist';
alter table club_staff add column if not exists created_at timestamptz not null default now(),
                       add column if not exists created_by uuid,
                       add column if not exists invitation_id uuid;

-- 2. the access log: append-only, no client grants, refused UPDATE/DELETE for every role
create table if not exists club_access_log (
  id         bigint generated always as identity primary key,
  at         timestamptz not null default clock_timestamp(),
  actor      uuid,
  actor_rank text not null,                          -- owner | manager | receptionist | admin | system
  club_id    uuid not null references clubs(id),
  subject    uuid,
  action     text not null check (action in ('invited', 'invitation_revoked', 'accepted', 'confirmed', 'role_changed', 'removed', 'left',
                                             'transfer_requested', 'transfer_accepted', 'transfer_approved', 'transfer_refused',
                                             'transfer_cancelled', 'admin_access', 'closed_account')),
  role_before text, role_after text, ref uuid, reason text
);
alter table club_access_log enable row level security;
revoke all on club_access_log from public, anon, authenticated;
create or replace function club_access_log_immutable() returns trigger language plpgsql as $$ begin raise exception 'access_log_append_only'; end $$;
drop trigger if exists club_access_log_immutable on club_access_log;
create trigger club_access_log_immutable before update or delete on club_access_log for each row execute function club_access_log_immutable();

-- 3. helpers. Rank: owner 3, manager 2, receptionist 1, none 0. Admin is NOT a rank: a separate, audited path.
create or replace function rank_of(p_role text) returns int language sql immutable as $$
  select case p_role when 'owner' then 3 when 'manager' then 2 when 'receptionist' then 1 else 0 end $$;
create or replace function club_rank(p_club uuid) returns int language sql stable security definer set search_path = public as $$
  select coalesce((select rank_of(role) from club_staff where club_id = p_club and profile_id = auth.uid()), 0) $$;
-- reads, RLS, stable functions: no lock, no write
create or replace function club_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select club_rank(p_club) >= p_min or is_admin() $$;
-- changes: the caller's membership row is held FOR SHARE until the transaction ends, so a removal or demotion (which
-- updates or deletes that row) waits for operations already running and every later operation sees the new role.
-- Admins pass, and each use is written to the access log in the same transaction.
create or replace function club_can(p_club uuid, p_min int) returns boolean language plpgsql volatile security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null or p_club is null then return false; end if;
  select role into r from club_staff where club_id = p_club and profile_id = auth.uid() for share;
  if rank_of(r) >= p_min then return true; end if;
  if is_admin() then
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (auth.uid(), 'admin', p_club, 'admin_access', 'rank ' || p_min);
    return true;
  end if;
  return false;
end $$;
create or replace function require_club_rank(p_club uuid, p_min int) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_can(p_club, p_min) then raise exception 'forbidden'; end if;
end $$;
revoke all on function club_can(uuid, int), require_club_rank(uuid, int) from public, anon;
grant execute on function club_rank(uuid), club_rank_at_least(uuid, int), club_can(uuid, int), require_club_rank(uuid, int) to authenticated;

-- the media editor check (called by the server route with the actor): manager or owner
create or replace function assert_club_editor_as(p_actor uuid, p_club uuid) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from club_staff where club_id = p_club and profile_id = p_actor and rank_of(role) >= 2)
     and not exists (select 1 from profiles where id = p_actor and 'admin' = any(roles)) then raise exception 'forbidden'; end if;
end $$;

-- 4. owner continuity: at commit, a published club has an owner
create or replace function club_keeps_an_owner() returns trigger language plpgsql security definer set search_path = public as $$
declare c uuid := coalesce(old.club_id, new.club_id);
begin
  if exists (select 1 from clubs where id = c and active) and not exists (select 1 from club_staff where club_id = c and role = 'owner') then
    raise exception 'last_owner';
  end if;
  return null;
end $$;
drop trigger if exists club_keeps_an_owner on club_staff;
create constraint trigger club_keeps_an_owner after update or delete on club_staff deferrable initially deferred
  for each row execute function club_keeps_an_owner();

-- membership changes of one club are serialized (advisory: never interferes with booking locks on courts/bookings)
create or replace function lock_club_members(p_club uuid) returns void language sql as $$
  select pg_advisory_xact_lock(hashtextextended('club_members:' || p_club::text, 0)) $$;

-- 5. member administration
create or replace function club_set_role(p_club uuid, p_subject uuid, p_role text) returns text
language plpgsql security definer set search_path = public as $$
declare me int; old_role text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_role not in ('manager', 'receptionist') then raise exception 'bad_role'; end if;      -- owner only through a transfer
  perform lock_club_members(p_club);
  select role into old_role from club_staff where club_id = p_club and profile_id = p_subject for update;   -- waits for running ops
  if not found then raise exception 'not_found'; end if;
  me := club_rank(p_club);
  if me < 3 and not is_admin() then raise exception 'forbidden'; end if;                     -- only owners change roles
  if old_role = 'owner' then raise exception 'forbidden'; end if;                            -- an owner is changed by a transfer
  if old_role = p_role then return 'unchanged'; end if;
  update club_staff set role = p_role where club_id = p_club and profile_id = p_subject;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after)
  values (auth.uid(), case when me = 3 then 'owner' else 'admin' end, p_club, p_subject, 'role_changed', old_role, p_role);
  return 'changed';
end $$;

create or replace function club_remove_member(p_club uuid, p_subject uuid) returns text
language plpgsql security definer set search_path = public as $$
declare me int; old_role text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  perform lock_club_members(p_club);
  select role into old_role from club_staff where club_id = p_club and profile_id = p_subject for update;
  if not found then raise exception 'not_found'; end if;
  me := club_rank(p_club);
  if p_subject = auth.uid() then
    null;                                                                                    -- leaving: any rank (the last owner: refused at commit)
  elsif is_admin() and me < 3 then
    null;
  elsif not (me = 3 or (me = 2 and old_role = 'receptionist')) then
    raise exception 'forbidden';                                                             -- managers remove receptionists only
  end if;
  delete from club_staff where club_id = p_club and profile_id = p_subject;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before)
  values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' when 1 then 'receptionist' else 'admin' end, p_club, p_subject,
          case when p_subject = auth.uid() then 'left' else 'removed' end, old_role);
  return 'removed';
end $$;

-- 6. invitations: a single-use link; acceptance binds the ACCOUNT that accepts; access only after the inviter confirms
create table if not exists club_invitations (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id),
  role text not null check (role in ('owner', 'manager', 'receptionist')),
  token_hash bytea not null unique,
  note text,                                   -- who it is for, in the inviter's words (never an identifier)
  created_by uuid not null, created_at timestamptz not null default now(),
  expires_at timestamptz not null default now() + interval '72 hours',
  accepted_by uuid, accepted_at timestamptz,
  confirmed_by uuid, confirmed_at timestamptz,
  revoked_at timestamptz
);
alter table club_invitations enable row level security;
revoke all on club_invitations from public, anon, authenticated;

create or replace function create_club_invitation(p_club uuid, p_role text, p_note text) returns text
language plpgsql security definer set search_path = public as $$
declare me int := club_rank(p_club); tok text := encode(gen_random_bytes(32), 'hex'); inv uuid;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_role not in ('owner', 'manager', 'receptionist') then raise exception 'bad_role'; end if;
  if not ((me = 3 and p_role in ('manager', 'receptionist')) or (me = 2 and p_role = 'receptionist') or is_admin()) then raise exception 'forbidden'; end if;
  if (select count(*) from club_invitations where club_id = p_club and accepted_at is null and revoked_at is null and expires_at > now()) >= 20 then raise exception 'too_many_invitations'; end if;
  insert into club_invitations (club_id, role, token_hash, note, created_by) values (p_club, p_role, digest(tok, 'sha256'), left(p_note, 80), auth.uid()) returning id into inv;
  insert into club_access_log (actor, actor_rank, club_id, action, role_after, ref) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, p_club, 'invited', p_role, inv);
  return tok;                                   -- shown once; only its hash is stored
end $$;

create or replace function accept_club_invitation(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i club_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into i from club_invitations where token_hash = digest(coalesce(p_token, ''), 'sha256') for update;
  if not found or i.revoked_at is not null or i.expires_at <= now() then raise exception 'invitation_invalid'; end if;
  if i.accepted_at is not null then
    if i.accepted_by = auth.uid() then return jsonb_build_object('status', 'awaiting_confirmation', 'club', i.club_id); end if;
    raise exception 'invitation_invalid';       -- used by someone else: never reusable
  end if;
  if exists (select 1 from club_staff where club_id = i.club_id and profile_id = auth.uid()) then raise exception 'already_member'; end if;
  if exists (select 1 from account_deletions where subject_id = auth.uid() and status not in ('done', 'cancelled')) then raise exception 'account_closing'; end if;
  update club_invitations set accepted_by = auth.uid(), accepted_at = now() where id = i.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_after, ref) values (auth.uid(), 'system', i.club_id, auth.uid(), 'accepted', i.role, i.id);
  return jsonb_build_object('status', 'awaiting_confirmation', 'club', i.club_id);
end $$;

-- the inviter's rank confirms that the account that accepted is the intended person (the website shows its name and a
-- masked e-mail/phone); only then does the membership exist
create or replace function confirm_club_invitation(p_invitation uuid, p_confirm boolean) returns text
language plpgsql security definer set search_path = public as $$
declare i club_invitations%rowtype; me int;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into i from club_invitations where id = p_invitation for update;
  if not found then raise exception 'not_found'; end if;
  me := club_rank(i.club_id);
  if not ((me = 3 and i.role in ('manager', 'receptionist')) or (me = 2 and i.role = 'receptionist') or is_admin()) then raise exception 'not_found'; end if;
  if i.accepted_at is null or i.confirmed_at is not null or i.revoked_at is not null then raise exception 'invitation_invalid'; end if;
  perform lock_club_members(i.club_id);
  if not p_confirm then
    update club_invitations set revoked_at = now() where id = i.id;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, ref, reason) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, i.club_id, i.accepted_by, 'invitation_revoked', i.id, 'not the intended person');
    return 'revoked';
  end if;
  insert into club_staff (club_id, profile_id, role, created_by, invitation_id) values (i.club_id, i.accepted_by, i.role, auth.uid(), i.id);
  update club_invitations set confirmed_by = auth.uid(), confirmed_at = now() where id = i.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_after, ref) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, i.club_id, i.accepted_by, 'confirmed', i.role, i.id);
  return 'confirmed';
end $$;

create or replace function revoke_club_invitation(p_invitation uuid) returns text
language plpgsql security definer set search_path = public as $$
declare i club_invitations%rowtype; me int;
begin
  select * into i from club_invitations where id = p_invitation for update;
  if not found then raise exception 'not_found'; end if;
  me := club_rank(i.club_id);
  if not (i.created_by = auth.uid() or me = 3 or is_admin()) then raise exception 'not_found'; end if;
  if i.confirmed_at is not null or i.revoked_at is not null then return 'unchanged'; end if;
  update club_invitations set revoked_at = now() where id = i.id;
  insert into club_access_log (actor, actor_rank, club_id, action, ref) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, i.club_id, 'invitation_revoked', i.id);
  return 'revoked';
end $$;

-- 7. ownership transfer: owner requests (to an existing member) -> recipient accepts -> MatchSlot admin approves -> atomic
create table if not exists club_ownership_transfers (
  id uuid primary key default gen_random_uuid(),
  club_id uuid not null references clubs(id),
  from_owner uuid not null, to_profile uuid not null,
  keep_previous_as text not null check (keep_previous_as in ('manager', 'none', 'owner')),   -- owner = add a co-owner
  status text not null default 'requested' check (status in ('requested', 'accepted', 'approved', 'refused', 'cancelled', 'expired')),
  requested_at timestamptz not null default now(), accepted_at timestamptz, decided_at timestamptz, decided_by uuid, reason text,
  expires_at timestamptz not null default now() + interval '7 days'
);
create unique index if not exists one_open_transfer_per_club on club_ownership_transfers (club_id) where status in ('requested', 'accepted');
alter table club_ownership_transfers enable row level security;
revoke all on club_ownership_transfers from public, anon, authenticated;

create or replace function request_ownership_transfer(p_club uuid, p_to uuid, p_keep text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if club_rank(p_club) < 3 then raise exception 'forbidden'; end if;
  if not exists (select 1 from club_staff where club_id = p_club and profile_id = p_to and role <> 'owner') then raise exception 'not_a_member'; end if;
  insert into club_ownership_transfers (club_id, from_owner, to_profile, keep_previous_as) values (p_club, auth.uid(), p_to, p_keep) returning id into t;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref) values (auth.uid(), 'owner', p_club, p_to, 'transfer_requested', t);
  return t;
end $$;

create or replace function accept_ownership_transfer(p_transfer uuid) returns text
language plpgsql security definer set search_path = public as $$
declare x club_ownership_transfers%rowtype;
begin
  select * into x from club_ownership_transfers where id = p_transfer for update;
  if not found or x.to_profile <> auth.uid() then raise exception 'not_found'; end if;
  if x.status <> 'requested' or x.expires_at <= now() then raise exception 'transfer_closed'; end if;
  update club_ownership_transfers set status = 'accepted', accepted_at = now() where id = x.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref) values (auth.uid(), 'system', x.club_id, auth.uid(), 'transfer_accepted', x.id);
  return 'accepted';
end $$;

create or replace function approve_ownership_transfer(p_transfer uuid, p_approve boolean, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare x club_ownership_transfers%rowtype;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  select * into x from club_ownership_transfers where id = p_transfer for update;
  if not found then raise exception 'not_found'; end if;
  if x.status <> 'accepted' or x.expires_at <= now() then raise exception 'transfer_closed'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  perform lock_club_members(x.club_id);
  if not p_approve then
    update club_ownership_transfers set status = 'refused', decided_at = now(), decided_by = auth.uid(), reason = p_reason where id = x.id;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, ref, reason) values (auth.uid(), 'admin', x.club_id, x.to_profile, 'transfer_refused', x.id, p_reason);
    return 'refused';
  end if;
  -- the situation may have changed since the request: both must still hold their roles
  perform 1 from club_staff where club_id = x.club_id and profile_id in (x.from_owner, x.to_profile) for update;
  if not exists (select 1 from club_staff where club_id = x.club_id and profile_id = x.from_owner and role = 'owner')
     or not exists (select 1 from club_staff where club_id = x.club_id and profile_id = x.to_profile) then raise exception 'transfer_stale'; end if;
  update club_staff set role = 'owner' where club_id = x.club_id and profile_id = x.to_profile;
  if x.keep_previous_as = 'manager' then update club_staff set role = 'manager' where club_id = x.club_id and profile_id = x.from_owner;
  elsif x.keep_previous_as = 'none' then delete from club_staff where club_id = x.club_id and profile_id = x.from_owner; end if;
  update club_ownership_transfers set status = 'approved', decided_at = now(), decided_by = auth.uid(), reason = p_reason where id = x.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, ref, reason)
  values (auth.uid(), 'admin', x.club_id, x.to_profile, 'transfer_approved', null, 'owner', x.id, p_reason);
  return 'approved';
end $$;

grant execute on function club_set_role(uuid, uuid, text), club_remove_member(uuid, uuid), create_club_invitation(uuid, text, text),
  accept_club_invitation(text), confirm_club_invitation(uuid, boolean), revoke_club_invitation(uuid),
  request_ownership_transfer(uuid, uuid, text), accept_ownership_transfer(uuid), approve_ownership_transfer(uuid, boolean, text) to authenticated;
