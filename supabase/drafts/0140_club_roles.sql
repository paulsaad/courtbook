-- DRAFT 0140 — club roles (0.9.0, Track B). NOT in supabase/migrations: applied only to local databases by
-- supabase/tests/club090/build.sh. Number provisional (0136 is staged; 0137–0139 left free). Source: the 7 Dec
-- prototype supabase/prototypes/club_roles (schema.sql + rewrite.sql, design docs/club/ARCHITECTURE.md), unchanged
-- except the rewrite map, which now also covers 0128's staff_book_req / desk_withdraw_request / desk_request_outcome.
-- Roles on the existing membership table: owner (3) > manager (2) > receptionist (1). Admin is not a rank.
-- OPEN for Paul: whether three responsibilities are wanted (D-R1); this draft lets the portal show what each sees.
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
                                             'transfer_cancelled', 'transfer_expired', 'admin_access', 'owner_assigned', 'closed_account',
                                             'drawer_closed_by_owner')),
  role_before text, role_after text, ref uuid, reason text,
  request_id uuid,                                   -- the caller's x-request-id when it is a UUID (correlation), else null
  origin     text not null default 'app'             -- app (signed-in call) | admin (MatchSlot staff) | system (no user)
             check (origin in ('app', 'admin', 'system'))
);
create index if not exists club_access_log_club_at on club_access_log (club_id, at desc);
-- correlation and origin are filled for every row, whoever inserts it
create or replace function club_access_log_fill() returns trigger language plpgsql security definer set search_path = public as $$
declare h text := current_setting('request.headers', true);
begin
  begin new.request_id := coalesce(new.request_id, (h::json ->> 'x-request-id')::uuid); exception when others then new.request_id := null; end;
  new.origin := case when new.actor_rank = 'admin' and new.actor is not null then 'admin'
                     when auth.uid() is null or (new.actor is null and new.actor_rank = 'system') then 'system' else 'app' end;
  return new;
end $$;
drop trigger if exists club_access_log_fill on club_access_log;
create trigger club_access_log_fill before insert on club_access_log for each row execute function club_access_log_fill();
alter table club_access_log enable row level security;
revoke all on club_access_log from public, anon, authenticated;
-- Append-only. Campaign IV (WS3): the one change ever allowed is a privacy redaction of the free-text reason, by the
-- privacy function of 0151 only (a transaction-local flag; no signed-in role has UPDATE here), to exactly
-- '[removed on request]', every other column unchanged. No delete.
create or replace function club_access_log_immutable() returns trigger language plpgsql as $$
begin
  if tg_op = 'UPDATE' and current_setting('club090.privacy_redaction', true) = 'on'
     and old.reason is not null and new.reason = '[removed on request]'
     and (to_jsonb(new) - 'reason') = (to_jsonb(old) - 'reason') then
    return new;
  end if;
  raise exception 'access_log_append_only';
end $$;
drop trigger if exists club_access_log_immutable on club_access_log;
create trigger club_access_log_immutable before update or delete on club_access_log for each row execute function club_access_log_immutable();

-- 3. helpers. Rank: owner 3, manager 2, receptionist 1, none 0. Admin is NOT a rank: a separate, audited path.
create or replace function rank_of(p_role text) returns int language sql immutable as $$
  select case p_role when 'owner' then 3 when 'manager' then 2 when 'receptionist' then 1 else 0 end $$;
-- F-R1 / R-2 (13 Dec): an account whose closure has started (deletion_requested: requested, closing, closed, held,
-- data removed) or that MatchSlot has suspended (account_suspensions) holds NO club power, member or admin, from its
-- next call on, whatever token it still holds: every helper below and is_staff_of ask this first. Before, such a member
-- kept every club power until the access token expired (closure) or for the whole suspension. Membership itself is
-- untouched (the owner removes people; an unsuspended account gets its powers back).
create or replace function club_powers_barred(p uuid) returns boolean language sql stable security definer set search_path = public as $$
  select p is not null and (deletion_requested(p) or exists (select 1 from account_suspensions s where s.profile_id = p)) $$;
revoke all on function club_powers_barred(uuid) from public, anon, authenticated;
create or replace function club_rank(p_club uuid) returns int language sql stable security definer set search_path = public as $$
  select case when club_powers_barred(auth.uid()) then 0
              else coalesce((select rank_of(role) from club_staff where club_id = p_club and profile_id = auth.uid()), 0) end $$;
-- reads, RLS, stable functions: no lock, no write
create or replace function club_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select not club_powers_barred(auth.uid()) and (club_rank(p_club) >= p_min or is_admin()) $$;
-- changes: the caller's membership row is held FOR SHARE until the transaction ends, so a removal or demotion (which
-- updates or deletes that row) waits for operations already running and every later operation sees the new role.
-- Admins pass, and each use is written to the access log in the same transaction.
create or replace function club_can(p_club uuid, p_min int) returns boolean language plpgsql volatile security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null or p_club is null then return false; end if;
  if club_powers_barred(auth.uid()) then return false; end if;   -- F-R1 / R-2
  select role into r from club_staff where club_id = p_club and profile_id = auth.uid() for share;
  if rank_of(r) >= p_min then return true; end if;
  -- D-A1 (decided 11 Dec: read-only): app_settings club090.admin_club_changes = 'refused', recorded below, so this
  -- branch is closed; it opens only if that row is deliberately set to exactly 'allowed' (audited, never money).
  -- Onboarding assistance is NOT here: it is an explicit list of set-up operations in 0153 (club_setup_*).
  if admin_may_change_club() then
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (auth.uid(), 'admin', p_club, 'admin_access', 'rank ' || p_min);
    return true;
  end if;
  return false;
end $$;
-- Club MONEY writes (11 Dec, WS23): membership only. The roles matrix (docs/club/ROLES-AND-EMERGENCY-9DEC.md) gives a
-- platform admin no money writes at all (refund settlement, waivers, voids, payments, drawers), whatever D-A1 says, and
-- E5 keeps money out of every emergency window. These are club_can without the admin branch: the same FOR SHARE lock on
-- the caller's own membership row (a removal waits for the write, later writes are refused).
create or replace function club_member_can(p_club uuid, p_min int) returns boolean language plpgsql volatile security definer set search_path = public as $$
declare r text;
begin
  if auth.uid() is null or p_club is null then return false; end if;
  if club_powers_barred(auth.uid()) then return false; end if;   -- F-R1 / R-2
  select role into r from club_staff where club_id = p_club and profile_id = auth.uid() for share;
  return rank_of(r) >= p_min;
end $$;
create or replace function require_club_member_rank(p_club uuid, p_min int) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;   -- same answers as require_club_rank
  if not club_member_can(p_club, p_min) then raise exception 'forbidden'; end if;
end $$;
-- OD-3 (decided 11 Dec): a club's internal money (drawers, the desk ledger, customers' money histories, staff money
-- activity, the club's daily money reports) is read by the club's members only, never by admin status alone. Reads of
-- platform money (online payments and fees, refunds due online, settlements and payouts) keep club_rank_at_least.
create or replace function club_member_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and p_club is not null and not club_powers_barred(auth.uid())
     and rank_of((select role from club_staff where club_id = p_club and profile_id = auth.uid())) >= p_min $$;
revoke all on function club_member_rank_at_least(uuid, int) from public, anon;
grant execute on function club_member_rank_at_least(uuid, int) to authenticated;
revoke all on function club_member_can(uuid, int), require_club_member_rank(uuid, int) from public, anon;
grant execute on function club_member_can(uuid, int), require_club_member_rank(uuid, int) to authenticated;

-- D-A1 in one place: may a platform administrator CHANGE this club's data? Decided by Paul on 11 Dec: NO, read-only
-- (app_settings club090.admin_club_changes = 'refused'). MatchSlot's own duties (approving an ownership transfer,
-- assigning the first owner, approval and publication in 0153, moderation) keep is_admin(); onboarding assistance is
-- 0153's explicit list of set-up operations, for a club not yet approved. No money operation by admin status alone.
-- Review 10 Dec (S3): fail closed. Only the exact value 'allowed' lets an admin change club data; a missing row, an
-- empty or misspelt value (e.g. 'Allowed', 'yes') means read-only. The decided value is recorded explicitly below.
create or replace function admin_club_changes_allowed() returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select value = 'allowed' from app_settings where key = 'club090.admin_club_changes'), false) $$;
revoke all on function admin_club_changes_allowed() from public, anon, authenticated;
insert into app_settings (key, value) values ('club090.admin_club_changes', 'refused')
  on conflict (key) do update set value = excluded.value;   -- D-A1 decided 11 Dec: read-only
create or replace function admin_may_change_club() returns boolean language sql stable security definer set search_path = public as $$
  select is_admin() and admin_club_changes_allowed() and not club_powers_barred(auth.uid()) $$;
revoke all on function admin_may_change_club() from public, anon;
grant execute on function admin_may_change_club() to authenticated;   -- used inside write policies; answers only about the caller
-- write policies (direct table changes): rank, or an admin while D-A1 allows it. Reads keep club_rank_at_least.
create or replace function club_rank_may_change(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as $$
  select club_rank(p_club) >= p_min or admin_may_change_club() $$;
revoke all on function club_rank_may_change(uuid, int) from public, anon;
grant execute on function club_rank_may_change(uuid, int) to authenticated;

-- the 0.8.0 staff gate (0001: desk functions and row policies) answers the same way (F-R1 / R-2)
create or replace function is_staff_of(p_club uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select not club_powers_barred(auth.uid()) and (is_admin() or exists (
    select 1 from club_staff where club_id = p_club and profile_id = auth.uid()
  ));
$$;

create or replace function require_club_rank(p_club uuid, p_min int) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_can(p_club, p_min) then raise exception 'forbidden'; end if;
end $$;
revoke all on function club_can(uuid, int), require_club_rank(uuid, int) from public, anon;
grant execute on function club_rank(uuid), club_rank_at_least(uuid, int), club_can(uuid, int), require_club_rank(uuid, int) to authenticated;

-- the media editor check (called by the server route, as the service role, with the actor): manager or owner of THAT
-- club; a platform admin only under D-A1 (admin_club_changes exactly 'allowed'), audited like club_can. Review 10 Dec:
-- this check used to let any admin through on its own, whatever the setting.
create or replace function assert_club_editor_as(p_actor uuid, p_club uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin
  if p_actor is null then raise exception 'not_authenticated'; end if;
  if club_powers_barred(p_actor) then raise exception 'forbidden'; end if;   -- F-R1 / R-2
  if exists (select 1 from club_staff where club_id = p_club and profile_id = p_actor and rank_of(role) >= 2 for share) then return; end if;
  if exists (select 1 from profiles where id = p_actor and 'admin' = any(roles))
     and admin_club_changes_allowed() then   -- S3: fail closed, as admin_may_change_club
    insert into club_access_log (actor, actor_rank, club_id, action, reason) values (p_actor, 'admin', p_club, 'admin_access', 'media');
    return;
  end if;
  raise exception 'forbidden';
end $$;
revoke all on function assert_club_editor_as(uuid, uuid) from public, anon, authenticated;

-- 4. owner continuity: at commit, a published club has an owner
create or replace function club_keeps_an_owner() returns trigger language plpgsql security definer set search_path = public as $$
declare c uuid := coalesce(old.club_id, new.club_id);
begin
  -- only a change that takes an owner away (removal, or a role change away from owner) can leave the club without one.
  -- (11 Dec: the first version refused ANY member change in an active club with no owner, and every club is ownerless
  -- right after this migration until its first owner is assigned: removing a former employee was impossible there.)
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role is distinct from 'owner' or new.club_id is distinct from old.club_id)
     and exists (select 1 from clubs where id = c and active) and not exists (select 1 from club_staff where club_id = c and role = 'owner') then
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
  if me < 3 and not admin_may_change_club() then raise exception 'forbidden'; end if;         -- only owners change roles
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
  elsif admin_may_change_club() and me < 3 then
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
declare me int := club_rank(p_club); tok text := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''); inv uuid;   -- 244 random bits, built-in only
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if p_role not in ('owner', 'manager', 'receptionist') then raise exception 'bad_role'; end if;
  if not ((me = 3 and p_role in ('manager', 'receptionist')) or (me = 2 and p_role = 'receptionist') or admin_may_change_club()) then raise exception 'forbidden'; end if;
  if (select count(*) from club_invitations where club_id = p_club and accepted_at is null and revoked_at is null and expires_at > now()) >= 20 then raise exception 'too_many_invitations'; end if;
  insert into club_invitations (club_id, role, token_hash, note, created_by) values (p_club, p_role, sha256(convert_to(tok, 'UTF8')), left(p_note, 80), auth.uid()) returning id into inv;
  insert into club_access_log (actor, actor_rank, club_id, action, role_after, ref) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, p_club, 'invited', p_role, inv);
  return tok;                                   -- shown once; only its hash is stored
end $$;

create or replace function accept_club_invitation(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare i club_invitations%rowtype;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  select * into i from club_invitations where token_hash = sha256(convert_to(coalesce(p_token, ''), 'UTF8')) for update;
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
  if not ((me = 3 and i.role in ('manager', 'receptionist')) or (me = 2 and i.role = 'receptionist') or admin_may_change_club()) then raise exception 'not_found'; end if;
  if i.accepted_at is null or i.confirmed_at is not null or i.revoked_at is not null or i.expires_at + interval '7 days' <= now() then raise exception 'invitation_invalid'; end if;
  if p_confirm and exists (select 1 from account_deletions where subject_id = i.accepted_by and status not in ('done', 'cancelled')) then raise exception 'account_closing'; end if;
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
  if not (i.created_by = auth.uid() or me = 3 or admin_may_change_club()) then raise exception 'not_found'; end if;
  if i.confirmed_at is not null or i.revoked_at is not null then return 'unchanged'; end if;
  update club_invitations set revoked_at = now() where id = i.id;
  insert into club_access_log (actor, actor_rank, club_id, action, ref) values (auth.uid(), case me when 3 then 'owner' when 2 then 'manager' else 'admin' end, i.club_id, 'invitation_revoked', i.id);
  return 'revoked';
end $$;

-- 6b. the team page's view of invitations (team management UI, 10 Dec). Who may see an invitation is who may confirm it:
-- an owner sees every invitation of the club, a manager those for receptionists; the accepting account is shown by
-- name and a MASKED e-mail, so the inviter can check it is the intended person without learning the full address.
create or replace function club_invitations_list(p_club uuid)
returns table (id uuid, role text, note text, created_at timestamptz, expires_at timestamptz, status text,
               accepted_name text, accepted_contact text, created_by_me boolean)
language plpgsql stable security definer set search_path = public as $$
declare me int := club_rank(p_club);
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if me < 2 and not is_admin() then raise exception 'forbidden'; end if;
  return query
  select i.id, i.role, i.note, i.created_at, i.expires_at,
         case when i.revoked_at is not null then 'revoked'
              when i.confirmed_at is not null then 'confirmed'
              when i.accepted_at is not null and i.expires_at + interval '7 days' <= now() then 'expired'
              when i.accepted_at is not null then 'awaiting_confirmation'
              when i.expires_at <= now() then 'expired'
              else 'pending' end,
         case when i.accepted_at is not null then p.name end,
         case when i.accepted_at is not null and u.email is not null
              then left(split_part(u.email, '@', 1), 1) || '***@' || split_part(u.email, '@', 2) end,
         i.created_by = auth.uid()
    from club_invitations i
    left join profiles p on p.id = i.accepted_by
    left join auth.users u on u.id = i.accepted_by
   where i.club_id = p_club and (me = 3 or is_admin() or i.role = 'receptionist')
     and i.created_at > now() - interval '30 days'
   order by i.created_at desc
   limit 50;
end $$;
revoke all on function club_invitations_list(uuid) from public, anon;
grant execute on function club_invitations_list(uuid) to authenticated;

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

create or replace function expire_ownership_transfers(p_club uuid) returns void language sql security definer set search_path = public as $$
  with x as (update club_ownership_transfers set status = 'expired', decided_at = now()
              where club_id = p_club and status in ('requested', 'accepted') and expires_at <= now() returning id, club_id, to_profile)
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref) select null, 'system', club_id, to_profile, 'transfer_expired', id from x
$$;

create or replace function request_ownership_transfer(p_club uuid, p_to uuid, p_keep text) returns uuid
language plpgsql security definer set search_path = public as $$
declare t uuid;
begin
  if club_rank(p_club) < 3 then raise exception 'forbidden'; end if;
  perform expire_ownership_transfers(p_club);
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
  -- review of #435 (11 Dec): an admin never approves a transfer that makes them the club's owner (or one they asked for)
  if p_approve and auth.uid() in (x.to_profile, x.from_owner) then raise exception 'self_approval'; end if;
  perform lock_club_members(x.club_id);
  if not p_approve then
    update club_ownership_transfers set status = 'refused', decided_at = now(), decided_by = auth.uid(), reason = p_reason where id = x.id;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, ref, reason) values (auth.uid(), 'admin', x.club_id, x.to_profile, 'transfer_refused', x.id, p_reason);
    return 'refused';
  end if;
  -- the situation may have changed since the request: both must still hold their roles
  perform 1 from club_staff where club_id = x.club_id and profile_id in (x.from_owner, x.to_profile) for update;
  if not exists (select 1 from club_staff where club_id = x.club_id and profile_id = x.from_owner and role = 'owner')
     or not exists (select 1 from club_staff where club_id = x.club_id and profile_id = x.to_profile) then
    -- closed, not left open: an open transfer would block every new request until it expired
    update club_ownership_transfers set status = 'refused', decided_at = now(), decided_by = auth.uid(), reason = 'stale: ' || p_reason where id = x.id;
    insert into club_access_log (actor, actor_rank, club_id, subject, action, ref, reason) values (auth.uid(), 'admin', x.club_id, x.to_profile, 'transfer_refused', x.id, 'stale');
    return 'stale';
  end if;
  update club_staff set role = 'owner' where club_id = x.club_id and profile_id = x.to_profile;
  if x.keep_previous_as = 'manager' then update club_staff set role = 'manager' where club_id = x.club_id and profile_id = x.from_owner;
  elsif x.keep_previous_as = 'none' then delete from club_staff where club_id = x.club_id and profile_id = x.from_owner; end if;
  update club_ownership_transfers set status = 'approved', decided_at = now(), decided_by = auth.uid(), reason = p_reason where id = x.id;
  -- D5: the previous owner's open invitations end with their ownership (unless they stay a co-owner)
  if x.keep_previous_as <> 'owner' then
    with r as (update club_invitations set revoked_at = now() where club_id = x.club_id and created_by = x.from_owner and confirmed_at is null and revoked_at is null returning id)
    insert into club_access_log (actor, actor_rank, club_id, action, ref, reason) select auth.uid(), 'admin', x.club_id, 'invitation_revoked', id, 'ownership transferred' from r;
  end if;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, ref, reason)
  values (auth.uid(), 'admin', x.club_id, x.to_profile, 'transfer_approved', null, 'owner', x.id, p_reason);
  return 'approved';
end $$;

create or replace function cancel_ownership_transfer(p_transfer uuid) returns text
language plpgsql security definer set search_path = public as $$
declare x club_ownership_transfers%rowtype;
begin
  select * into x from club_ownership_transfers where id = p_transfer for update;
  if not found or not (x.from_owner = auth.uid() or x.to_profile = auth.uid() or is_admin()) then raise exception 'not_found'; end if;
  if x.status not in ('requested', 'accepted') then return 'unchanged'; end if;
  update club_ownership_transfers set status = 'cancelled', decided_at = now(), decided_by = auth.uid() where id = x.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref)
  values (auth.uid(), case when is_admin() and auth.uid() not in (x.from_owner, x.to_profile) then 'admin' when auth.uid() = x.from_owner then 'owner' else 'system' end,
          x.club_id, x.to_profile, 'transfer_cancelled', x.id);
  return 'cancelled';
end $$;

-- Recovery (and the first owner of a new club): a MatchSlot admin makes a member, or an account, an owner. Never silent:
-- a reason is required and the change is in the club's access log with the role before. It removes no one.
create or replace function admin_set_club_owner(p_club uuid, p_profile uuid, p_reason text) returns text
language plpgsql security definer set search_path = public as $$
declare old_role text;
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'not_found'; end if;
  if exists (select 1 from account_deletions where subject_id = p_profile and status not in ('done', 'cancelled')) then raise exception 'account_closing'; end if;
  perform lock_club_members(p_club);
  select role into old_role from club_staff where club_id = p_club and profile_id = p_profile for update;
  if old_role = 'owner' then return 'unchanged'; end if;
  insert into club_staff (club_id, profile_id, role, created_by) values (p_club, p_profile, 'owner', auth.uid())
  on conflict (club_id, profile_id) do update set role = 'owner';
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'admin', p_club, p_profile, 'owner_assigned', old_role, 'owner', p_reason);
  return 'assigned';
end $$;

-- The owner's view of the access log: who did what to whom, by name, newest first; no tokens, no hashes, no e-mails
create or replace function club_access_log_list(p_club uuid, p_limit int default 50, p_before timestamptz default null)
returns table (at timestamptz, actor text, actor_rank text, action text, subject text, role_before text, role_after text, reason text, origin text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not club_rank_at_least(p_club, 3) then raise exception 'forbidden'; end if;
  return query
  select l.at, coalesce(pa.name, case when l.actor is null then 'MatchSlot' else '(closed account)' end), l.actor_rank, l.action,
         coalesce(ps.name, case when l.subject is null then null else '(closed account)' end), l.role_before, l.role_after, l.reason, l.origin
    from club_access_log l
    left join profiles pa on pa.id = l.actor left join profiles ps on ps.id = l.subject
   where l.club_id = p_club and (p_before is null or l.at < p_before)   -- MatchSlot support changes included: owners see them
   order by l.at desc limit least(greatest(coalesce(p_limit, 50), 1), 200);
end $$;

grant execute on function cancel_ownership_transfer(uuid), admin_set_club_owner(uuid, uuid, text), club_access_log_list(uuid, int, timestamptz) to authenticated;
grant execute on function club_set_role(uuid, uuid, text), club_remove_member(uuid, uuid), create_club_invitation(uuid, text, text),
  accept_club_invitation(text), confirm_club_invitation(uuid, boolean), revoke_club_invitation(uuid),
  request_ownership_transfer(uuid, uuid, text), accept_ownership_transfer(uuid), approve_ownership_transfer(uuid, boolean, text) to authenticated;

-- ---------------------------------------------------------------- rewrite of the staff gates
-- (rewrite step of the club-roles draft) rewrite every staff-gated function and policy to its minimum rank (docs/club/ARCHITECTURE.md §3).
-- Reads (stable functions, read-only volatile desk functions, policies): club_rank_at_least(club, n) — no lock.
-- Changes (volatile functions that write): club_can(club, n) — holds the caller's membership row FOR SHARE.
create temp table rank_map (fn text primary key, min_rank int not null, kind text not null check (kind in ('read', 'memberread', 'change', 'money')));
insert into rank_map values
  -- receptionist (1)
  ('club_booking_contacts', 1, 'read'), ('club_recent_guests', 1, 'read'), ('club_common_duration', 1, 'read'),
  ('club_courts_free_now', 1, 'read'), ('desk_walk_in_landed', 1, 'read'), ('desk_payment_states', 1, 'read'),
  ('desk_booking', 1, 'read'), ('desk_bookings', 1, 'read'), ('desk_cancelled_bookings', 1, 'read'), ('desk_occupancy', 1, 'read'),
  ('coach_availability', 1, 'read'), ('match_detail', 1, 'read'), ('club_visible_to_me', 1, 'read'), ('player_names', 1, 'read'),
  ('quote_move', 1, 'read'),
  ('staff_book', 1, 'change'), ('staff_block', 1, 'change'), ('mark_no_show', 1, 'change'), ('move_booking_priced', 1, 'change'),
  ('club_cancel_booking', 1, 'change'),
  -- 0128 (walk-in request ids), added 9 Dec for the draft
  ('staff_book_req', 1, 'change'), ('desk_withdraw_request', 1, 'change'), ('desk_request_outcome', 1, 'read'),
  -- manager (2)
  ('club_coach_requests', 2, 'read'), ('club_readiness', 2, 'read'), ('club_staff_list', 2, 'read'),
  ('close_club', 2, 'change'), ('set_club_base_prices', 2, 'change'), ('update_club_settings', 2, 'change'),
  ('set_club_contact', 2, 'change'), ('decide_coach_club', 2, 'change'),
  -- owner (3): money
  ('payments_summary', 3, 'read'), ('payments_list', 3, 'read'), ('refunds_due', 3, 'read'), ('club_balances', 3, 'read'),
  ('mark_refunded', 3, 'money');   -- money: members only, never an admin (WS23)

do $$
declare r record; def text; n int; done int := 0;
begin
  for r in select p.oid, m.fn, m.min_rank, m.kind from rank_map m join pg_proc p on p.proname = m.fn
           join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public' loop
    def := pg_get_functiondef(r.oid);
    n := (select count(*) from regexp_matches(def, 'is_staff_of\(', 'g'));
    if n = 0 then continue; end if;                       -- an overload without a gate (e.g. the retired 5-arg move)
    def := regexp_replace(def, 'is_staff_of\(([a-z_.]+)\)',
             case r.kind when 'read' then 'club_rank_at_least(\1, ' when 'memberread' then 'club_member_rank_at_least(\1, ' when 'money' then 'club_member_can(\1, ' else 'club_can(\1, ' end || r.min_rank || ')', 'g');
    -- a change function's own "or is_admin()" alternative follows D-A1 like club_can (review 10 Dec: set_club_contact,
    -- set_club_base_prices, staff_book, staff_book_req, desk_withdraw_request let an admin through whatever the setting)
    if r.kind = 'change' then def := replace(def, 'is_admin()', 'admin_may_change_club()'); end if;
    -- a read's own "or is_admin()" alternative after its gate is redundant (club_rank_at_least admits an admin) and
    -- would let an admin past the gate's other conditions (0153: a retired device-test fixture). Review of #458, 13 Dec.
    if r.kind = 'read' then
      def := regexp_replace(def, '\(club_rank_at_least\(([a-z_.]+), ([0-9]+)\) or is_admin\(\)\) then raise', 'club_rank_at_least(\1, \2) then raise', 'g');
    end if;
    if def ~ 'is_staff_of\(' then raise exception 'unrewritten gate left in %', r.fn; end if;
    execute def; done := done + 1;
    update rank_map set min_rank = -min_rank where fn = r.fn and min_rank > 0;   -- mark as rewritten at least once
  end loop;
  if exists (select 1 from rank_map where min_rank > 0) then
    raise exception 'no gate rewritten in: %', (select string_agg(fn, ', ') from rank_map where min_rank > 0);
  end if;
  raise notice 'rewrote % function bodies', done;
end $$;

-- set_club_venue and the media route: manager or owner, checked at the moment of the change
create or replace function assert_club_editor(p_club uuid) returns void language plpgsql volatile security definer set search_path = public as $$
begin perform require_club_rank(p_club, 2); end $$;

-- policies
do $$
declare r record; q text; w text; lvl int; sql text;
begin
  for r in select * from pg_policies where schemaname = 'public' and coalesce(qual, '') || coalesce(with_check, '') ~ 'is_staff_of' loop
    lvl := case r.tablename when 'club_payouts' then 3 when 'courts' then 2 when 'price_rules' then 2 when 'coach_clubs' then 2 else 1 end;
    if r.cmd = 'ALL' then raise exception 'policy % on % covers reads and writes: split it first', r.policyname, r.tablename; end if;
    q := regexp_replace(r.qual, 'is_staff_of\(([a-z_.]+)\)',
           case r.cmd when 'SELECT' then 'club_rank_at_least(\1, ' else 'club_rank_may_change(\1, ' end || lvl || ')', 'g');
    w := regexp_replace(r.with_check, 'is_staff_of\(([a-z_.]+)\)', 'club_rank_may_change(\1, ' || lvl || ')', 'g');
    execute format('drop policy %I on %I', r.policyname, r.tablename);
    sql := format('create policy %I on %I as %s for %s to %s', r.policyname, r.tablename, r.permissive, r.cmd, array_to_string(r.roles, ', '));
    if q is not null then sql := sql || ' using (' || q || ')'; end if;
    if w is not null then sql := sql || ' with check (' || w || ')'; end if;
    execute sql;
  end loop;
end $$;
-- S5: two identical club_payouts read policies; keep one
drop policy if exists "club_payouts: admin read" on club_payouts;

-- D-A1 outside the staff gates (review 10 Dec). With admin_club_changes = 'refused' a platform admin changes no club
-- data, except MatchSlot's own duties, kept on purpose and listed in DECISIONS.md (D-A1): creating a club, publishing or
-- unpublishing it, its service fee, payment mode and demo flag, recording a payout, assigning an owner, approving an
-- ownership transfer. Everything else is refused, including renaming a club and adding or removing staff directly.
-- (a) admin-only 0.8.0 functions that change a club's people: add_club_staff, remove_club_staff
do $$
declare r record; def text;
begin
  for r in select p.oid, p.proname from pg_proc p join pg_namespace s on s.oid = p.pronamespace and s.nspname = 'public'
            where p.proname in ('add_club_staff', 'remove_club_staff') loop
    def := pg_get_functiondef(r.oid);
    if def !~ 'is_admin\(\)' then raise exception 'no admin gate in %', r.proname; end if;
    execute replace(def, 'is_admin()', 'admin_may_change_club()');
  end loop;
end $$;
-- (b) direct table writes by an admin
drop policy if exists "club_staff: admin" on club_staff;
create policy "club_staff: admin read" on club_staff for select to public using (is_admin());
create policy "club_staff: admin insert" on club_staff for insert to public with check (admin_may_change_club());
create policy "club_staff: admin update" on club_staff for update to public using (admin_may_change_club()) with check (admin_may_change_club());
create policy "club_staff: admin delete" on club_staff for delete to public using (admin_may_change_club());
drop policy if exists "bookings: staff delete" on bookings;
create policy "bookings: staff delete" on bookings for delete to public using (admin_may_change_club());
-- (c) the clubs row: the admin update policy stays (publishing, fee, payment mode are duties); a trigger refuses any
-- other column an admin who is not the club's manager or owner tries to change while D-A1 is 'refused'
create or replace function clubs_admin_guard() returns trigger language plpgsql security definer set search_path = public as $$
-- (11 Dec) 0153's approval and publication record is a duty too; its own guard lets only 0153's functions write it.
declare duty text[] := array['active', 'service_fee_usd', 'payment_mode', 'is_demo', 'approved_at', 'approved_by', 'approval_reason',
                             'first_published_at', 'unpublished_at', 'unpublished_reason', 'in_service_before_090'];
begin
  if auth.uid() is null or not is_admin() or admin_may_change_club() or club_rank(new.id) >= 2 then return new; end if;
  if (to_jsonb(new) - duty) is distinct from (to_jsonb(old) - duty) then raise exception 'forbidden'; end if;
  return new;
end $$;
revoke all on function clubs_admin_guard() from public, anon, authenticated;
drop trigger if exists clubs_admin_guard on clubs;
create trigger clubs_admin_guard before update on clubs for each row execute function clubs_admin_guard();

-- the old helper must no longer grant anything that matters: every remaining caller is listed by test.sh

-- ---------------------------------------------------------------- privileges (C5 audit, 10 Dec)
-- A new function is executable by PUBLIC (so by anon) unless revoked. Club calls: signed-in users only (each checks the
-- caller's rank itself). Internal helpers and trigger functions: no client role at all.
revoke all on function accept_club_invitation(text), accept_ownership_transfer(uuid), admin_set_club_owner(uuid, uuid, text),
  approve_ownership_transfer(uuid, boolean, text), cancel_ownership_transfer(uuid), club_access_log_list(uuid, int, timestamptz),
  club_rank(uuid), club_rank_at_least(uuid, int), club_remove_member(uuid, uuid), club_set_role(uuid, uuid, text),
  confirm_club_invitation(uuid, boolean), create_club_invitation(uuid, text, text), request_ownership_transfer(uuid, uuid, text),
  revoke_club_invitation(uuid), rank_of(text) from public, anon;
grant execute on function club_rank(uuid), club_rank_at_least(uuid, int), rank_of(text) to authenticated;
revoke all on function club_access_log_fill(), club_access_log_immutable(), club_keeps_an_owner(), expire_ownership_transfers(uuid),
  lock_club_members(uuid) from public, anon, authenticated;
