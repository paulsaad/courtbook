-- dfx-090-club.1: PERMANENT retirement of one generation (Paul's direction, 11 Dec night: isolated, permanently retired
-- synthetic records; the ledger and audit protections are never weakened). DRAFT. One transaction: an interrupted
-- retirement changes nothing, and running it again finishes it; running it on a retired generation changes nothing.
--   psql -v gen=<N> -f retire.sql
-- What it does, in this order:
--   1. every membership of the fixture clubs (and any of the fixture accounts anywhere: none) is removed: no staff role
--      remains, so no desk, report or money read answers for these clubs to anyone (OD-3: not even an admin by status);
--   2. every fixture account is closed through the real account-closure path (account_deletions → delete_account_data:
--      its upcoming bookings cancelled, the rest anonymised, notes and ledger reasons erased as for any closed account),
--      then its sign-in is deleted (auth.users: on Supabase, its sessions and refresh tokens go with it);
--   3. the remaining walk-ins still ahead are cancelled by the club (cancelled_cause 'club');
--   4. the clubs are hidden and marked retired (fixture_retired_at): from then on no read policy, admin list, discovery,
--      platform money list or commercial report includes them (0153, WS6).
-- Kept, unchanged: every club_ledger row and every club_access_log row (append-only), the drawers, the bookings' times,
-- courts and amounts. Nothing is deleted from them; nothing is ever un-retired (0153: fixture_retired_permanently).
-- The ONE authorized change (Campaign IV, WS6): the account closures in step 2 replace a free-text ledger reason on a
-- closed account's booking with '[removed on request]' (booking_privacy_erase). The comparison below allows exactly
-- that: every other column of every ledger row (id, club, booking, kind, method, amount, currency, recorder, time,
-- drawer, reversal link, request id) and every drawer row must be byte-identical, and a changed reason must be the
-- redaction text on a booking whose customer is now removed. Anything else raises and the whole retirement rolls back.
\set ON_ERROR_STOP 1
begin;
select set_config('dfx.gen', :'gen', true);
do $$
declare gen int := current_setting('dfx.gen')::int; tag text := 'dfx-090-club.1-g' || current_setting('dfx.gen');
        clubs_ uuid[]; accounts uuid[]; a uuid; n_cancel int; ledger_before text; log_before text; log_max bigint;
        drawers_before text; reasons_before jsonb; bad int; n_redacted int;
begin
  -- 12 Dec: staging only through the reviewed workflow (marker, target mark and Paul's exact phrase)
  if not ((coalesce(current_setting('courtbook.fixture_target', true), '') = 'staging-reviewed'
           and coalesce(current_setting('courtbook.fixture_authorized', true), '') = 'retire club fixture dfx-090-club.1 on staging'
           and to_regclass('staging_meta.applied') is not null)
          or (coalesce(current_setting('courtbook.fixture_target', true), '') = 'local-disposable' and current_database() like 'club090%')) then   -- coalesce: an unset mark is NULL
    raise exception 'refusing: dfx-090-club.1 retires only in a marked local scratch copy of club090, or on staging through the reviewed workflow with Paul''s phrase';
  end if;
  perform 1 from clubs where fixture_generation = tag order by id for update;   -- one retirement at a time
  select array_agg(id order by id) into clubs_ from clubs where fixture_generation = tag;
  if clubs_ is null then raise exception 'refusing: no generation % to retire', gen; end if;
  if (select bool_and(fixture_retired_at is not null) from clubs where id = any(clubs_)) then
    raise notice 'dfx-090-club.1 g% is already retired: nothing to do', gen; return;
  end if;
  select array_agg(id order by id) into accounts from auth.users where email ~ ('^club\.[a-z0-9.]+\.g' || gen || '@courtbook\.test$');
  -- staging: only the workflow's fixed fixture ids (df09GG00-…), never another account whose e-mail happens to match
  if coalesce(current_setting('courtbook.fixture_target', true), '') = 'staging-reviewed'
     and exists (select 1 from unnest(coalesce(accounts, '{}')) x where x::text !~ ('^df09' || lpad(gen::text, 2, '0') || '00-0000-4000-8000-0000000000[0-9]{2}$')) then
    raise exception 'refusing: an account matching the fixture e-mails of g% is not a fixture sign-in', gen;
  end if;
  -- the protected records, fingerprinted before (compared after: unchanged)
  select md5(coalesce(string_agg((to_jsonb(l) - 'reason')::text, '|' order by l.id), '')) into ledger_before from club_ledger l where l.club_id = any(clubs_);
  select coalesce(jsonb_object_agg(l.id::text, l.reason), '{}') into reasons_before from club_ledger l where l.club_id = any(clubs_);
  select md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) into drawers_before from cash_sessions d where d.club_id = any(clubs_);
  select coalesce(max(id), 0) into log_max from club_access_log;
  select md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) into log_before from club_access_log l where l.club_id = any(clubs_);
  -- 1. memberships
  delete from club_staff where club_id = any(clubs_) or profile_id = any(coalesce(accounts, '{}'));
  -- 2. accounts: the real closure path, then the sign-in
  foreach a in array coalesce(accounts, '{}') loop
    insert into account_deletions (subject_id, requested_via, status) values (a, 'web', 'closing')
    on conflict do nothing;
    perform delete_account_data(a);
  end loop;
  delete from auth.users where id = any(coalesce(accounts, '{}'));
  -- 3. walk-ins still ahead: cancelled by the club
  -- (12 Dec, E3: a checked-in booking is cancelled only by an exceptional path; this retirement of SYNTHETIC records is
  -- MatchSlot's own server work, so it passes the guard explicitly, for this one statement)
  perform set_config('club090.cancel_after_arrival', 'on', true);
  update bookings set status = 'cancelled', cancelled_at = now(), cancelled_cause = 'club'
   where club_id = any(clubs_) and status in ('confirmed', 'pending') and start_at > now();
  get diagnostics n_cancel = row_count;
  perform set_config('club090.cancel_after_arrival', 'off', true);
  -- 4. hidden and retired, for good
  update clubs set active = false, unpublished_at = coalesce(unpublished_at, now()), unpublished_reason = 'dfx-090-club.1 retired',
                   fixture_retired_at = now() where id = any(clubs_);
  -- the protections held: the ledger and the access log rows that existed are exactly as they were
  if (select md5(coalesce(string_agg((to_jsonb(l) - 'reason')::text, '|' order by l.id), '')) from club_ledger l where l.club_id = any(clubs_)) is distinct from ledger_before then
    raise exception 'retire: a ledger row changed, appeared or went (never allowed)';
  end if;
  select count(*) filter (where not (l.reason = '[removed on request]' and b.customer_removed_at is not null)), count(*)
    into bad, n_redacted
    from club_ledger l left join bookings b on b.id = l.booking_id
   where l.club_id = any(clubs_) and l.reason is distinct from (reasons_before ->> l.id::text);
  if bad > 0 then raise exception 'retire: % ledger reason(s) changed other than the authorized redaction (never allowed)', bad; end if;
  if (select md5(coalesce(string_agg(to_jsonb(d)::text, '|' order by d.id), '')) from cash_sessions d where d.club_id = any(clubs_)) is distinct from drawers_before then
    raise exception 'retire: a drawer changed (never allowed)';
  end if;
  if (select md5(coalesce(string_agg(to_jsonb(l)::text, '|' order by l.id), '')) from club_access_log l where l.club_id = any(clubs_) and l.id <= log_max)
     is distinct from log_before then
    raise exception 'retire: an access-log row changed or went (never allowed)';
  end if;
  raise notice 'dfx-090-club.1 g% retired: % clubs hidden, % accounts closed and deleted, % walk-ins cancelled, % ledger reasons redacted', gen, cardinality(clubs_), coalesce(cardinality(accounts), 0), n_cancel, n_redacted;
end $$;
commit;
