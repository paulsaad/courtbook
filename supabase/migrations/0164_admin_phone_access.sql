-- 0164 — stage s14 (DEVELOPMENT; Main, 21 Dec). Admin access to players' account phone numbers (register G6).
-- Paul (21 Dec): "Admin access to player phone numbers should be restricted to legitimate operational needs, with
-- appropriate access logging."
-- Before: (1) the table policies "profiles: read own" / "profiles: update own" had an admin branch
--   (id = auth.uid() OR is_admin()), so an admin could read, and change, EVERY profile (phone included) through the
--   API, unrecorded. No website or app screen uses that branch: every client read of profiles is the signed-in
--   account's own row. (2) admin_account_deletions returned the full phone of every account being deleted.
-- After:
--   * profiles policies: own row only. Admin work goes through security-definer functions, as it already does.
--   * admin_account_deletions: same shape; the phone is masked to its last 3 digits (0146's mask_phone).
--   * admin_player_contact(profile, purpose, reason): the ONLY way an admin reads a player's full account phone.
--     Admin only, never for the caller's own account. The purpose must be one of five, and the first three must be
--     backed by a real case: an unfinished account deletion, an open report by or about the player, a booking of
--     theirs in the last 90 days or the future. 'safety' and 'account_support' have no case to check; for every
--     purpose a written reason (10–300 characters) is required. Every read is recorded in admin_support_access
--     (who, when, whom, purpose, reason) in the same transaction: no record, no number.
--   Club walk-in and booking contact phones are unchanged: 0146 already masks and records an admin's reads of them.
--   * No self-made club membership: a club member sees unmasked contact phones without an admin record, so an
--     administrator may not make themselves a member through the admin paths (add_club_staff; confirming their own
--     acceptance of an invitation). Both paths already need club090.admin_club_changes = 'allowed' (default 'refused');
--     this closes them even when it is allowed, as admin_set_club_owner, admin_decide_club_application and
--     admin_resolve_ownership_handover already refuse self_assignment. Bodies otherwise exactly 0016 / 0136.
--   Club and coach APPLICATION phones are application data the applicant gives for verification; unchanged.
-- c5 and the staging builds never read another account's profile (stage-compat at s14: 0 refused, 0 regressions).
-- No BEGIN or COMMIT of its own (applied with psql -1).

-- ------------------------------------------------------------------------------------------------- profiles: own only
drop policy if exists "profiles: read own" on profiles;
create policy "profiles: read own" on profiles for select using (id = auth.uid());
drop policy if exists "profiles: update own" on profiles;
create policy "profiles: update own" on profiles for update using (id = auth.uid());

-- ------------------------------------------------------------------------------------------- the access record grows
alter table admin_support_access add column if not exists subject_id uuid;     -- no foreign key: outlives the account
alter table admin_support_access add column if not exists purpose text;
alter table admin_support_access add column if not exists reason text;
alter table admin_support_access drop constraint if exists admin_support_access_action_check;
alter table admin_support_access add constraint admin_support_access_action_check check (action in (
  'admin_booking_summary', 'desk_bookings', 'desk_cancelled_bookings', 'desk_occupancy', 'desk_booking',
  'desk_payment_states', 'club_cancel_booking', 'club_customers', 'club_find_bookings', 'club_booking_contacts',
  'club_recent_guests', 'admin_player_contact'));
alter table admin_support_access drop constraint if exists admin_support_access_contact_check;
alter table admin_support_access add constraint admin_support_access_contact_check check (
  action <> 'admin_player_contact'
  or (subject_id is not null
      and purpose in ('account_deletion', 'report', 'booking_dispute', 'safety', 'account_support')
      and char_length(btrim(reason)) between 10 and 300));

-- ------------------------------------------------------------------------------- deletion board: masked phone only
create or replace function admin_account_deletions()
returns table (subject_id uuid, status text, requested_at timestamptz, requested_via text, name text, phone text,
               upcoming_bookings integer, upcoming_games_organised integer, open_reports_about integer, refusal text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not is_admin() then raise exception 'forbidden'; end if;
  return query
  select d.subject_id, d.status, d.requested_at, d.requested_via, p.name, mask_phone(p.phone),
    (select count(*)::int from bookings b where b.player_id = d.subject_id and b.status in ('confirmed', 'pending') and b.start_at > now()),
    (select count(*)::int from matches m where m.organizer_id = d.subject_id and m.status <> 'cancelled' and m.start_at > now()),
    (select count(*)::int from reports r where r.status = 'open' and (r.profile_id = d.subject_id or (r.target_kind = 'player' and r.target_key = d.subject_id))),
    deletion_refusal(d.subject_id)
  from account_deletions d left join profiles p on p.id = d.subject_id
  where d.status in ('requested', 'closing', 'closed', 'held', 'data_removed')
  order by d.requested_at;
end $$;

-- ------------------------------------------------------------------ the one recorded way to read a full account phone
create or replace function admin_player_contact(p_profile uuid, p_purpose text, p_reason text)
returns table (name text, phone text)
language plpgsql volatile security definer set search_path = public as $$
declare why text := btrim(coalesce(p_reason, '')); has_case boolean;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not is_admin() or p_profile is null or p_profile = auth.uid() then raise exception 'forbidden'; end if;
  if p_purpose is null or p_purpose not in ('account_deletion', 'report', 'booking_dispute', 'safety', 'account_support') then
    raise exception 'contact_purpose_invalid';
  end if;
  if char_length(why) < 10 or char_length(why) > 300 then raise exception 'contact_reason_required'; end if;
  if not exists (select 1 from profiles where id = p_profile) then raise exception 'contact_no_account'; end if;
  has_case := case p_purpose
    when 'account_deletion' then exists (select 1 from account_deletions d where d.subject_id = p_profile
                                          and d.status in ('requested', 'closing', 'closed', 'held'))
    when 'report' then exists (select 1 from reports r where r.status = 'open'
                                and (r.reporter_id = p_profile or r.profile_id = p_profile
                                     or (r.target_kind = 'player' and r.target_key = p_profile)))
    when 'booking_dispute' then exists (select 1 from bookings b where b.player_id = p_profile
                                         and b.start_at > now() - interval '90 days')
    else true end;
  if not has_case then raise exception 'contact_no_case'; end if;
  insert into admin_support_access (admin_id, action, subject_id, purpose, reason)
  values (auth.uid(), 'admin_player_contact', p_profile, p_purpose, why);
  return query select p.name, p.phone from profiles p where p.id = p_profile;
end $$;
revoke all on function admin_player_contact(uuid, text, text) from public, anon;
grant execute on function admin_player_contact(uuid, text, text) to authenticated;

-- ------------------------------------------------------------------------ no self-made club membership for an admin
create or replace function add_club_staff(p_club uuid, p_email text) returns text
language plpgsql security definer set search_path = public as $$
declare v_id uuid;
begin
  if not admin_may_change_club() then raise exception 'forbidden'; end if;
  select id into v_id from auth.users where lower(email) = lower(trim(p_email));
  if v_id is null then raise exception 'user_not_found'; end if;
  if v_id = auth.uid() then raise exception 'self_assignment'; end if;
  insert into club_staff (club_id, profile_id) values (p_club, v_id) on conflict do nothing;
  update profiles set roles = array_append(roles, 'staff') where id = v_id and not ('staff' = any(roles));
  return v_id::text;
end $$;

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
  if p_confirm and i.accepted_by = auth.uid() then raise exception 'self_assignment'; end if;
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
