-- DRAFT 0172 (Main, 23-24 Dec 2026): a dedicated, purpose-bound code to confirm closing one's own account.
-- Not numbered into supabase/migrations and not staged; numbered only on Paul's GO, after independent review.
-- Paul approved the design in principle (23 Dec) on five conditions; how each is met here:
--   1 server-side and purpose-specific: the code is checked only here, in the database, against a row bound to the
--     account (auth.uid()), the session of the token that asked for it (JWT claim session_id) and the one purpose
--     'account_deletion'. It is not a Supabase Auth sign-in code and cannot sign anyone in.
--   2 keyed hashing: only HMAC-SHA256(key, purpose|user|session|nonce|code) is stored. The key is a server secret of the
--     website (DELETION_CODE_KEY, never in this database, its backups, the repository or a log); the route computes
--     the MAC. Without the key a caller can neither derive a code from a row nor forge a MAC for a code.
--   3 single use, limits, replay: one row per account (a new request replaces the old code); confirming locks that row
--     FOR UPDATE, checks session, purpose, expiry (10 minutes), use and attempts, and marks it used in the same
--     transaction that closes the account; 5 wrong codes lock a code; 10 wrong codes a day lock the account's codes
--     until the next day; 3 requests an hour and 10 a day. A used code only ever answers 'already_closed' to the same
--     session (a retry after a lost answer) and 'code_used' otherwise.
--   4 failed or interrupted requests: the closing runs inside the confirming transaction, so a failure rolls back the
--     "used" mark too (the code stays valid until it expires); an e-mail that could not be sent voids its code
--     (deletion_code_void); a lost answer is answered 'already_closed' on retry.
--   5 tests: supabase/tests/deletion101/deletion_code.sh (database), src/lib/deletion/code.test.ts and the routes'
--     tests; an independent attack review follows before any GO.
-- Compatibility: close_my_account() (0086/0151, the recent-sign-in rule) is NOT changed: the installed closed-test
-- app (c6.1) and the current website keep working; Paul decides when it is removed (D-C1). This adds a second, stricter
-- path; nothing here weakens the first, and production gets neither until its own migration.
-- Wrong-code answers are returned, never raised, so the attempt count is committed.

create table if not exists account_deletion_codes (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  session_id uuid not null,
  purpose    text not null default 'account_deletion' check (purpose = 'account_deletion'),
  nonce      bytea not null check (octet_length(nonce) = 16),
  code_mac   bytea not null check (octet_length(code_mac) = 32),
  key_id     smallint not null check (key_id between 1 and 1000),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  attempts   smallint not null default 0 check (attempts between 0 and 5),
  used_at    timestamptz,
  voided_at  timestamptz
);
alter table account_deletion_codes enable row level security;
revoke all on account_deletion_codes from public, anon, authenticated;

-- What happened, for the limits and as a security record. Never a code, a MAC or a nonce. Retention: not set (Paul's
-- rule: retention periods stay unset until decided); listed in the data register as a new security record.
create table if not exists account_deletion_code_events (
  id      bigint generated always as identity primary key,
  user_id uuid not null,
  at      timestamptz not null default now(),
  kind    text not null check (kind in ('issued', 'send_failed', 'wrong', 'locked', 'expired', 'closed', 'replayed'))
);
create index if not exists account_deletion_code_events_user_at on account_deletion_code_events (user_id, kind, at);
alter table account_deletion_code_events enable row level security;
revoke all on account_deletion_code_events from public, anon, authenticated;

-- The session of the calling token (Supabase puts session_id in every access token). Null when absent or malformed.
create or replace function deletion_code_session() returns uuid
language plpgsql stable set search_path = public as $$
declare s text;
begin
  s := coalesce(nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'session_id',
                nullif(current_setting('request.jwt.claim.session_id', true), ''));
  if s is null or s !~ '^[0-9a-fA-F-]{36}$' then return null; end if;
  return s::uuid;
exception when others then return null;
end $$;
revoke all on function deletion_code_session() from public, anon, authenticated;

-- Step 1 (the route, as the signed-in person, after generating the code and its MAC): store it for this session.
-- 'ok' | 'too_many' | 'already_closing' | 'no_session'.
create or replace function deletion_code_begin(p_nonce bytea, p_mac bytea, p_key smallint) returns text
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sess uuid := deletion_code_session();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if sess is null then return 'no_session'; end if;
  if p_nonce is null or octet_length(p_nonce) <> 16 or p_mac is null or octet_length(p_mac) <> 32
     or p_key is null or p_key not between 1 and 1000 then raise exception 'bad_request'; end if;
  perform pg_advisory_xact_lock(hashtextextended('deletion_code:' || me::text, 0));
  if exists (select 1 from account_deletions d where d.subject_id = me and d.status <> 'cancelled') then return 'already_closing'; end if;
  if (select count(*) from account_deletion_code_events e where e.user_id = me and e.kind = 'issued' and e.at > now() - interval '1 hour') >= 3
     or (select count(*) from account_deletion_code_events e where e.user_id = me and e.kind = 'issued' and e.at > now() - interval '1 day') >= 10 then
    return 'too_many';
  end if;
  insert into account_deletion_codes as c (user_id, session_id, nonce, code_mac, key_id, created_at, expires_at)
  values (me, sess, p_nonce, p_mac, p_key, now(), now() + interval '10 minutes')
  on conflict (user_id) do update set session_id = excluded.session_id, purpose = 'account_deletion', nonce = excluded.nonce,
    code_mac = excluded.code_mac, key_id = excluded.key_id, created_at = now(), expires_at = excluded.expires_at,
    attempts = 0, used_at = null, voided_at = null;
  insert into account_deletion_code_events (user_id, kind) values (me, 'issued');
  return 'ok';
end $$;
revoke all on function deletion_code_begin(bytea, bytea, smallint) from public, anon;
grant execute on function deletion_code_begin(bytea, bytea, smallint) to authenticated;

-- Step 1b: the e-mail could not be sent. The code is voided so that no working code exists that nobody received.
create or replace function deletion_code_void(p_nonce bytea) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  update account_deletion_codes set voided_at = now()
   where user_id = me and nonce = p_nonce and used_at is null and voided_at is null;
  if found then insert into account_deletion_code_events (user_id, kind) values (me, 'send_failed'); end if;
end $$;
revoke all on function deletion_code_void(bytea) from public, anon;
grant execute on function deletion_code_void(bytea) to authenticated;

-- Step 2a (the route): which nonce and key to compute the MAC of the typed code with. Only this account's code for
-- this session, while it can still be used; otherwise nothing. The nonce is not secret.
create or replace function deletion_code_nonce(out nonce bytea, out key_id smallint)
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); sess uuid := deletion_code_session();
begin
  if me is null then raise exception 'not_authenticated'; end if;
  select c.nonce, c.key_id into nonce, key_id from account_deletion_codes c
   where c.user_id = me and c.session_id = sess and c.voided_at is null;
end $$;
revoke all on function deletion_code_nonce() from public, anon;
grant execute on function deletion_code_nonce() to authenticated;

-- Step 2b: confirm with the MAC of the typed code and close the account, in one transaction.
-- {"result": "closed", ...the closing's own answer} | {"result": "already_closed"} | {"result": "code_wrong",
-- "left": n} | "code_locked" | "code_expired" | "code_used" | "no_code". Refusals of the closing itself (admin_role,
-- processing_unavailable, invalid_via) are raised as before, and roll back the "used" mark.
create or replace function close_my_account_with_code(p_mac bytea, p_via text default 'app') returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); sess uuid := deletion_code_session(); c account_deletion_codes%rowtype; res jsonb;
begin
  if me is null then raise exception 'not_authenticated'; end if;
  if p_via is null or p_via not in ('app', 'web') then raise exception 'invalid_via'; end if;
  select * into c from account_deletion_codes where user_id = me for update;
  if not found or sess is null or c.session_id <> sess or c.voided_at is not null then
    return jsonb_build_object('result', 'no_code');
  end if;
  if c.used_at is not null then
    if exists (select 1 from account_deletions d where d.subject_id = me and d.status <> 'cancelled') then
      insert into account_deletion_code_events (user_id, kind) values (me, 'replayed');
      return jsonb_build_object('result', 'already_closed');
    end if;
    return jsonb_build_object('result', 'code_used');
  end if;
  if c.expires_at <= now() then
    insert into account_deletion_code_events (user_id, kind) values (me, 'expired');
    return jsonb_build_object('result', 'code_expired');
  end if;
  if c.attempts >= 5 or (select count(*) from account_deletion_code_events e where e.user_id = me and e.kind = 'wrong'
                          and e.at > now() - interval '1 day') >= 10 then
    return jsonb_build_object('result', 'code_locked');
  end if;
  if p_mac is null or octet_length(p_mac) <> 32 or p_mac <> c.code_mac then
    update account_deletion_codes set attempts = attempts + 1 where user_id = me;
    insert into account_deletion_code_events (user_id, kind) values (me, 'wrong');
    if c.attempts + 1 >= 5 then
      insert into account_deletion_code_events (user_id, kind) values (me, 'locked');
      return jsonb_build_object('result', 'code_locked');
    end if;
    return jsonb_build_object('result', 'code_wrong', 'left', 5 - (c.attempts + 1));
  end if;
  if p_via = 'app' and not deletion_processing_active() then raise exception 'processing_unavailable'; end if;
  update account_deletion_codes set used_at = now() where user_id = me;
  insert into account_deletion_code_events (user_id, kind) values (me, 'closed');
  if exists (select 1 from club_staff where profile_id = me) then res := staff_close_internal(me, p_via);
  else res := close_account_internal(me, p_via); end if;
  return coalesce(res, '{}'::jsonb) || jsonb_build_object('result', 'closed');
end $$;
revoke all on function close_my_account_with_code(bytea, text) from public, anon;
grant execute on function close_my_account_with_code(bytea, text) to authenticated;
