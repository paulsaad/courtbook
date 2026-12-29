-- STAGING ONLY, one throwaway account (Main, 29 Dec; Paul's request): see the pending-deletion screen on a phone without
-- closing a real account. Run by .github/scripts/deletion-test.sh in ONE transaction; dt.mode and dt.id come from it.
--
-- The account is the ONE whose address ends in "+deletion-test" before the @ (Paul makes it himself, by signing in to the
-- staging app with such an address). No address is typed in or printed: the workflow's log is public.
-- It is refused unless it is a plain player, has signed in, was made in the last 7 days, and its id occurs NOWHERE in the
-- database but in its own profile, settings, devices and notices: one booking, game, message, review or staff role and
-- it is not a throwaway account. A file it owns in Storage counts too. An Apple sign-in is refused too: removing it here would skip Apple's revocation.
--   check    read only: which account, may it be used, is it in the 24 hours
--   request  the app's own request_account_deletion, as that account
--   keep     the app's own cancel_account_deletion, as that account
--   remove   keep if needed, then the account and everything of its own; refused if anything of it would stay
-- Nothing here touches another account; a request left alone is processed after 24 hours like any other.
do $$
declare
  mode text := current_setting('dt.mode'); want text := current_setting('dt.id');
  own constant text[] := array['profiles', 'account_deletions', 'notifications', 'player_prefs', 'player_levels', 'player_areas',
    'push_devices', 'push_accounts', 'push_settings', 'push_events', 'push_outbox', 'push_token_challenges', 'push_challenge_ledger',
    'notice_outbox', 'notice_read_audit', 'conversation_reads', 'lesson_chat_reads', 'player_photo_epochs'];
  me uuid; n integer; others integer; used text := ''; st text; since timestamptz; made timestamptz; r record; before bigint; rest text := '';
begin
  if to_regclass('staging_meta.applied') is null then raise exception 'this is not the staging database: nothing done'; end if;
  if mode not in ('check', 'request', 'keep', 'remove') then raise exception 'unknown mode'; end if;
  select count(*) into n from auth.users where lower(email) ~ '^[^@]+\+deletion-test@[^@]+$';
  if n <> 1 then raise exception 'accounts with a +deletion-test address: % (must be exactly 1): nothing done', n; end if;
  select id, created_at into me, made from auth.users where lower(email) ~ '^[^@]+\+deletion-test@[^@]+$';
  if mode <> 'check' and (want !~ '^[0-9a-f]{8}$' or left(me::text, 8) <> want) then raise exception 'the account is not the one named: nothing done'; end if;
  if mode <> 'check' then perform 1 from profiles where id = me for update; perform 1 from account_deletions where subject_id = me for update; end if;

  -- a throwaway account, and nothing else
  if not exists (select 1 from auth.users where id = me and last_sign_in_at is not null) then used := used || ' never-signed-in'; end if;
  if made < now() - interval '7 days' and mode in ('check', 'request') then used := used || ' older-than-7-days'; end if;
  if not exists (select 1 from profiles where id = me and roles::text[] <@ array['player']) then used := used || ' not-a-plain-player'; end if;
  for r in select c.relname t, a.attname c from pg_attribute a join pg_class c on c.oid = a.attrelid
            where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype loop
    if not (r.t = any (own) and r.c in ('id', 'profile_id', 'subject_id')) then
      execute format('select count(*) from public.%I where %I = $1', r.t, r.c) into n using me;
      if n > 0 then used := used || format(' %s.%s:%s', r.t, r.c, n); end if;
    end if;
  end loop;
  -- a file it owns in Storage (Aux, 29 Dec): removing the account would leave the file behind. Any owner column counts.
  if to_regclass('storage.objects') is not null then
    for r in select a.attname c from pg_attribute a where a.attrelid = 'storage.objects'::regclass and a.attname in ('owner', 'owner_id') and not a.attisdropped loop
      execute format('select count(*) from storage.objects where %I::text = $1', r.c) into n using me::text;
      if n > 0 then used := used || format(' storage.objects.%s:%s', r.c, n); end if;
    end loop;
  end if;
  select status, requested_at into st, since from account_deletions where subject_id = me and status <> 'cancelled' order by requested_at desc limit 1;
  raise notice 'account % made % ago; %; used elsewhere:%', left(me::text, 8), date_trunc('minute', now() - made),
    case when st is null then 'no deletion request' when st = 'requested' then 'in the 24 hours, ' || greatest(0, round(24 - extract(epoch from now() - since) / 3600)) || ' h left' else 'deletion ' || st end,
    case when used = '' then ' nowhere' else used end;
  if used <> '' then raise exception 'not a throwaway account: nothing done'; end if;
  if mode = 'check' then return; end if;
  if st is not null and st <> 'requested' then raise exception 'its deletion is already under way (%): the automatic processing finishes it; nothing done', st; end if;

  select count(*) into before from account_deletions where status = 'requested' and subject_id <> me;
  perform set_config('request.jwt.claim.sub', me::text, true), set_config('request.jwt.claims', json_build_object('sub', me, 'role', 'authenticated')::text, true);
  if mode = 'request' then
    if st is not null then raise exception 'already in the 24 hours: nothing done'; end if;
    perform request_account_deletion('app');
  elsif mode = 'keep' then
    if st is null then raise exception 'no request to take back: nothing done'; end if;
    perform cancel_account_deletion();
  else
    if st is not null then perform cancel_account_deletion(); end if;
    for r in select c.relname t, a.attname c from pg_attribute a join pg_class c on c.oid = a.attrelid
              where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.atttypid = 'uuid'::regtype and c.relname = any (own) and a.attname in ('profile_id', 'subject_id') and not a.attisdropped loop
      execute format('delete from public.%I where %I = $1', r.t, r.c) using me;
    end loop;
    delete from auth.users where id = me;   -- the profile goes with it
    get diagnostics n = row_count;
    if n <> 1 then raise exception 'the sign-in could not be removed: everything undone'; end if;
    for r in select c.relname t, a.attname c from pg_attribute a join pg_class c on c.oid = a.attrelid
              where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and a.attnum > 0 and not a.attisdropped and a.atttypid = 'uuid'::regtype loop
      execute format('select count(*) from public.%I where %I = $1', r.t, r.c) into n using me;
      if n > 0 then rest := rest || format(' %s.%s:%s', r.t, r.c, n); end if;
    end loop;
    if rest <> '' then raise exception 'something of the account would stay (%): everything undone', rest; end if;
  end if;

  -- what came of it, and that nobody else's request changed
  select count(*) into n from account_deletions where subject_id = me and status = 'requested';
  if n <> (case mode when 'request' then 1 else 0 end) then raise exception 'not as expected afterwards: everything undone'; end if;
  select count(*) into others from account_deletions where status = 'requested' and subject_id <> me;
  if others <> before then raise exception 'another account''s request changed: everything undone'; end if;
  raise notice 'done: %', case mode when 'request' then 'account ' || want || ' is in the 24 hours until ' || to_char((now() + interval '24 hours') at time zone 'Asia/Beirut', 'DD Mon HH24:MI') || ' (Beirut)'
    when 'keep' then 'the request of ' || want || ' is taken back' else 'account ' || want || ' and everything of it is removed' end;
end $$;
