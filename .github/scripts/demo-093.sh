#!/usr/bin/env bash
# Staging-only demo-093: the store reviewers' and demonstration club (Main, 19 Dec, WS7). staging-db.yml (actions demo_093_*)
# calls it with DB = STAGING_DB_URL and the staging API secrets. Never run by hand. NOT RUN ON STAGING by Main.
#   check    read only: identity, whether the demo club and the five sign-ins exist, open sessions
#   setup    1. identity  2. reviewed files (sha256)  3. pre-checks (stage s12 present, no demo club yet)  4. the five
#            sign-ins through Supabase Auth  5. ONE transaction: setup.sql, then refresh.sql  6. verify.sql (14 checks)
#   refresh  ONE transaction: refresh.sql (adds what the next seven days lack; idempotent), then verify.sql. Weekly,
#            and before each store submission.
#   verify   verify.sql in a transaction that is rolled back (its only write: a temporary table)
#   remove   ONE transaction: remove.sql (upcoming items cancelled, staff off, coach unlisted, club hidden), then the
#            five sign-ins' sessions ended. The sign-ins themselves stay (closed by Paul's later instruction only).
# Env: DB, OP, AUTHORIZE, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_REVIEWER_PASSWORD (setup).
# Local rehearsal only (.github/tests/staging-demo-093.sh): FX_REHEARSAL=1, FX_API_BASE.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
here=.github/scripts/demo-093; fx=supabase/fixtures/demo-093
die() { echo "::error::$1 Nothing was changed."; exit 1; }
[ -n "${DB:-}" ] || die "DB is not set."
case "$DB" in *lgujfbwunokobjxlvpuf*) die "this is the LIVE project's database.";; esac
case "${OP:-}" in
  check|verify) ;;
  setup)   [ "${AUTHORIZE:-}" = "set up the demo club on staging" ] || die "setup needs authorize exactly 'set up the demo club on staging'.";;
  refresh) [ "${AUTHORIZE:-}" = "refresh the demo club on staging" ] || die "refresh needs authorize exactly 'refresh the demo club on staging'.";;
  remove)  [ "${AUTHORIZE:-}" = "remove the demo club on staging" ] || die "remove needs authorize exactly 'remove the demo club on staging'.";;
  *) die "OP must be check, setup, refresh, verify or remove.";;
esac
node .github/scripts/device-fixtures/accounts.mjs identity || exit 1
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "select 1 from staging_meta.applied limit 1" >/dev/null 2>&1 || die "not the staging database (no staging marker)."
for f in setup.sql refresh.sql verify.sql remove.sql; do
  want=$(awk -v n="$f" '$2 == n { print $1 }' "$here/files.sha256"); got=$(sha256sum "$fx/$f" | cut -d' ' -f1)
  [ -n "$want" ] && [ "$want" = "$got" ] || die "$f is not the reviewed file (sha256 $got)."
done
IDS=$(node "$here/accounts.mjs" ids) || die "the demo ids could not be listed."
ro() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -c "$1"; }
mark() { echo "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$1', false)"; }
# shellcheck disable=SC2086
verify() { psql "$DB" -X -q -At -v ON_ERROR_STOP=1 $IDS -f "$fx/verify.sql" 2>&1 | grep -E "^[0-9]+\||verify (PASS|FAILED)|ERROR" | sed 's/^.*NOTICE:  //'; }
if [ "$OP" = check ]; then
  ro "select 'demo club: ' || coalesce((select case when active then 'live' else 'removed' end from clubs where fixture_generation = 'dfx-093-demo.1-g1'), 'none')
        || ', sign-ins: ' || (select count(*) from auth.users where id::text like 'd0930000-0000-4000-8000-0000000000__')
        || ', open sessions: ' || (select count(*) from auth.sessions where user_id::text like 'd0930000-0000-4000-8000-0000000000__')"
  exit 0
fi
if [ "$OP" = verify ]; then out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::verify failed (read only: nothing changed)."; exit 1; }; exit 0; fi
# shellcheck disable=SC2086
write() { psql "$DB" -X -q -v ON_ERROR_STOP=1 $IDS -c "$(mark "$1")" -f "$fx/$2" > /tmp/demo.$$ 2>&1; local rc=$?
          grep -E "NOTICE|ERROR|refusing" /tmp/demo.$$ | sed 's/^.*\(NOTICE\|ERROR\):  //' | head -4; rm -f /tmp/demo.$$; return $rc; }
if [ "$OP" = setup ]; then
  pre=$(ro "select case when to_regprocedure('create_lesson(text,text,timestamp with time zone,integer,integer,uuid,text,uuid,uuid[],numeric,text)') is null
                          or not exists (select 1 from staging_meta.applied where name = '0161_s12_internal_helper_grants.sql') then 'staging is not at stage s12 (0161)'
                        when exists (select 1 from clubs where fixture_generation = 'dfx-093-demo.1-g1') then 'the demo club exists already (use refresh)'
                        else 'ready' end" 2>&1 | tail -1)
  [ "$pre" = ready ] || die "$pre."
  node "$here/accounts.mjs" ensure || exit 1
  write "set up the demo club on staging" setup.sql || { echo "::error::setup failed and was rolled back: no demo data written (the five sign-ins exist; setup again reuses them)."; exit 1; }
  write "refresh the demo club on staging" refresh.sql || { echo "::error::the club is set up but the first refresh failed (rolled back): run demo_093_refresh."; exit 1; }
  out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::set up, but verify failed: run demo_093_remove and report."; exit 1; }
  echo "demo-093 setup: done and verified"; exit 0
fi
if [ "$OP" = refresh ]; then
  write "$AUTHORIZE" refresh.sql || die "the refresh failed and was rolled back."
  out=$(verify); echo "$out"; grep -q "verify PASS" <<< "$out" || { echo "::error::refreshed, but verify failed."; exit 1; }
  echo "demo-093 refresh: done and verified"; exit 0
fi
if [ "$OP" = remove ]; then
  write "$AUTHORIZE" remove.sql || die "the removal failed and was rolled back."
  psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -1 \
    -c "delete from auth.refresh_tokens where user_id in (select id::text from auth.users where id::text like 'd0930000-0000-4000-8000-0000000000__')" \
    -c "delete from auth.sessions where user_id in (select id from auth.users where id::text like 'd0930000-0000-4000-8000-0000000000__')" >/dev/null \
    || { echo "::error::the club is removed, but ending the sessions failed: run remove again."; exit 1; }
  left=$(ro "select (select count(*) from clubs where fixture_generation = 'dfx-093-demo.1-g1' and active) || ' ' || (select count(*) from auth.sessions where user_id::text like 'd0930000-0000-4000-8000-0000000000__')")
  [ "$left" = "0 0" ] || { echo "::error::after removal: live demo clubs, sessions = $left (expected 0 0)."; exit 1; }
  echo "demo-093 remove: club hidden, sessions ended"; exit 0
fi
