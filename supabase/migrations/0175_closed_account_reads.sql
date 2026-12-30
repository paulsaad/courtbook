-- 0175 — stage s18 (Main, 28 Dec): deleted accounts read nothing (Paul: public-launch blocker; D1, D2, allowlist).
-- PREPARED, NOT INTEGRATED, applied nowhere. Separate from C2. It is applied only after the app and website versions that
-- understand 'account_closed' are out (docs/club/090/RELEASE-ORDER-S18.md). No BEGIN or COMMIT of its own (psql -1).
--
-- A signed-in caller is BLOCKED while account_deletions holds a record for them in 'requested' (the reversible 24 hours,
-- Paul D1), 'closing', 'closed', 'held', 'data_removed' or 'done'. A cancelled request unblocks.
--
-- L1  the Data API (every table, view and RPC, graphql included): PostgREST's pre-request function private.request_gate
--     refuses a blocked caller with 'account_closed' (42501 → HTTP 403) before the request runs, except the allowlist
--     Paul authorized: rpc/my_account_deletion (status, recovery), rpc/close_my_account (an idempotent second close),
--     rpc/forget_push_device (the phone's push registration), and rpc/cancel_account_deletion ("Keep my account") ONLY
--     while the record is 'requested'. Anonymous callers and the server key pass unchanged.
-- L2  everything that does not go through the Data API (Realtime postgres_changes, Storage, any future path): a
--     RESTRICTIVE select policy on every public table and on storage.objects, for authenticated: a blocked caller sees
--     no row. Realtime checks each INSERT/UPDATE event against the subscriber's select policies, so an existing
--     subscription stops delivering from the moment the request commits. DELETE events are not RLS-checked by
--     Realtime: L2b stops the publication from sending deletes (no client listens to them).
-- D2  delete_account_data (0086) also deletes the person's own notifications and player levels in its full step;
--     cancel-only (held) keeps them. Body otherwise byte for byte 0086's.
-- Functions live in schema private, which the API does not expose: no new client-callable function.

-- every public table is locked briefly for its policy: if one is busy, stop and roll back whole instead of queueing traffic
set local lock_timeout = '5s';

create schema if not exists private;
-- PostgREST runs the gate as the ROLE OF THE REQUEST, before every request. Any role the API can become must be able to run
-- it, or all of that role's calls fail: not only anon, authenticated and service_role but also push_sender (0124, the push
-- worker's own role; found 28 Dec by push_api.mjs) and any added later. So usage and the gate itself go to public: the gate
-- takes no input and returns nothing. The two helpers stay closed below.
grant usage on schema private to public;

create index if not exists account_deletions_subject_idx on account_deletions (subject_id);

-- the blocked states, one place
create or replace function private.blocked_status(p_profile uuid) returns text
language sql stable security definer set search_path = '' as $$
  select d.status from public.account_deletions d
   where p_profile is not null and d.subject_id = p_profile
     and d.status in ('requested', 'closing', 'closed', 'held', 'data_removed', 'done')
   order by d.requested_at desc limit 1;
$$;
revoke all on function private.blocked_status(uuid) from public, anon, authenticated;
grant execute on function private.blocked_status(uuid) to service_role;

create or replace function private.caller_blocked() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.blocked_status((select auth.uid())) is not null;
$$;
revoke all on function private.caller_blocked() from public;
grant execute on function private.caller_blocked() to anon, authenticated, service_role;

create or replace function private.request_gate() returns void
language plpgsql stable security definer set search_path = '' as $$
declare st text; path text;
begin
  st := private.blocked_status((select auth.uid()));
  if st is null then return; end if;                                -- anonymous, server key, open account
  path := coalesce(current_setting('request.path', true), '');
  if path in ('/rpc/my_account_deletion', '/rpc/close_my_account', '/rpc/forget_push_device') then return; end if;
  if path = '/rpc/cancel_account_deletion' and st = 'requested' then return; end if;   -- "Keep my account" (Paul)
  raise exception 'account_closed' using errcode = '42501';
end $$;
grant execute on function private.request_gate() to public;

-- L1 registration (staging/production: the authenticator role exists; a local database without it skips this).
-- IN DATABASE, not role-wide: a role's setting applies in every database of the cluster, and PostgREST fails every
-- request (400) when the named function is missing in the database it serves. Scoped here, the setting lives and dies
-- with this database. The undo (0175_down) resets it and
-- keeps private.request_gate as an empty function: dropping it while PostgREST still names it would fail every request.
do $$ begin
  if exists (select 1 from pg_roles where rolname = 'authenticator') then
    execute format('alter role authenticator in database %I set pgrst.db_pre_request = %L', current_database(), 'private.request_gate');
  end if;
end $$;
notify pgrst, 'reload config';

-- L2 on every public table (all have RLS on: checked by the preflight), and on storage.objects where it exists
do $$
declare t regclass;
begin
  for t in select c.oid::regclass from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') loop
    execute format('drop policy if exists "closed accounts read nothing" on %s', t);
    execute format('create policy "closed accounts read nothing" on %s as restrictive for select to authenticated using ((select not private.caller_blocked()))', t);
  end loop;
  if to_regclass('storage.objects') is not null then
    execute 'drop policy if exists "closed accounts read nothing" on storage.objects';
    execute 'create policy "closed accounts read nothing" on storage.objects as restrictive for select to authenticated using ((select not private.caller_blocked()))';
  end if;
end $$;

-- L2a the "own rows" rules, written so that they still use their index. Postgres applies a restrictive rule BEFORE the
-- permissive ones, and then no longer uses an index for a permissive condition it can't prove harmless; auth.uid() written
-- directly is one (its body has COALESCE). Without this, reading one's own notices scanned the whole table: 2 ms became
-- 88 ms at 40,000 notices, 880 ms with 20 people at once (perf_gate.sh, 29 Dec). "(select auth.uid())" is the same
-- value, computed once per query. Same meaning, same rows; the undo puts the direct form back.
alter policy "profiles: read own" on profiles using (id = (select auth.uid()));
alter policy "profiles: update own" on profiles using (id = (select auth.uid()));
alter policy "bookings: read own" on bookings using (player_id = (select auth.uid()));
alter policy "payments: read own" on payments using (profile_id = (select auth.uid()));
alter policy "notifications: own mark read" on notifications using (profile_id = (select auth.uid()));
alter policy "notifications: own read" on notifications using (profile_id = (select auth.uid()));
alter policy "player_levels: read own" on player_levels using (profile_id = (select auth.uid()));
alter policy "match_hidden: own" on match_hidden using (profile_id = (select auth.uid()));
alter policy "player_blocks: own" on player_blocks using (blocker_id = (select auth.uid()));
alter policy "club_favourites: own read" on club_favourites using (profile_id = (select auth.uid()));
alter policy "player_areas: own read" on player_areas using (profile_id = (select auth.uid()));
alter policy "player_prefs: own read" on player_prefs using (profile_id = (select auth.uid()));

-- L2b Realtime DELETE events are not checked against select policies (Supabase: RLS is not applied to deletes; the
-- old record carries only the primary key). The apps listen to INSERT and UPDATE on notifications only (app:
-- lib/activityRealtime.ts; website: lib/liveNotices.ts, whose profile_id filter never matches a delete), so the
-- publication stops sending deletes at all: no closed (or any other) subscriber learns which notices were removed.
do $$ begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    execute 'alter publication supabase_realtime set (publish = ''insert, update'')';
  end if;
end $$;

-- D2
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
  -- Paul D2 (28 Dec): the person's own notifications and levels go in this step, not only later through the profile
  -- cascade when the sign-in is deleted; a held account (cancel-only, returned above) keeps them for the hold
  delete from notifications where profile_id = p_subject;
  delete from player_levels where profile_id = p_subject;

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
