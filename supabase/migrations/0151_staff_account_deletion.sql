-- 0151 staff account deletion with a controlled ownership handover (Aux's draft 0152 revision 2, reviewed and numbered
-- by Main, 16 Dec; Paul: in 0.9.0). Runs after 0150 (uses club_applicant_problem). Aux's notes follow unchanged.
--
-- (Aux, 16 Dec, revision 2) account deletion for club staff, started in the app, with a controlled ownership
-- handover. A PROPOSAL for Main to review and own (Paul's decisions 5, and 16 Dec: kept in 0.9.0). Applied nowhere but
-- disposable local databases. Runs after 0150 (uses club_applicant_problem from the 0150 fixes).
--
-- Today (0086) a club member who taps Delete account is refused ('staff_role': "contact support"), because removing them
-- could leave a club without an owner. Both stores require that deletion can be STARTED in the app. Here:
--  * receptionists and managers, and owners of a club that has another owner: their club roles end (logged as 'left')
--    and the normal deletion runs at once. Bookings, payments and drawer records stay with the club, without the name
--    (0086's rules, unchanged);
--  * the SOLE owner of a club: the account is closed for activity now ('held', reason 'ownership_handover'), and one
--    handover per club is opened for MatchSlot. The club is hidden meanwhile (16 Dec late night: no new booking without an
--    owner who can run it); its staff, bookings and money are untouched.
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
-- Paul's moderation policy (16 Dec night). An "eligible operational owner" is an owner whose account is neither suspended
-- nor closing (club_powers_barred). Every check below that asks "is there another owner" asks for one of those; a
-- suspended or closing co-owner never counts (review: the hand-over took any owner membership as present).
create or replace function club_operational_owner_exists(p_club uuid, p_except uuid default null) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from club_staff s where s.club_id = p_club and s.role = 'owner'
                   and s.profile_id is distinct from p_except and not club_powers_barred(s.profile_id))
$$;
revoke all on function club_operational_owner_exists(uuid, uuid) from public, anon, authenticated;
grant execute on function club_operational_owner_exists(uuid, uuid) to service_role;

create or replace function staff_leave_for_deletion(p_club uuid, p_profile uuid, p_reason text, p_orphan_ok boolean default false) returns void
language plpgsql security definer set search_path = public as $$
declare r text;
begin
  perform lock_club_members(p_club);
  select role into r from club_staff where club_id = p_club and profile_id = p_profile for update;
  if not found then return; end if;
  if r = 'owner' and not p_orphan_ok
     and not club_operational_owner_exists(p_club, p_profile) then   -- 16 Dec night: a suspended or closing co-owner does not count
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
             and not club_operational_owner_exists(s.club_id, p_subject)   -- 16 Dec night: a barred co-owner does not count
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
  -- 16 Dec late night (Paul): while the hand-over waits, the club has no owner who can run it (this one is closing), so it
  -- is hidden now, as for a suspension: no new booking; bookings, staff and records stay; nothing republishes it later
  -- (the new owner, or this owner after cancelling, publishes it). Before the deletion row, like the role changes above
  -- (the lock-out refuses this person's writes once it exists); the members locks are already held, in club order.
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

-- Main's review (16 Dec): the deletion worker's held step (cancel-only) refused a sole owner waiting for the handover
-- ('staff_role': still an owner), so the worker would have retried it for ever and the person's own bookings stayed.
-- delete_account_data as the release stage has it (0105, read from the built database) is unchanged except that one
-- condition. Its grants stay as 0149 left them (create or replace keeps them).
CREATE OR REPLACE FUNCTION public.delete_account_data(p_subject uuid, p_cancel_only boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
  d account_deletions%rowtype;
  refusal text;
  r record;
  n_games int := 0; n_cancelled int := 0; n_refund int := 0; n_anon int; n_msgs int; n_left int; n_notes int;
  v_name text;
  susp jsonb;
begin
  if not (auth.uid() is null or is_admin()) then raise exception 'forbidden'; end if;
  if p_subject is null then raise exception 'not_found'; end if;
  select * into d from account_deletions where subject_id = p_subject and status in ('requested', 'closing', 'closed', 'held', 'data_removed') for update;
  if not found then raise exception 'no_open_request'; end if;
  if d.status = 'held' and not p_cancel_only then raise exception 'held: %', d.held_reason; end if;   -- 0086: held accounts keep their data
  if p_cancel_only and d.status <> 'held' then raise exception 'not_held'; end if;
  -- Re-running after the data step is allowed and repeats it: every step only touches what is still there, so a
  -- second run changes nothing — unless something arrived in between (a hold that was being written while the first
  -- run ran), which it then cancels and anonymises too. The first run's counts are kept; a re-run is recorded.
  refusal := deletion_refusal(p_subject);
  if refusal is not null and not (p_cancel_only and (refusal in ('legal_hold', 'coach_has_bookings')
                                                   -- 0151: a sole owner waiting for the handover is still staff; the
                                                   -- held step only cancels their own bookings and games
                                                   or (refusal = 'staff_role' and d.held_reason = 'ownership_handover'))) then
    raise exception '%', refusal;
  end if;

  -- Lock order, same as every other path: courts (sorted, as lock_courts does for move_booking and the desk), then
  -- games, then bookings, then payments. cancel_booking and the booking→game trigger take courts → booking → game,
  -- so taking every court first leaves no cycle with them.
  perform lock_courts(coalesce((select array_agg(distinct b.court_id) from bookings b
     where b.court_id is not null and b.status in ('confirmed', 'pending')
       and (b.player_id = p_subject or b.id in (select m.booking_id from matches m where m.organizer_id = p_subject))), '{}'));
  -- Wait for any booking, game or message for this person still being written by another transaction: each holds a
  -- key-share lock on the profile row (foreign-key check) until it commits, and FOR UPDATE waits for it. New ones are
  -- refused by the insert guards, since the request is open. Then lock any court that only now appears (a hold placed
  -- on a court none of their bookings used): the cancellation loop below sees and cancels it.
  perform 1 from profiles where id = p_subject for update;
  perform lock_courts(coalesce((select array_agg(distinct b.court_id) from bookings b
     where b.court_id is not null and b.status in ('confirmed', 'pending') and b.player_id = p_subject), '{}'));
  select name into v_name from profiles where id = p_subject;

  -- (a) upcoming games they organise: cancelled, players told (before the bookings, so no "court lost" notices)
  for r in select * from matches where organizer_id = p_subject and status <> 'cancelled'
             and coalesce(end_at, start_at + interval '3 hours') > now() for update loop
    update matches set status = 'cancelled', closed_at = now(), closed_reason = null where id = r.id;
    insert into notifications (profile_id, kind, match_id, body)
    select mp.profile_id, 'match_cancelled', r.id, 'Match cancelled: the organizer closed their account'
      from match_players mp where mp.match_id = r.id and mp.status in ('accepted', 'pending') and mp.profile_id <> p_subject;
    n_games := n_games + 1;
  end loop;

  -- (b) their future and pending bookings: cancelled as the player would cancel them (0105: through the one shared
  --     rule, settle_payment_on_cancel). Pending → payment expired. A CourtBook booking fee (fee_only) is kept, as when
  --     the player cancels (decision D1); refunds already owed for club or system failures and payment errors are left
  --     as they are. A court-and-fee payment (demo clubs) keeps its rule: refund due before the club's cutoff.
  --     Lock order as cancel_booking: court, then booking, then payment (and its attempts and charges). Legacy credits
  --     are not re-issued.
  for r in select b.id, b.court_id, b.club_id from bookings b
             where b.player_id = p_subject
               and (b.status = 'pending' or (b.status = 'confirmed' and b.start_at > now()))  -- every hold, even a stale one
             order by b.start_at loop
    perform 1 from bookings where id = r.id for update;
    if settle_payment_on_cancel(r.id, 'account_deleted') then n_refund := n_refund + 1; end if;
    update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'account_deleted' where id = r.id;
    n_cancelled := n_cancelled + 1;
  end loop;

  if not p_cancel_only then   -- 0086: (c)–(e) only when the data is really to be removed
  -- (c) every booking of theirs stays as the club's and accounting record, anonymised
  update bookings set player_id = null, guest_name = 'Former player', guest_phone = null where player_id = p_subject;
  get diagnostics n_anon = row_count;

  -- (d) chat messages deleted (a report keeps its snapshot); out of every game's player list
  delete from match_messages where profile_id = p_subject;
  get diagnostics n_msgs = row_count;
  end if;
  -- leaving upcoming games of others as leave_match does: organiser told, a game closed only because it was full reopens
  for r in select m.*, mp.status as was from match_players mp join matches m on m.id = mp.match_id
             where mp.profile_id = p_subject and m.status <> 'cancelled' and m.start_at > now() for update of m loop
    delete from match_players where match_id = r.id and profile_id = p_subject;
    if r.was = 'accepted' then
      insert into notifications (profile_id, kind, match_id, body)
      select r.organizer_id, 'player_left', r.id, 'A player left your match' where r.organizer_id is not null;
      if r.status = 'closed' and r.closed_reason = 'full'
         and (select count(*) from match_players where match_id = r.id and status = 'accepted') < r.players_needed then
        update matches set status = 'open', closed_at = null, closed_reason = null where id = r.id;
      end if;
    end if;
  end loop;
  if p_cancel_only then     -- 0086 held account: record what was cancelled; status stays held, data kept
    update account_deletions set cancellations_at = coalesce(cancellations_at, now()),
      summary = coalesce(summary, '{}'::jsonb) || jsonb_build_object('held_cancellations', jsonb_build_object('at', now(),
        'games_cancelled', n_games, 'bookings_cancelled', n_cancelled, 'refunds_due', n_refund))
     where id = d.id returning summary into susp;
    return susp;
  end if;
  delete from match_players where profile_id = p_subject;              -- past games: off the list too

  -- (d2) what others hold about them: chat excerpts in others' notifications go; their name in other notices becomes
  --      "A player"; notes on games they organised (free text: could hold a phone number) are cleared; their own
  --      Help & Feedback messages go (support, not moderation). Moderation reports and snapshots stay (evidence).
  delete from notifications where actor_id = p_subject and kind = 'match_message';
  if coalesce(btrim(v_name), '') <> '' then
    update notifications set body = regexp_replace(body, '\m' || regexp_replace(v_name, '([.^$*+?()\[\]{}|\\-])', '\\\1', 'g') || '\M', 'A player', 'g')
     where actor_id = p_subject or body like '%' || v_name || '%' and match_id in (select id from matches where organizer_id = p_subject);
  end if;
  update matches set note = null where organizer_id = p_subject and note is not null;
  get diagnostics n_notes = row_count;
  delete from reports where reporter_id = p_subject and target_kind = 'feedback';

  -- (e) coach listing (no coach bookings, checked above); profile anonymised now in case the sign-in deletion is late
  delete from coaches where profile_id = p_subject;
  -- only the date: the reason is free text written about the person; it is kept (with its retention rule) in the
  -- moderation records, not in this permanent deletion record
  select jsonb_build_object('suspended_at', suspended_at) into susp from account_suspensions where profile_id = p_subject;
  update profiles set name = null, phone = null, level = null, sports = '{}', email_notifications = false where id = p_subject;

  if d.status in ('requested', 'closing', 'closed') then
    update account_deletions set status = 'data_removed', data_removed_at = now(), processed_by = auth.uid(),
      summary = jsonb_build_object('games_cancelled', n_games, 'bookings_cancelled', n_cancelled, 'refunds_due', n_refund,
                                   'bookings_anonymised', n_anon, 'messages_deleted', n_msgs, 'game_notes_cleared', n_notes, 'suspension', susp)
     where id = d.id returning summary into susp;
  else
    update account_deletions set summary = summary || jsonb_build_object('last_rerun', jsonb_build_object('at', now(),
        'games_cancelled', n_games, 'bookings_cancelled', n_cancelled, 'bookings_anonymised', n_anon, 'messages_deleted', n_msgs))
     where id = d.id returning summary into susp;
  end if;
  return susp;
end $function$;

-- MatchSlot resolves one handover: a verified new owner, or the club hidden. With a reason, logged.
create or replace function admin_resolve_ownership_handover(p_handover uuid, p_outcome text, p_new_owner uuid, p_reason text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare h club_ownership_handovers; left_open int; hold text; problem text; outcome text := p_outcome;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;   -- review 16 Dec night (N-2): as 0150's admin functions
  if char_length(btrim(coalesce(p_reason, ''))) < 10 then raise exception 'reason_required'; end if;
  if p_outcome not in ('new_owner', 'club_hidden') then raise exception 'bad_outcome'; end if;
  select * into h from club_ownership_handovers where id = p_handover for update;
  if not found then raise exception 'not_found'; end if;
  -- independent review (16 Dec), Main: a repeat of the same decision (a double click, two tabs) answers it; a different
  -- decision on a hand-over already resolved is refused, so the second admin never believes their choice applied
  if h.status <> 'pending' then
    if h.status = p_outcome or h.status = 'owner_present' then return jsonb_build_object('status', h.status, 'replayed', true); end if;
    raise exception 'already_resolved';
  end if;
  -- independent review (16 Dec), Main: one person's hand-overs (several clubs) resolved at the same moment by two admins
  -- each counted the other's as still pending, so neither released the deletion and it stayed held for ever. The
  -- deletion row is locked first: resolutions of one person run one after the other, and the last one releases it.
  perform 1 from account_deletions where id = h.deletion_id for update;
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
  if club_operational_owner_exists(h.club_id, h.from_profile) then
    outcome := 'owner_present';     -- the club gained an owner meanwhile (one who can run it: not suspended or closing)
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
  if not club_app_admin() then raise exception 'forbidden'; end if;   -- N-2: a suspended or closing admin is refused
  return coalesce((select jsonb_agg(jsonb_build_object('id', h.id, 'club_id', h.club_id, 'club', c.name, 'from_profile', h.from_profile,
    'status', h.status, 'created_at', h.created_at) order by h.created_at) from club_ownership_handovers h join clubs c on c.id = h.club_id
    where h.status = 'pending'), '[]'::jsonb);
end $$;

revoke all on function admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() from public, anon;
grant execute on function admin_resolve_ownership_handover(uuid, text, uuid, text), admin_ownership_handovers() to authenticated;



-- Paul's moderation policy (16 Dec night), enforced here rather than by an admin procedure:
--  1. when a suspension leaves a club without an eligible operational owner, the club is hidden at once (hidden clubs take
--     no new bookings, from players or the desk: the existing rule for unpublished clubs);
--  2. with another eligible owner, the club stays published;
--  3. existing bookings, records and the staff's roles are kept (staff still see and manage the existing reservations);
--  4. nobody is promoted: a manager or receptionist never becomes owner automatically;
--  5. the hiding is recorded in the club's access log (club_unpublished, system, with its reason);
--  6. lifting the suspension republishes nothing: an eligible owner publishes again (club_onboarding_rows below).
-- Concurrency: the members lock (lock_club_members, the one role changes, transfers, hand-overs and deletions take),
-- then the club row (FOR NO KEY UPDATE, as publishing does), and only then the owners are read, so two suspensions of
-- co-owners at once, or a suspension racing a transfer, a publication or a deletion, always see each other's result.
alter table moderation_log drop constraint moderation_log_action_check;
alter table moderation_log add constraint moderation_log_action_check check (action in ('resolve', 'reopen', 'suspend', 'unsuspend',
  'hide_message', 'legal_hold_on', 'legal_hold_off', 'clear_text', 'hide_photo', 'view_photo_evidence', 'photo_moderator_on',
  'photo_moderator_off', 'coach_block', 'coach_unblock', 'club_hidden'));   -- 16 Dec night: a club hidden by the suspension rule

create or replace function club_hide_without_owner(p_club uuid, p_reason text, p_subject uuid default null) returns boolean
language plpgsql security definer set search_path = public as $$
declare c clubs%rowtype;
begin
  perform lock_club_members(p_club);
  select * into c from clubs where id = p_club for no key update;
  if not found or not c.active then return false; end if;
  if not exists (select 1 from club_staff where club_id = p_club and role = 'owner') then return false; end if;   -- clubs without owners (in service before 0.9.0, demo) are not this rule's
  if club_operational_owner_exists(p_club, p_subject) then return false; end if;   -- p_subject: the owner being suspended (already barred) or closing (barred once the deletion row exists)
  perform set_config('club090.onboarding_write', 'on', true);
  update clubs set active = false, unpublished_at = now(), unpublished_reason = left(p_reason, 300) where id = p_club;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'system', p_club, p_subject, 'club_unpublished', null, null, left(p_reason, 300));
  -- and in the administrators' moderation log, next to the suspension that caused it
  insert into moderation_log (admin_id, action, profile_id, note)
  values (case when is_admin() then auth.uid() end, 'club_hidden', p_subject, left(c.name || ' (' || p_club || '): ' || p_reason, 1000));   -- the admin who acted, else none (an owner closing the account)
  return true;
end $$;
revoke all on function club_hide_without_owner(uuid, text, uuid) from public, anon, authenticated;
grant execute on function club_hide_without_owner(uuid, text, uuid) to service_role;

create or replace function account_suspensions_hide_clubs() returns trigger
language plpgsql security definer set search_path = public as $$
declare m record;
begin
  -- every club the suspended person owns, in a fixed order (no deadlock between two suspensions)
  for m in select club_id from club_staff where profile_id = new.profile_id and role = 'owner' order by club_id loop
    perform club_hide_without_owner(m.club_id, 'automatic: no eligible owner (an owner was suspended)', new.profile_id);
  end loop;
  return null;
end $$;
revoke all on function account_suspensions_hide_clubs() from public, anon, authenticated;
grant execute on function account_suspensions_hide_clubs() to service_role;
create trigger account_suspensions_hide_clubs after insert on account_suspensions for each row execute function account_suspensions_hide_clubs();

-- the publish requirement (rule 6): club_onboarding_rows (0148's body, as built at 0149; the preflight checks its md5)
-- counts only an owner who can run the club
CREATE OR REPLACE FUNCTION public.club_onboarding_rows(p_club uuid)
 RETURNS TABLE(section text, item text, required boolean, ok boolean, detail text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c clubs%rowtype; n int; s text;
begin
  select * into c from clubs where id = p_club;
  if not found then return; end if;
  return query
  select case r.item when 'name' then 'identity' when 'location' then 'identity' when 'contact' then 'identity'
                     when 'hours' then 'hours' when 'courts' then 'courts' when 'prices' then 'prices'
                     when 'prices_unambiguous' then 'prices' when 'staff' then 'staff' when 'payment' then 'payment'
                     else 'other' end,
         r.item, true, r.ok, r.detail
    from club_readiness_rows(p_club) r;
  -- 0.9.0: a real club needs its first owner before MatchSlot approves it (OD-1, OD-2); 0150 assigns it
  section := 'staff'; item := 'owner';
  -- OD-2 transition exception; 16 Dec night: a club that has owners always needs one who can run it, exception or not
  required := (not c.is_demo and not c.in_service_before_090) or exists (select 1 from club_staff where club_id = p_club and role = 'owner');
  -- 16 Dec night (Paul's moderation policy): publishing needs an owner who can run the club (not suspended or closing);
  -- a club hidden because its owners were suspended is published again only by such an owner, never automatically
  ok := club_operational_owner_exists(p_club);
  detail := case when ok then null
                 when exists (select 1 from club_staff where club_id = p_club and role = 'owner') then 'an owner who can run the club (every owner is suspended or closing their account)'
                 else 'assign the first owner (MatchSlot, with a written reason)' end; return next;
  section := 'rules'; item := 'cancellation'; required := true; ok := c.cancel_cutoff_hours between 0 and 168;
  detail := case when ok then c.cancel_cutoff_hours || ' h before the start' else 'set a cancellation cut-off between 0 and 168 hours' end; return next;
  section := 'rules'; item := 'grid'; required := true; ok := true;   -- slot and lengths are database constraints already
  detail := c.slot_minutes || '-minute grid, bookings ' || c.min_booking_minutes || '–' || c.max_booking_minutes || ' min'; return next;
  -- recommended: the club can open without them, the page is poorer
  section := 'identity'; item := 'description'; required := false; ok := nullif(btrim(coalesce(c.description, '')), '') is not null;
  detail := case when ok then null else 'a few lines players read before booking' end; return next;
  select count(*) into n from club_media where club_id = p_club;
  section := 'photos'; item := 'photos'; required := false; ok := c.cover_url is not null or n > 0;
  detail := case when ok then null else 'a cover photo or a gallery photo' end; return next;
  section := 'identity'; item := 'facilities'; required := false; ok := c.facilities_confirmed_at is not null;
  detail := case when ok then null else 'confirm the facilities (parking, showers, …), even if none' end; return next;
  select string_agg(distinct k.sport, ', ' order by k.sport) into s from courts k where k.club_id = p_club and k.active;
  section := 'courts'; item := 'sports'; required := false; ok := s is not null; detail := coalesce(s, 'no active court yet'); return next;
  select count(*) into n from club_weekly_hours where club_id = p_club;
  section := 'hours'; item := 'weekly_schedule'; required := false; ok := n > 0;
  detail := case when ok then n || ' weekly intervals' else 'one daily opening (' || to_char(c.open_time, 'HH24:MI') || '–' || to_char(c.close_time, 'HH24:MI') || ') for every day' end; return next;
  select count(distinct on_date) into n from club_date_hours where club_id = p_club and on_date >= (now() at time zone c.timezone)::date;
  section := 'hours'; item := 'special_dates'; required := false; ok := true;
  detail := case when n > 0 then n || ' upcoming special dates' else 'none planned' end; return next;
end $function$;


-- rule (no published club without an eligible owner) also on removal and role change: the last owner who can run a
-- published club cannot leave or be removed while the others are suspended or closing (0140's body, preflight md5)
CREATE OR REPLACE FUNCTION public.club_keeps_an_owner()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c uuid := coalesce(old.club_id, new.club_id);
begin
  -- only a change that takes an owner away (removal, or a role change away from owner) can leave the club without one.
  -- (11 Dec: the first version refused ANY member change in an active club with no owner, and every club is ownerless
  -- right after this migration until its first owner is assigned: removing a former employee was impossible there.)
  if old.role = 'owner' and (tg_op = 'DELETE' or new.role is distinct from 'owner' or new.club_id is distinct from old.club_id)
     and exists (select 1 from clubs where id = c and active) and not club_operational_owner_exists(c) then   -- 16 Dec night: the last owner who can run it (not suspended or closing)
    raise exception 'last_owner';
  end if;
  return null;
end $function$;

-- rule 6 for MatchSlot's own switch, and N-2 (0148's body, preflight md5): see the two marked lines
CREATE OR REPLACE FUNCTION public.admin_set_club_published(p_club uuid, p_published boolean, p_reason text DEFAULT NULL::text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare c clubs%rowtype; missing text;
begin
  if auth.uid() is null then raise exception 'not_authenticated'; end if;
  if not club_app_admin() then raise exception 'forbidden'; end if;   -- 16 Dec night: not a suspended or closing admin (N-2)
  -- WS1 (review round 2, setup_stress): FOR NO KEY UPDATE, not FOR UPDATE. FOR UPDATE also blocks the key-share lock
  -- every foreign-key insert takes on the club row (an access-log row, a staff row): a member's role change that holds
  -- its staff row and then logs would wait for this transaction while this one waits for that staff row (a deadlock,
  -- found by the stress test). NO KEY UPDATE still excludes the set-up check (FOR SHARE) and every other club update.
  select * into c from clubs where id = p_club for no key update;
  if not found then raise exception 'not_found'; end if;
  if p_published is null then raise exception 'bad_value'; end if;
  if p_published = c.active then return club_onboarding_state(p_club); end if;              -- already so: nothing changes
  perform set_config('club090.onboarding_write', 'on', true);
  if p_published then
    if c.approved_at is null and not c.is_demo then raise exception 'club_not_approved'; end if;
    -- Paul's moderation policy, rule 6: a club hidden because no owner could run it is published again by an eligible
    -- owner (club_set_published), never by MatchSlot on the owner's behalf
    if c.unpublished_reason like 'automatic: no eligible owner%' then raise exception 'owner_must_publish'; end if;
    missing := club_publish_blockers(p_club);   -- the same answer the guard below gives (it runs again on the update)
    if missing is not null then raise exception 'club_not_ready' using detail = missing; end if;
    update clubs set active = true, first_published_at = coalesce(first_published_at, now()), unpublished_at = null, unpublished_reason = null where id = p_club;
  else
    if coalesce(btrim(p_reason), '') = '' then raise exception 'reason_required'; end if;
    update clubs set active = false, unpublished_at = now(), unpublished_reason = btrim(p_reason) where id = p_club;
  end if;
  perform set_config('club090.onboarding_write', 'off', true);
  insert into club_access_log (actor, actor_rank, club_id, subject, action, role_before, role_after, reason)
  values (auth.uid(), 'admin', p_club, null, case when p_published then 'club_published' else 'club_unpublished' end, null, null,
          coalesce(nullif(btrim(p_reason), ''), 'published'));
  return club_onboarding_state(p_club);
end $function$;

-- Review 16 Dec night (Paul, N-4): ownership is never transferred to an ineligible account. 0136's transfer functions
-- (bodies as built at 0149; the preflight checks their md5) gain the registration owner rule, club_applicant_problem:
-- not suspended or closing, 18+ confirmed, e-mail confirmed. Request, acceptance and the admin's approval each check it,
-- because eligibility can change between them. Signatures and grants are unchanged (create or replace keeps them).
CREATE OR REPLACE FUNCTION public.request_ownership_transfer(p_club uuid, p_to uuid, p_keep text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare t uuid; problem text;
begin
  if club_rank(p_club) < 3 then raise exception 'forbidden'; end if;
  perform expire_ownership_transfers(p_club);
  if not exists (select 1 from club_staff where club_id = p_club and profile_id = p_to and role <> 'owner') then raise exception 'not_a_member'; end if;
  -- review 16 Dec night (N-4): only an eligible account can be offered the club (as a registration's named owner)
  problem := club_applicant_problem(p_to);
  if problem is not null then raise exception '%', 'owner_' || problem; end if;
  insert into club_ownership_transfers (club_id, from_owner, to_profile, keep_previous_as) values (p_club, auth.uid(), p_to, p_keep) returning id into t;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref) values (auth.uid(), 'owner', p_club, p_to, 'transfer_requested', t);
  return t;
end $function$;

CREATE OR REPLACE FUNCTION public.accept_ownership_transfer(p_transfer uuid)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x club_ownership_transfers%rowtype; problem text;
begin
  select * into x from club_ownership_transfers where id = p_transfer for update;
  if not found or x.to_profile <> auth.uid() then raise exception 'not_found'; end if;
  if x.status <> 'requested' or x.expires_at <= now() then raise exception 'transfer_closed'; end if;
  -- review 16 Dec night (N-4): a suspended or closing account (or one not 18+ / e-mail confirmed) cannot accept
  problem := club_applicant_problem(auth.uid());
  if problem is not null then raise exception '%', 'owner_' || problem; end if;
  update club_ownership_transfers set status = 'accepted', accepted_at = now() where id = x.id;
  insert into club_access_log (actor, actor_rank, club_id, subject, action, ref) values (auth.uid(), 'system', x.club_id, auth.uid(), 'transfer_accepted', x.id);
  return 'accepted';
end $function$;

CREATE OR REPLACE FUNCTION public.approve_ownership_transfer(p_transfer uuid, p_approve boolean, p_reason text)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare x club_ownership_transfers%rowtype; problem text;
begin
  if not club_app_admin() then raise exception 'forbidden'; end if;   -- N-2: a suspended or closing admin is refused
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
  -- review 16 Dec night (N-4): the new owner must still be eligible now (not suspended or closing, 18+ confirmed, e-mail
  -- confirmed), as an owner named at registration must be; otherwise nothing changes and the admin refuses the transfer
  problem := club_applicant_problem(x.to_profile);
  if problem is not null then raise exception '%', 'owner_' || problem; end if;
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
end $function$;

-- closing check (Main): the two new client functions are callable when signed in only; the helpers by no client role;
-- close_my_account keeps its grants (signed in only)
do $$
declare added text[] := array['admin_resolve_ownership_handover(uuid,text,uuid,text)', 'admin_ownership_handovers()', 'close_my_account(text)'];
        internal text[] := array['staff_leave_for_deletion(uuid,uuid,text,boolean)', 'staff_close_internal(uuid,text)'];
        bad text;
begin
  select string_agg(x, ', ') into bad from unnest(added) x
   where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute')
      or not has_function_privilege('authenticated', to_regprocedure(x), 'execute');
  if bad is not null then raise exception '0151: client functions with the wrong grants: %', bad; end if;
  select string_agg(x, ', ') into bad from unnest(internal) x
   where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute')
      or has_function_privilege('authenticated', to_regprocedure(x), 'execute');
  if bad is not null then raise exception '0151: internal helpers missing or executable by a client role: %', bad; end if;
  select string_agg(x, ', ') into bad from unnest(array['request_ownership_transfer(uuid,uuid,text)', 'accept_ownership_transfer(uuid)',
      'approve_ownership_transfer(uuid,boolean,text)']) x
   where has_function_privilege('anon', to_regprocedure(x), 'execute') or not has_function_privilege('authenticated', to_regprocedure(x), 'execute')
      or (select prosrc from pg_proc where oid = to_regprocedure(x)) not like '%club_applicant_problem%';
  if bad is not null then raise exception '0151: transfer functions without the eligibility rule or with changed grants: %', bad; end if;
  select string_agg(x, ', ') into bad from unnest(array['club_operational_owner_exists(uuid,uuid)', 'club_hide_without_owner(uuid,text,uuid)', 'account_suspensions_hide_clubs()']) x
   where to_regprocedure(x) is null or has_function_privilege('anon', to_regprocedure(x), 'execute') or has_function_privilege('authenticated', to_regprocedure(x), 'execute');
  if bad is not null then raise exception '0151: moderation helpers missing or executable by a client role: %', bad; end if;
  if not exists (select 1 from pg_trigger where tgname = 'account_suspensions_hide_clubs' and tgrelid = 'account_suspensions'::regclass) then
    raise exception '0151: the suspension trigger is missing';
  end if;
end $$;
