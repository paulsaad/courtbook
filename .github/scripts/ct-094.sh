#!/usr/bin/env bash
# Staging-only ct-094: the closed-test environment (Main, 19 Dec): six invented "(test)" clubs, six coaches, test players.
# staging-db.yml (actions ct_094_*) calls it with DB = STAGING_DB_URL and the staging API secrets. Never run by hand.
#   check    read only: identity, whether the clubs and the fourteen sign-ins exist, open sessions, upcoming tester bookings
#   setup    1. identity  2. reviewed files (sha256)  3. pre-checks (stages s12 and s13 present, no ct- club yet)  4. the fourteen
#            sign-ins through Supabase Auth (no password; existing ones are reused)  5. setup.sql (one transaction:
#            people, clubs, coaches)  6. refresh.sql (a SECOND transaction: walk-ins and games)  7. verify.sql (14).
#            These are four separate steps: a failure leaves the earlier ones in place (see the README, "Partial set-up").
#   refresh  ONE transaction: refresh.sql (fills the next fourteen days; idempotent), then verify.sql. Weekly while
#            testers are active, and once on the day testing starts.
#   verify   verify.sql in a transaction that is rolled back (its only write: a temporary table)
#   remove   ONE transaction: remove.sql (upcoming items cancelled, staff off, coaches unlisted, clubs hidden), then the
#            fourteen sign-ins' sessions ended. The sign-ins themselves stay (closed by Paul's later instruction only).
# Env: DB, OP, AUTHORIZE, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY.
# Local rehearsal only (.github/tests/staging-ct-094.sh): FX_REHEARSAL=1, FX_API_BASE.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
here=.github/scripts/ct-094; fx=supabase/fixtures/ct-094
die() { echo "::error::$1 Nothing was changed."; exit 1; }
[ -n "${DB:-}" ] || die "DB is not set."
case "$DB" in *lgujfbwunokobjxlvpuf*) die "this is the LIVE project's database.";; esac
case "${OP:-}" in
  check|verify) ;;
  setup)   [ "${AUTHORIZE:-}" = "set up the closed-test environment on staging" ] || die "setup needs authorize exactly 'set up the closed-test environment on staging'.";;
  refresh) [ "${AUTHORIZE:-}" = "refresh the closed-test environment on staging" ] || die "refresh needs authorize exactly 'refresh the closed-test environment on staging'.";;
  remove)  [ "${AUTHORIZE:-}" = "remove the closed-test environment on staging" ] || die "remove needs authorize exactly 'remove the closed-test environment on staging'.";;
  *) die "OP must be check, setup, refresh, verify or remove.";;
esac
node .github/scripts/device-fixtures/accounts.mjs identity || exit 1
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "select 1 from staging_meta.applied limit 1" >/dev/null 2>&1 || die "not the staging database (no staging marker)."
for f in setup.sql refresh.sql verify.sql remove.sql; do
  want=$(awk -v n="$f" '$2 == n { print $1 }' "$here/files.sha256"); got=$(sha256sum "$fx/$f" | cut -d' ' -f1)
  [ -n "$want" ] && [ "$want" = "$got" ] || die "$f is not the reviewed file (sha256 $got)."
done
IDS=$(node "$here/accounts.mjs" ids) || die "the closed-test ids could not be listed."
ro() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -c "$1"; }
mark() { echo "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$1', false)"; }
# shellcheck disable=SC2086
verify() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 $IDS -f "$fx/verify.sql" 2>&1 | grep -E "^[0-9]+\||verify (PASS|FAILED)|ERROR" | sed 's/^.*NOTICE:  //'; }
if [ "$OP" = check ]; then
  ro "select 'closed-test clubs live: ' || (select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active)
        || ', sign-ins: ' || (select count(*) from auth.users where id::text like 'c0940000-0000-4000-8000-0000000000__')
        || ' (confirmed, no phone: ' || (select count(*) from auth.users where id::text like 'c0940000-0000-4000-8000-0000000000__'
              and email_confirmed_at is not null and coalesce(phone, '') = '') || ', ever signed in: '
           || (select count(*) from auth.users where id::text like 'c0940000-0000-4000-8000-0000000000__' and last_sign_in_at is not null)
           || ', profiles: ' || (select count(*) from profiles where id::text like 'c0940000-0000-4000-8000-0000000000__')
           || ', staff rows: ' || (select count(*) from club_staff where profile_id::text like 'c0940000-0000-4000-8000-0000000000__')
           || ', coach rows: ' || (select count(*) from coaches where profile_id::text like 'c0940000-0000-4000-8000-0000000000__') || ')'
        || ', profiles already using a tester number +91 00000 000NN: ' || (select count(*) from profiles where regexp_replace(coalesce(phone, ''), '[^0-9]', '', 'g') ~ '^9100000000[0-9]{2}$')
        || ', open sessions: ' || (select count(*) from auth.sessions where user_id::text like 'c0940000-0000-4000-8000-0000000000__')
        || ', upcoming tester bookings: ' || (select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = 'dfx-094-ct.1-g1'
              and b.status = 'confirmed' and b.start_at > now() and b.source <> 'staff')
        || ', upcoming walk-ins: ' || (select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation = 'dfx-094-ct.1-g1'
              and b.status = 'confirmed' and b.start_at > now() and b.source = 'staff')
        || ', last walk-in day: ' || coalesce((select to_char(max(b.start_at at time zone 'Asia/Beirut'), 'YYYY-MM-DD') from bookings b join clubs c on c.id = b.club_id
              where c.fixture_generation = 'dfx-094-ct.1-g1' and b.status = 'confirmed' and b.source = 'staff'), 'none')
        || ', upcoming open games: ' || (select count(*) from matches m join clubs c on c.id = m.club_id where c.fixture_generation = 'dfx-094-ct.1-g1'
              and m.status = 'open' and m.start_at > now())
        || ', listed test coaches: ' || (select count(*) from coaches where profile_id::text like 'c0940000-0000-4000-8000-0000000000__' and active and independent_at is not null)"
  exit 0
fi
if [ "$OP" = verify ]; then out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::verify failed (read only: nothing changed)."; exit 1; }; exit 0; fi
# shellcheck disable=SC2086
write() { psql "$DB" -X -q -v ON_ERROR_STOP=1 $IDS -c "$(mark "$1")" -f "$fx/$2" > /tmp/ct.$$ 2>&1; local rc=$?
          grep -E "NOTICE|ERROR|refusing" /tmp/ct.$$ | sed 's/^.*\(NOTICE\|ERROR\):  //' | head -4; rm -f /tmp/ct.$$; return $rc; }
if [ "$OP" = setup ]; then
  pre=$(ro "select case when to_regprocedure('create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)') is null
                          or not exists (select 1 from staging_meta.applied where name = '0161_s12_internal_helper_grants.sql') then 'staging is not at stage s12 (0161)'
                        when not exists (select 1 from staging_meta.applied where name = '0162_s13_internal_helper_grants.sql')
                          or to_regprocedure('coaches_block_guard()') is null
                          or pg_get_functiondef('coaches_block_guard()'::regprocedure) !~ 'independent_at' then 'staging is not at stage s13 (0162, coach independence guard)'
                        when exists (select 1 from clubs where fixture_generation = 'dfx-094-ct.1-g1') then 'the closed-test clubs exist already (use refresh)'
                        else 'ready' end" 2>&1 | tail -1)
  [ "$pre" = ready ] || die "$pre."
  node "$here/accounts.mjs" ensure || exit 1
  write "set up the closed-test environment on staging" setup.sql || { echo "::error::setup failed and was rolled back: no closed-test data written (the sign-ins exist; setup again reuses them)."; exit 1; }
  write "refresh the closed-test environment on staging" refresh.sql || { echo "::error::the clubs are set up but the first refresh failed (rolled back): run ct_094_refresh."; exit 1; }
  out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::set up, but verify failed. Stop and report: run ct_094_check (read only); do not remove or set up again."; exit 1; }
  echo "ct-094 setup: done and verified"; exit 0
fi
if [ "$OP" = refresh ]; then
  write "$AUTHORIZE" refresh.sql || die "the refresh failed and was rolled back."
  out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::refreshed, but verify failed."; exit 1; }
  echo "ct-094 refresh: done and verified"; exit 0
fi
if [ "$OP" = remove ]; then
  write "$AUTHORIZE" remove.sql || die "the removal failed and was rolled back."
  psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -1 \
    -c "delete from auth.refresh_tokens where user_id in (select id::text from auth.users where id::text like 'c0940000-0000-4000-8000-0000000000__')" \
    -c "delete from auth.sessions where user_id in (select id from auth.users where id::text like 'c0940000-0000-4000-8000-0000000000__')" >/dev/null \
    || { echo "::error::the clubs are removed, but ending the sessions failed: run remove again."; exit 1; }
  left=$(ro "select (select count(*) from clubs where fixture_generation = 'dfx-094-ct.1-g1' and active) || ' ' || (select count(*) from auth.sessions where user_id::text like 'c0940000-0000-4000-8000-0000000000__')")
  [ "$left" = "0 0" ] || { echo "::error::after removal: live closed-test clubs, sessions = $left (expected 0 0)."; exit 1; }
  echo "ct-094 remove: clubs hidden, sessions ended"; exit 0
fi
