#!/usr/bin/env bash
# Staging-only 0.9.0 club-mode device fixture dfx-090-club.1 (Main, 12 Dec; Paul's priority 2). The workflow
# (staging-db.yml, actions club_fixture_090_*) calls it with DB = STAGING_DB_URL and the staging API secrets. Never run
# by hand. NOT RUN ON STAGING by Main: its use needs Paul's phrase for each write and the 0.9.0 drafts on staging (0136+).
#   check    read only: project identity, which generations exist (live or retired), their sign-ins and open sessions
#   load     1. identity  2. the reviewed files (sha256)  3. pre-checks, read only (drafts present, the generation is new,
#            no earlier one still live, T valid)  4. the nine sign-ins of the generation through Supabase Auth (fixed
#            ids, confirmed e-mail, password from the secret)  5. ONE transaction: load.sql (refuses anything else)
#            6. verify.sql (40 checks, read only)
#   verify   verify.sql for the generation, in a transaction that is rolled back (its only write: a temporary table)
#   retire   ONE transaction: retire.sql (memberships removed, every account closed through the real closure path, its
#            sign-in deleted, walk-ins cancelled, clubs hidden; ledger, drawers and access log proved unchanged apart from
#            the authorized redaction), then a read-only proof: no sign-in of the generation left, no open session
#   revoke   ends every session of the generation's sign-ins (auth.sessions, auth.refresh_tokens) in one transaction,
#            without retiring (between two device sessions). Tokens already issued stop at their expiry (the project's
#            JWT expiry); a retired account reads nothing at all (dfx090.sh)
#   recover  a load that failed after its sign-ins were made (the generation has no club): those sign-ins removed, in
#            one transaction, if nothing uses them; a generation that has clubs is retired instead (retire)
# Env: DB, OP, AUTHORIZE, EVIDENCE ("g<N> <YYYY-MM-DD HH:00>" for load and verify; "g<N>" for retire, revoke, recover),
#      STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_DEVICE_PASSWORD (load).
# Local rehearsal only (.github/tests/staging-club-fixture-090.sh): FX_REHEARSAL=1, FX_API_BASE.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
here=.github/scripts/club-fixture-090; fx=supabase/fixtures/dfx-090-club
die() { echo "::error::$1 Nothing was changed."; exit 1; }
[ -n "${DB:-}" ] || die "DB is not set."
case "$DB" in *lgujfbwunokobjxlvpuf*) die "this is the LIVE project's database.";; esac
case "${OP:-}" in
  check|verify) ;;
  load)    [ "${AUTHORIZE:-}" = "load club fixture dfx-090-club.1 on staging" ] || die "load needs authorize exactly 'load club fixture dfx-090-club.1 on staging'.";;
  retire)  [ "${AUTHORIZE:-}" = "retire club fixture dfx-090-club.1 on staging" ] || die "retire needs authorize exactly 'retire club fixture dfx-090-club.1 on staging'.";;
  revoke)  [ "${AUTHORIZE:-}" = "revoke club fixture sessions on staging" ] || die "revoke needs authorize exactly 'revoke club fixture sessions on staging'.";;
  recover) [ "${AUTHORIZE:-}" = "recover club fixture dfx-090-club.1 on staging" ] || die "recover needs authorize exactly 'recover club fixture dfx-090-club.1 on staging'.";;
  *) die "OP must be check, load, verify, retire, revoke or recover.";;
esac

# 1. the exact staging project (the 0.8.0 fixture's identity proof: database, API address, service key, same project)
node .github/scripts/device-fixtures/accounts.mjs identity || exit 1
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "select 1 from staging_meta.applied limit 1" >/dev/null 2>&1 || die "not the staging database (no staging marker)."
[ "$(psql "$DB" -X -At -c "select current_database() <> 'courtbook_api'")" = t ] || die "the local disposable database is not staging."

# 2. the reviewed fixture files
for f in load.sql verify.sql retire.sql; do
  want=$(awk -v n="$f" '$2 == n { print $1 }' "$here/files.sha256"); got=$(sha256sum "$fx/$f" | cut -d' ' -f1)
  [ -n "$want" ] && [ "$want" = "$got" ] || die "$f is not the reviewed file (sha256 $got)."
done

ro() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -c "$1"; }
if [ "$OP" = check ]; then
  ro "select 'generations: ' || coalesce(string_agg(fixture_generation || case when fixture_retired_at is null then ' (live)' else ' (retired)' end, ', ' order by fixture_generation), 'none')
        from (select distinct fixture_generation, fixture_retired_at from clubs where fixture_generation like 'dfx-090-club.1-g%') g" 2>/dev/null \
    || echo "generations: (the 0.9.0 drafts are not on this database: no fixture possible)"
  ro "select 'sign-ins: ' || count(*) || ', open sessions: ' || (select count(*) from auth.sessions s where s.user_id::text like 'df09%-0000-4000-8000-0000000000__')
        from auth.users where id::text like 'df09%-0000-4000-8000-0000000000__'"
  exit 0
fi

# 3. the generation (and T)
[[ "${EVIDENCE:-}" =~ ^g([0-9]{1,2})(\ ([0-9]{4}-[0-9]{2}-[0-9]{2}\ [0-9]{2}:00))?$ ]] || die "evidence must be 'g<N>' or 'g<N> <YYYY-MM-DD HH:00>'."
GEN=$((10#${BASH_REMATCH[1]})); T0=${BASH_REMATCH[3]:-}
[ "$GEN" -ge 1 ] && [ "$GEN" -le 99 ] || die "generation must be 1..99."
TAG="dfx-090-club.1-g$GEN"; IDPAT="df09$(printf %02d "$GEN")00-0000-4000-8000-0000000000__"
case "$OP" in load|verify) [ -n "$T0" ] || die "$OP needs evidence 'g$GEN <YYYY-MM-DD HH:00>' (the session start, club time).";; esac
mark() { echo "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$1', false)"; }
# verify.sql reads only; its one write is its own temporary results table, and the transaction is rolled back
verify() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -v gen="$GEN" -v t0="$T0" -c "begin" -f "$fx/verify.sql" -c "rollback" 2>&1 | grep -E "^(ok|FAIL) |checks (passed|failed)|ERROR"; }

if [ "$OP" = verify ]; then out=$(verify); echo "$out"; grep -q "checks passed" <<< "$out" || { echo "::error::verify failed (read only: nothing changed)."; exit 1; }; exit 0; fi

if [ "$OP" = load ]; then
  pre=$(ro "select case
      when to_regprocedure('club_money_day_visible(uuid,date)') is null or to_regprocedure('owner_close_cash_session(uuid,bigint,text,text,uuid)') is null then 'the 0.9.0 drafts are not on staging (0136+)'
      when not exists (select 1 from staging_meta.applied where name = '0149_internal_helper_grants.sql') then 'staging is not at the full 0.9.0 stage (0149 not recorded): the club fixture loads only after all 14 files (WS5, 13 Dec)'
      when exists (select 1 from auth.users where id::text ~ '^de00000[a-e]-0000-4000-8000-0000000000d[a-e]\$')
        or exists (select 1 from clubs where id::text ~ '^de0000c[12]-0000-4000-8000-0000000000c[12]\$') then 'an 0.8.0 device fixture (dfx-080) account or club still exists: remove and verify it first (WS5: the two never coexist)'
      when exists (select 1 from clubs where fixture_generation = '$TAG') then 'generation $GEN exists already (spent records are never reused: load the next one)'
      when exists (select 1 from clubs where fixture_generation like 'dfx-090-club.1-g%' and fixture_retired_at is null) then 'an earlier generation is still live: retire it first'
      when extract(minute from timestamp '$T0') <> 0 or timestamp '$T0'::time not between '08:00' and '14:00' then 'T must be on the hour between 08:00 and 14:00 club time'
      when (timestamp '$T0' at time zone 'Asia/Beirut') < now() - interval '30 minutes' then 'T is in the past'
      else 'ready' end" 2>&1 | tail -1)
  [ "$pre" = ready ] || die "$pre."
  node "$here/accounts.mjs" ensure "$GEN" || exit 1
  if ! psql "$DB" -X -q -v ON_ERROR_STOP=1 -v gen="$GEN" -v t0="$T0" -c "$(mark "$AUTHORIZE")" -f "$fx/load.sql" > /tmp/cfx-load.$$ 2>&1; then
    grep -E 'ERROR|refusing' /tmp/cfx-load.$$ | head -3; rm -f /tmp/cfx-load.$$
    echo "::error::the load transaction failed and was rolled back: no fixture data was written. The nine sign-ins made before it exist (club_fixture_090_recover removes them)."; exit 1
  fi
  rm -f /tmp/cfx-load.$$
  out=$(verify); echo "$out"; grep -q "checks passed" <<< "$out" || { echo "::error::loaded, but verify failed: retire generation $GEN (club_fixture_090_retire)."; exit 1; }
  echo "club fixture load: generation $GEN loaded and verified"; exit 0
fi

if [ "$OP" = retire ]; then
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -v gen="$GEN" -c "$(mark "$AUTHORIZE")" -f "$fx/retire.sql" > /tmp/cfx-ret.$$ 2>&1 \
    || { grep -E 'ERROR|refusing' /tmp/cfx-ret.$$ | head -3; rm -f /tmp/cfx-ret.$$; die "the retirement transaction failed and was rolled back."; }
  grep -E 'NOTICE' /tmp/cfx-ret.$$ | sed 's/^.*NOTICE:  //' | head -3; rm -f /tmp/cfx-ret.$$
  left=$(ro "select (select count(*) from auth.users where id::text like '$IDPAT') || ' ' || (select count(*) from auth.sessions where user_id::text like '$IDPAT')
             || ' ' || (select count(*) from clubs where fixture_generation = '$TAG' and fixture_retired_at is null)")
  [ "$left" = "0 0 0" ] || { echo "::error::after retirement: sign-ins, sessions, live clubs = $left (expected 0 0 0)."; exit 1; }
  echo "club fixture retire: generation $GEN retired (no sign-in, no session, clubs hidden)"; exit 0
fi

if [ "$OP" = revoke ]; then
  out=$(psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -1 -c "select count(*) from auth.users where id::text like '$IDPAT'" \
          -c "with r as (delete from auth.refresh_tokens where user_id in (select id::text from auth.users where id::text like '$IDPAT') returning 1) select count(*) from r" \
          -c "with s as (delete from auth.sessions where user_id in (select id from auth.users where id::text like '$IDPAT') returning 1) select count(*) from s") \
    || die "the revocation failed and was rolled back."
  read -r n_acc n_rt n_s <<< "$(echo $out)"
  [ "$n_acc" -gt 0 ] || die "generation $GEN has no sign-in."
  echo "club fixture revoke: generation $GEN, $n_acc sign-ins: $n_s sessions and $n_rt refresh tokens ended (issued access tokens stop at their expiry)"; exit 0
fi

if [ "$OP" = recover ]; then
  st=$(ro "select case when exists (select 1 from clubs where fixture_generation = '$TAG') then 'has clubs'
                       when not exists (select 1 from auth.users where id::text like '$IDPAT') then 'nothing'
                       when exists (select 1 from club_staff where profile_id::text like '$IDPAT') or exists (select 1 from bookings where player_id::text like '$IDPAT' or created_by::text like '$IDPAT')
                         or exists (select 1 from profiles where id::text like '$IDPAT' and name is not null) then 'in use'
                       else 'orphans' end")
  case "$st" in
    "has clubs") die "generation $GEN has clubs: retire it (club_fixture_090_retire), recovery is for a load that failed before its clubs.";;
    nothing) echo "club fixture recover: generation $GEN has no sign-in: nothing to do"; exit 0;;
    "in use") die "a sign-in of generation $GEN is in use: not removed (report it).";;
  esac
  n=$(psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -1 -c "with d as (delete from auth.users where id::text like '$IDPAT' and lower(email) ~ '^club\\.[a-z0-9.]+\\.g$GEN@courtbook\\.test\$' returning 1) select count(*) from d") \
    || die "the recovery failed and was rolled back."
  echo "club fixture recover: generation $GEN: $n unused sign-ins removed"; exit 0
fi
