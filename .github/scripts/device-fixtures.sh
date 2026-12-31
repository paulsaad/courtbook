#!/usr/bin/env bash
# Staging-only synthetic device fixtures (Main, 8 Dec; reviewed separately from the 0.8.0 pair, PR #378). The workflow
# calls it with DB = STAGING_DB_URL and the staging API secrets. Never run by hand.
#   check   read only: the project identity, whether the environment is ready, the fixture rows (counts), and any
#           fixture row linked to a real row
#   load    1. project identity (accounts.mjs identity)  2. guard, in a transaction that is rolled back
#           3. the five fixture sign-ins as staging email/password accounts (admin API)  4. ONE transaction: guard →
#           lock → fixture rows found, refused if linked to real rows → snapshot of every real row → earlier fixture
#           rows removed → Aux's reviewed files → his verify.sql → no link to a real row, every real row unchanged,
#           exactly the five email accounts. Loading again gives one fresh copy.
#   retire  (before remove) measure the token life, then ONE transaction: ban every fixture account, delete its
#           sessions and refresh tokens, record the time; remove is refused until every token issued before has expired
#           An account already retired that has a session or refresh token again gets its wait restarted from now
#           (before they are deleted); remove also refuses while any fixture session or refresh token exists.
#   remove  1. identity  2. ONE transaction: guard → lock → refused if linked to real rows → snapshot → every fixture
#           row removed → the five accounts deleted (auth.users, same transaction: no interval in which a new
#           relationship could appear) → every real row unchanged  3. read-only proof that no fixture row is left
# The fixture SQL is Aux's (mobile/e2e/device-states), taken from the native commit FIXTURE_REF and accepted only if
# every file's sha256 matches the reviewed list .github/scripts/device-fixtures/files.sha256.
# Env: DB, STAGING_SUPABASE_URL, STAGING_SERVICE_ROLE_KEY, STAGING_DEVICE_PASSWORD (load), OP, AUTHORIZE, FIXTURE_REF.
# Local rehearsal only (.github/tests/staging-device-fixtures.sh): FIXTURE_DIR, FIXTURE_LIST, FX_REHEARSAL, FX_API_BASE.
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
here=.github/scripts/device-fixtures
# the staging set and version of Aux's fixture manifest (mobile/e2e/device-states/fixtures.json at the reviewed commit,
# fx/080-device-fixtures-c9 2af15931 = #392 2df7be08 + the 10 Dec correction); 00-common.sql refuses any other version
SCENARIOS="booking cancellation account-switching game-creation join-requests chat notifications matchmaking"
FIXTURE_VERSION="dfx-080-c9.1"
die() { echo "::error::$1 Nothing was changed."; exit 1; }
[ -n "${DB:-}" ] || die "DB is not set."
case "$DB" in *lgujfbwunokobjxlvpuf*) die "this is the LIVE project's database.";; esac
case "${OP:-}" in
  check) ;;
  load) [ "${AUTHORIZE:-}" = "load device fixtures on staging" ] || die "load needs authorize exactly 'load device fixtures on staging'.";;
  retire) [ "${AUTHORIZE:-}" = "retire device fixture accounts on staging" ] || die "retire needs authorize exactly 'retire device fixture accounts on staging'.";;
  remove) [ "${AUTHORIZE:-}" = "remove device fixtures on staging" ] || die "remove needs authorize exactly 'remove device fixtures on staging'.";;
  *) die "OP must be check, load, retire or remove.";;
esac

# 1. the exact staging project, positively (database, API address, service key, and database = API)
node "$here/accounts.mjs" identity || exit 1
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "select 1 from staging_meta.applied limit 1" >/dev/null 2>&1 || die "not the staging database (no staging marker)."
[ "$(psql "$DB" -X -At -c "select current_database() <> 'courtbook_api'")" = t ] || die "the local disposable database is not staging."

counts() { psql "$DB" -X -At -F ' ' -c "select
  (select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_'),
  (select count(*) from clubs where id::text like 'de0000c_-0000-4000-8000-0000000000c_'),
  (select count(*) from bookings b join courts c on c.id = b.court_id where c.club_id::text like 'de0000c_-%'),
  (select count(*) from matches m where m.organizer_id::text like 'de00000_-0000-4000-8000-0000000000d_')"; }
mark() { echo "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$1', false), set_config('courtbook.fixture_op', '$2', false), set_config('courtbook.fixture_version', '$FIXTURE_VERSION', false)"; }
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT

# what a load or remove left, whole or part way (the admin API is one call per account, never all or nothing)
state() {
  read -r a c _ _ <<< "$(counts)"
  if [ "$a" = 0 ] && [ "$c" = 0 ]; then echo "none"
  elif [ "$a" = 5 ] && [ "$c" = 2 ]; then echo "loaded"
  else echo "PART WAY: $a of 5 fixture accounts, $c of 2 fixture clubs (a load or remove did not finish): run device_fixtures_remove, or load again; both are safe to repeat"; fi
}
if [ "$OP" = check ]; then
  echo "fixture rows now (accounts clubs bookings games): $(counts)"
  echo "fixture state: $(state)"
  psql "$DB" -X -q -At -c "begin" -f "$here/fixture-ids.sql" -c "select pg_temp.fx_mapping_check('check')" -c "rollback" >/dev/null 2>&1 \
    && echo "fixture accounts: each id has exactly its assigned email" || echo "fixture accounts: an id and its email do not match (load and remove refuse)"
  psql "$DB" -X -q -At -c "select 'fixture accounts retired: ' || count(*) filter (where banned_until >= now() + interval '99 years') || ' of ' || count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_'"
  psql "$DB" -X -At -c "select 'push_delivery=' || coalesce((select value from app_settings where key = 'push_delivery'), 'missing'), 'legacy_booking=' || coalesce((select value from app_settings where key = 'legacy_booking'), 'missing'), '0135 applied=' || exists (select 1 from staging_meta.applied where name like '0135\_%')"
  # links between fixture rows and real rows (counts per table only), in a transaction that is rolled back
  psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "begin" -f "$here/fixture-ids.sql" -f "$here/closure.sql" -c "select 'fixture rows (all tables): ' || pg_temp.fx_build()" \
    -c "select 'links to real rows: ' || coalesce(string_agg(x, '; '), 'none') from pg_temp.fx_cross() x" -c "rollback" 2>/dev/null | grep -E "^(fixture rows|links to real rows)"
  exit 0
fi

# the reviewed fixture files, from the native commit, each checked against the reviewed list
list=${FIXTURE_LIST:-$here/files.sha256}
if [ "$OP" = load ]; then
  # WS5 (13 Dec): the 0.8.0 fixtures never coexist with 0.9.0. Once a 0.9.0 migration (0136+) is recorded, or any 0.9.0
  # club fixture sign-in (df09…) exists, an 0.8.0 load is refused before anything is written.
  c090=$(psql "$DB" -X -At -c "select (select count(*) from staging_meta.applied where name >= '0136') + (select count(*) from auth.users where id::text ~ '^df09[0-9]{2}00-0000-4000-8000-0000000000[0-9]{2}\$')" 2>&1)
  [ "$c090" = 0 ] || die "the 0.9.0 stage or a 0.9.0 club fixture is on this database ($c090): the 0.8.0 device fixtures are not loaded after 0.9.0."
  grep -qvE '^[[:space:]]*(#|$)' "$list" 2>/dev/null || die "no reviewed fixture files are listed ($list is empty): the staging mode of Aux's files is not reviewed yet."
  if [ -n "${FIXTURE_DIR:-}" ]; then cp "$FIXTURE_DIR"/*.sql "$work/"
  else
    [[ "${FIXTURE_REF:-}" =~ ^[0-9a-f]{40}$ ]] || die "evidence must be the full native commit sha (40 hex characters)."
    # the commit itself is reviewed too, not only the files' contents: evidence must be the commit the list names
    reviewed_ref=$(awk '$1 == "#" && $2 == "ref" { print $3 }' "$list")
    [[ "$reviewed_ref" =~ ^[0-9a-f]{40}$ ]] || die "the reviewed list names no fixture commit (# ref <sha>)."
    [ "$FIXTURE_REF" = "$reviewed_ref" ] || die "evidence $FIXTURE_REF is not the reviewed fixture commit $reviewed_ref."
    git fetch -q --depth=1 origin "$FIXTURE_REF" || die "cannot fetch $FIXTURE_REF."
    for f in 00-common verify $SCENARIOS; do git show "$FIXTURE_REF:mobile/e2e/device-states/$f.sql" > "$work/$f.sql" || die "missing $f.sql at $FIXTURE_REF."; done
  fi
  for f in 00-common verify $SCENARIOS; do
    want=$(awk -v n="$f.sql" '$2 == n { print $1 }' "$list")
    got=$(sha256sum "$work/$f.sql" | cut -d' ' -f1)
    [ -n "$want" ] && [ "$want" = "$got" ] || die "$f.sql is not the reviewed file (sha256 $got)."
  done
  # the guard and the cross-boundary check first, in a transaction that is rolled back: no account is touched if the
  # environment is not ready or a fixture row is linked to a real row
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -c "begin" -c "$(mark "$AUTHORIZE" load)" -f "$here/fixture-ids.sql" -f "$here/guard.sql" -f "$here/closure.sql" \
    -c "select pg_temp.fx_build()" -c "select pg_temp.fx_refuse_cross('before')" -c "rollback" > "$work/pre.txt" 2>&1 \
    || { grep -E 'ERROR|refusing' "$work/pre.txt" | head -3; die "the staging environment is not ready for the fixtures."; }
  node "$here/accounts.mjs" ensure || exit 1
fi

# rehearsal only (a local database): hold the transaction right after the guard (the fixture account rows are held from
# there), to show what a sign-in or refresh started meanwhile does. Prints nothing otherwise.
PAUSE=()
if [ "${FX_REHEARSAL:-}" = 1 ] && [[ "$DB" =~ @(127\.0\.0\.1|localhost)[:/] ]] && [[ "${FX_PAUSE_AFTER_GUARD:-}" =~ ^[0-9]+$ ]]; then
  PAUSE=(-c "select pg_sleep($FX_PAUSE_AFTER_GUARD)")
fi
# retire: measure the token life on staging (refused if longer than fixture-ids.sql allows), then ban every fixture
# account and delete its sessions and refresh tokens, in one transaction
if [ "$OP" = retire ]; then
  # the guard first, rolled back: nothing (not even the measuring sign-in) happens if it refuses
  psql "$DB" -X -q -v ON_ERROR_STOP=1 -c "begin" -c "$(mark "$AUTHORIZE" retire)" -f "$here/fixture-ids.sql" -f "$here/guard.sql" -c "rollback" > "$work/pre.txt" 2>&1 \
    || { grep -E 'ERROR|refusing' "$work/pre.txt" | head -3; die "retire was refused."; }
  if [ "$(psql "$DB" -X -At -c "select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_' and (banned_until is null or banned_until < now() + interval '99 years')")" != 0 ]; then
    node "$here/accounts.mjs" tokenlife || exit 1
  fi
  psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -1 -c "$(mark "$AUTHORIZE" retire)" -f "$here/fixture-ids.sql" -f "$here/guard.sql" "${PAUSE[@]}" -f "$here/retire.sql" > "$work/out.txt" 2>&1 \
    || { grep -E 'ERROR|refusing' "$work/out.txt" | head -3; die "retire was refused or failed and was rolled back."; }
  grep -E '^(restarted|retired):' "$work/out.txt"
  echo "device fixtures retire: done; state: $(state)"
  exit 0
fi

before=$(counts)
args=(-X -q -v ON_ERROR_STOP=1 -1 -c "$(mark "$AUTHORIZE" "$OP")" -f "$here/fixture-ids.sql" -f "$here/guard.sql" "${PAUSE[@]}" -f "$here/closure.sql" -f "$here/begin.sql" -f "$here/remove-data.sql")
if [ "$OP" = load ]; then
  args+=(-f "$work/00-common.sql"); for s in $SCENARIOS; do args+=(-f "$work/$s.sql"); done
  args+=(-v scenarios="$SCENARIOS" -f "$work/verify.sql" -f "$here/end-load.sql")
else
  args+=(-f "$here/end-remove.sql")
fi
# rehearsal only (a local database): hold the transaction open before its commit, to show what other sessions see
if [ "${FX_REHEARSAL:-}" = 1 ] && [[ "$DB" =~ @(127\.0\.0\.1|localhost)[:/] ]] && [[ "${FX_PAUSE_SECONDS:-}" =~ ^[0-9]+$ ]]; then
  args+=(-c "select pg_sleep($FX_PAUSE_SECONDS)")
fi
if ! psql "$DB" "${args[@]}" > "$work/out.txt" 2>&1; then
  grep -E 'ERROR|refusing' "$work/out.txt" | head -5
  if [ "$OP" = load ]; then echo "::error::the load transaction failed and was rolled back: no fixture data was written. The fixture accounts made before it exist (device_fixtures_remove deletes them)."; exit 1; fi
  die "the remove transaction failed and was rolled back."
fi
if [ "$OP" = remove ]; then
  left=$(psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -c "begin" -f "$here/fixture-ids.sql" -f "$here/closure.sql" -c "select pg_temp.fx_build()" -c "rollback" 2>/dev/null | grep -E '^[0-9]+$' | tail -1)
  [ "$left" = 0 ] || { echo "::error::fixture rows remain after remove ($left)."; exit 1; }
fi
echo "device fixtures $OP: done (accounts clubs bookings games: before $before, after $(counts)); state: $(state)"
