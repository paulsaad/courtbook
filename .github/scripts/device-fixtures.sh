#!/usr/bin/env bash
# Staging-only synthetic device fixtures (Main, 8 Dec; reviewed separately from the 0.8.0 pair). Never run by hand
# against anything but the staging database; the workflow calls it with DB = STAGING_DB_URL.
#   check   read only: is the environment ready, which fixture rows exist (counts only)
#   load    one transaction: guard → remove any earlier fixture rows → the reviewed fixture files → verify. All or nothing,
#           and idempotent: loading again replaces the fixtures with a fresh copy (times are "in two hours" from now)
#   remove  one transaction: guard → remove every fixture row → prove none is left
# The fixture SQL is Aux's (mobile/e2e/device-states), taken from the native commit FIXTURE_REF and accepted only if
# every file's sha256 matches the reviewed list .github/scripts/device-fixtures/files.sha256. Aux's own guard refuses
# every database but the local disposable one unless his reviewed staging mode is in those files.
# Env: DB, OP, AUTHORIZE, FIXTURE_REF, LIVE_REF; FIXTURE_DIR (local rehearsal only: use this folder instead of git).
set -uo pipefail
cd "$(dirname "$0")/../.." || exit 1
here=.github/scripts/device-fixtures
SCENARIOS="booking cancellation account-switching game-creation join-requests chat"
die() { echo "::error::$1 Nothing was changed."; exit 1; }
[ -n "${DB:-}" ] || die "DB is not set."
case "$DB" in *"${LIVE_REF:-lgujfbwunokobjxlvpuf}"*) die "this is the LIVE project's database.";; esac
case "${OP:-}" in
  check) ;;
  load) [ "${AUTHORIZE:-}" = "load device fixtures on staging" ] || die "load needs authorize exactly 'load device fixtures on staging'.";;
  remove) [ "${AUTHORIZE:-}" = "remove device fixtures on staging" ] || die "remove needs authorize exactly 'remove device fixtures on staging'.";;
  *) die "OP must be check, load or remove.";;
esac
psql "$DB" -X -At -v ON_ERROR_STOP=1 -c "select 1 from staging_meta.applied limit 1" >/dev/null 2>&1 || die "not the staging database (no staging marker)."
[ "$(psql "$DB" -X -At -c "select current_database() <> 'courtbook_api'")" = t ] || die "the local disposable database is not staging."

counts() { psql "$DB" -X -At -F ' ' -c "select
  (select count(*) from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_'),
  (select count(*) from clubs where id::text like 'de0000c_-0000-4000-8000-0000000000c_'),
  (select count(*) from bookings b join courts c on c.id = b.court_id where c.club_id::text like 'de0000c_-%'),
  (select count(*) from matches m where m.organizer_id::text like 'de00000_-0000-4000-8000-0000000000d_')"; }
if [ "$OP" = check ]; then
  echo "fixture rows now (accounts clubs bookings games): $(counts)"
  psql "$DB" -X -At -c "select 'push_delivery=' || coalesce((select value from app_settings where key = 'push_delivery'), 'missing'), 'legacy_booking=' || coalesce((select value from app_settings where key = 'legacy_booking'), 'missing'), '0135 applied=' || exists (select 1 from staging_meta.applied where name like '0135\_%')"
  exit 0
fi

# the reviewed fixture files, from the native commit, each checked against the reviewed list
work=$(mktemp -d); trap 'rm -rf "$work"' EXIT
list=${FIXTURE_LIST:-$here/files.sha256}   # FIXTURE_LIST: local rehearsal only
if [ "$OP" = load ]; then
  if ! grep -qvE '^[[:space:]]*(#|$)' "$list" 2>/dev/null; then
    die "no reviewed fixture files are listed ($list is empty): the staging mode of Aux's files is not reviewed yet."
  fi
  if [ -n "${FIXTURE_DIR:-}" ]; then cp "$FIXTURE_DIR"/*.sql "$work/"
  else
    [[ "${FIXTURE_REF:-}" =~ ^[0-9a-f]{40}$ ]] || die "fixture_ref must be the full native commit sha."
    git fetch -q --depth=1 origin "$FIXTURE_REF" || die "cannot fetch $FIXTURE_REF."
    for f in 00-common verify $SCENARIOS; do git show "$FIXTURE_REF:mobile/e2e/device-states/$f.sql" > "$work/$f.sql" || die "missing $f.sql at $FIXTURE_REF."; done
  fi
  for f in 00-common verify $SCENARIOS; do
    want=$(awk -v n="$f.sql" '$2 == n { print $1 }' "$list")
    got=$(sha256sum "$work/$f.sql" | cut -d' ' -f1)
    [ -n "$want" ] && [ "$want" = "$got" ] || die "$f.sql is not the reviewed file (sha256 $got)."
  done
fi

before=$(counts)
args=(-X -q -v ON_ERROR_STOP=1 -1
  -c "select set_config('courtbook.fixture_target', 'staging-reviewed', false), set_config('courtbook.fixture_authorized', '$AUTHORIZE', false), set_config('courtbook.fixture_op', '$OP', false)"
  -f "$here/guard.sql" -f "$here/remove.sql")
if [ "$OP" = load ]; then
  args+=(-f "$work/00-common.sql"); for s in $SCENARIOS; do args+=(-f "$work/$s.sql"); done
  args+=(-v scenarios="$SCENARIOS" -f "$work/verify.sql")
else
  args+=(-c "do \$\$ begin if exists (select 1 from auth.users where id::text like 'de00000_-0000-4000-8000-0000000000d_') or exists (select 1 from clubs where id::text like 'de0000c_-%') then raise exception 'fixture rows remain'; end if; end \$\$")
fi
psql "$DB" "${args[@]}" > "$work/out.txt" 2>&1 || { grep -E 'ERROR|refusing' "$work/out.txt" | head -5; die "the $OP transaction failed and was rolled back."; }
echo "device fixtures $OP: done (accounts clubs bookings games: before $before, after $(counts))"
