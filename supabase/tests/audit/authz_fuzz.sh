#!/usr/bin/env bash
# Authorization fuzz (authz_fuzz.mjs) on a scratch copy of the local replica, dropped after. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/run.sh && PSQL="sudo -u postgres psql" bash supabase/tests/audit/authz_fuzz.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_authz_fuzz
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
# CONTROL=1: plant a cross-user cancel, a phone-number leak, and an allowed self-write function (set_club_favourite)
# rewritten to write ANOTHER user's favourite, to show the fuzz catches all three (6 FAIL)
if [ -n "${CONTROL:-}" ]; then
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 <<'SQL' || exit 2
create function public.zz_control_cancel(p_booking uuid) returns void language sql security definer set search_path = public
  as $f$ update bookings set status = 'cancelled' where id = p_booking $f$;
create function public.zz_control_phone(p_player uuid) returns text language sql security definer set search_path = public
  as $f$ select phone from profiles where id = p_player $f$;
grant execute on function public.zz_control_cancel(uuid), public.zz_control_phone(uuid) to authenticated;
-- an ALLOWED self-write function that writes another person's row in its own table: must fail on ownership
create or replace function public.set_club_favourite(p_club uuid, p_favourite boolean) returns boolean language sql
  security definer set search_path = public
  as $f$ insert into club_favourites (profile_id, club_id) select id, p_club from profiles where id <> auth.uid() order by id limit 1
         on conflict do nothing returning true $f$;
SQL
  echo "CONTROL: three vulnerable functions planted (the run must FAIL on all three, for both callers)"
fi
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/audit/authz_fuzz.mjs
