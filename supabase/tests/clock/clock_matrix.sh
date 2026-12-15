#!/usr/bin/env bash
# F-TW1 (9 Dec): staging_smoke.sh and staging_cancel.sh at chosen wall-clock instants. LOCAL ONLY.
# A second, throwaway PostgreSQL cluster is started under libfaketime at each instant (its now() is that instant and
# runs on from there), a copy of the source database is made in it, and both scripts run against the copy exactly as
# the staging workflow runs them (DB=…, as the database owner). Every check must pass at every instant: no section
# may report "not run".
#   PSQL="sudo -u postgres psql" bash supabase/tests/clock/clock_matrix.sh            # SRC=courtbook_test (run.sh)
#   INSTANTS="2026-12-10T22:01:00Z …"   override the list (UTC)
#   CLOCK_API=1     also run staging_api.mjs (LOCAL_REHEARSAL) at every instant, through PostgREST and the local proxy
#                   (supabase/tests/api) on the throwaway cluster; stops any local API that start.sh left running
#   EXPECT_DOORS    passed to every suite (default closed); the copy's doors are set to match before each instant
#   MUTANT=<name>   run once with a deliberate defect in the database copy: the named checks must FAIL (see mutants)
# Needs: libfaketime (/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1) and the PostgreSQL 16 server binaries.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=${SRC:-courtbook_test}
BIN=${PGBIN:-/usr/lib/postgresql/16/bin}
FT=${FAKETIME_LIB:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}
ROOT=$(mktemp -d /tmp/clockmatrix.XXXXXX); chmod 755 "$ROOT"; chown postgres "$ROOT" 2>/dev/null || true
PORT=${CLOCK_PORT:-5441}
[ -f "$FT" ] || { echo "libfaketime not found at $FT"; exit 2; }
[ -x "$BIN/pg_ctl" ] || { echo "PostgreSQL server binaries not found in $BIN"; exit 2; }
stop() { sudo -u postgres "$BIN/pg_ctl" -D "$ROOT/data" -m fast stop >/dev/null 2>&1 || true; }
trap 'stop; rm -rf "$ROOT"' EXIT

# Beirut wall-clock instants (UTC written out; Beirut is UTC+2 in winter, UTC+3 in summer)
DEFAULT_INSTANTS="
2026-12-10T22:01:00Z 00:01_Beirut
2026-12-11T01:00:00Z 03:00_Beirut
2026-12-11T05:30:00Z 07:30_Beirut
2026-12-11T09:00:00Z 11:00_Beirut
2026-12-11T11:00:00Z 13:00_Beirut
2026-12-11T16:59:00Z 18:59_Beirut
2026-12-11T18:01:00Z 20:01_Beirut
2026-12-11T19:31:00Z 21:31_Beirut
2026-12-11T21:59:00Z 23:59_Beirut
2026-12-31T21:59:00Z year_end_23:59_Beirut
2026-12-31T22:01:00Z new_year_00:01_Beirut
2027-01-31T21:59:00Z month_end_Jan_23:59_Beirut
2027-02-28T21:59:00Z month_end_Feb_23:59_Beirut
2027-03-27T21:59:00Z before_DST_start_23:59_Beirut
2027-03-27T22:01:00Z after_DST_start_01:01_Beirut_(00:00-01:00_skipped)
2027-10-30T20:30:00Z DST_end_23:30_Beirut_first_(UTC+3)
2027-10-30T21:30:00Z DST_end_23:30_Beirut_second_(UTC+2)
2027-06-30T20:59:00Z summer_month_end_23:59_Beirut
"
INSTANTS=${INSTANTS:-$DEFAULT_INSTANTS}

echo "== a throwaway cluster in $ROOT, port $PORT; source database $SRC"
sudo -u postgres "$BIN/initdb" -D "$ROOT/data" -A trust -U postgres >/dev/null || exit 2
mkdir -p "$ROOT/sock"; chown postgres "$ROOT/sock" 2>/dev/null || true
start_at() { stop; sudo -u postgres env LD_PRELOAD="$FT" FAKETIME="@$1" FAKETIME_DONT_RESET=1 \
  "$BIN/pg_ctl" -D "$ROOT/data" -o "-p $PORT -k $ROOT/sock -c listen_addresses=''" -l "$ROOT/log" -w start >/dev/null || { tail -5 "$ROOT/log"; exit 2; }; }
FQ() { sudo -u postgres psql -h "$ROOT/sock" -p $PORT -X -q -At "$@"; }
start_at "$(date -u +'%Y-%m-%d %H:%M:%S')"
sudo -u postgres pg_dumpall --roles-only 2>/dev/null | grep -vE "ROLE postgres( |;)" | FQ -d postgres >/dev/null 2>&1
FQ -d postgres -c "create database tmpl" && sudo -u postgres pg_dump -d "$SRC" | FQ -d tmpl >/dev/null 2>"$ROOT/restore.err"
grep -q ERROR "$ROOT/restore.err" && { echo "restore errors:"; head "$ROOT/restore.err"; exit 2; }
# the local auth shim has no email/aud/role columns; staging's auth.users has them (the scripts insert them)
FQ -d tmpl -c "alter table auth.users add column if not exists email text, add column if not exists aud text, add column if not exists role text" >/dev/null 2>&1

# the doors as the run expects them (closed: S1's exact file); the API's roles and Supabase's auth.uid(), as start.sh
FQ -d tmpl -c "update app_settings set value = 'allowed' where key = 'legacy_booking'" >/dev/null
[ "${EXPECT_DOORS:-closed}" = closed ] && { FQ -d tmpl -v ON_ERROR_STOP=1 -1 -f supabase/recovery/b080_legacy_switch_close.sql >/dev/null || exit 2; }
if [ "${CLOCK_API:-0}" = 1 ]; then
  PGRST=${PGRST_BIN:-/tmp/pgrst/postgrest}; [ -x "$PGRST" ] || { echo "PostgREST not found at $PGRST (run supabase/tests/api/start.sh once)"; exit 2; }
  FQ -d tmpl -v ON_ERROR_STOP=1 >/dev/null <<'SQL' || exit 2
create or replace function auth.uid() returns uuid language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid $$;
do $$ begin create role authenticator login noinherit; exception when duplicate_object then null; end $$;
grant anon, authenticated, service_role to authenticator;
do $$ begin if exists (select 1 from pg_roles where rolname = 'push_sender') then execute 'grant push_sender to authenticator'; end if; end $$;
SQL
  bash supabase/tests/api/stop.sh >/dev/null 2>&1 || true
  API_SECRET=clock-matrix-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')
  mkdir -p /tmp/courtbook-api
  printf '%s\n' "API_URL=http://127.0.0.1:54329" "API_JWT_SECRET=$API_SECRET" "API_DB=run" > /tmp/courtbook-api/env
  API_JWT_SECRET=$API_SECRET nohup node supabase/tests/api/proxy.mjs > "$ROOT/proxy.log" 2>&1 &
  PROXY_PID=$!
  trap 'kill $PROXY_PID ${PGRST_PID:-} 2>/dev/null; stop; rm -rf "$ROOT"' EXIT
fi
api_up() {   # PostgREST on this instant's copy (the cluster is restarted at every instant)
  kill ${PGRST_PID:-} 2>/dev/null; sleep 0.3
  printf '%s\n' "db-uri = \"postgres:///run?host=$ROOT/sock&port=$PORT&user=authenticator\"" 'db-schemas = "public"' 'db-anon-role = "anon"' \
    "jwt-secret = \"$API_SECRET\"" 'server-host = "127.0.0.1"' 'server-port = 3011' 'db-pool = 20' > "$ROOT/pgrst.conf"
  nohup "$PGRST" "$ROOT/pgrst.conf" > "$ROOT/pgrst.log" 2>&1 &
  PGRST_PID=$!
  for i in $(seq 1 60); do [ "$(curl -s -o /dev/null -w '%{http_code}' http://127.0.0.1:54329/rest/v1/)" = 200 ] && break; sleep 0.5; done
}
api_run() {  # <url> → $ROOT/api.log, exit code
  local anon service
  anon=$(node --input-type=module -e 'import { ANON_KEY } from "./supabase/tests/api/lib.mjs"; process.stdout.write(ANON_KEY)')
  service=$(node --input-type=module -e 'import { jwt } from "./supabase/tests/api/lib.mjs"; process.stdout.write(jwt({ role: "service_role" }))')
  sudo -u postgres env LOCAL_REHEARSAL=1 EXPECT_DOORS="${EXPECT_DOORS:-closed}" STAGING_SUPABASE_URL=http://127.0.0.1:54329 STAGING_ANON_KEY="$anon" \
    STAGING_SERVICE_ROLE_KEY="$service" DB="$1" EXPECTED_REF=local LIVE_REF=lgujfbwunokobjxlvpuf APP_URL=http://127.0.0.1:9 \
    node supabase/tests/staging_api.mjs > "$ROOT/api.log" 2>&1
}

mutate() {   # the deliberate defects: each named check must then FAIL
  case "$1" in
    walkin_age)   echo "S4b"; FQ -d run -c "create or replace function pg_temp.x() returns void language plpgsql as \$\$ declare d text; t text := 'if p_start < now() - interval ''2 hours'' then raise exception ''walk_in_too_old'''; begin select pg_get_functiondef('staff_book(uuid,uuid,timestamptz,timestamptz,text,text)'::regprocedure) into d; if position(t in d) = 0 then raise exception 'mutant target not found'; end if; execute replace(d, t, 'if p_start < now() - interval ''24 hours'' then raise exception ''walk_in_too_old'''); end \$\$; select pg_temp.x();" >/dev/null ;;
    move_past)    echo "S4d|S4e"; FQ -d run -c "create or replace function pg_temp.x() returns void language plpgsql as \$\$ declare d text; r record; begin for r in select oid from pg_proc where proname = 'move_booking_priced' and pronamespace = 'public'::regnamespace loop select pg_get_functiondef(r.oid) into d; if position('move_into_past' in d) > 0 then execute replace(d, 'raise exception ''move_into_past''', 'null'); end if; end loop; end \$\$; select pg_temp.x();" >/dev/null ;;
    started_cancel) echo "L5"; FQ -d run -c "create or replace function pg_temp.x() returns void language plpgsql as \$\$ declare d text; r record; begin for r in select oid from pg_proc where proname = 'cancel_booking' and pronamespace = 'public'::regnamespace loop select pg_get_functiondef(r.oid) into d; if position('booking_started' in d) > 0 then execute replace(d, 'raise exception ''booking_started''', 'null'); end if; end loop; end \$\$; select pg_temp.x();" >/dev/null ;;
    cutoff_refund) echo "L2"; FQ -d run -c "create or replace function pg_temp.x() returns void language plpgsql as \$\$ declare d text; t text := 'or b.start_at - make_interval(hours => v_cutoff) > now() then'; begin select pg_get_functiondef('settle_payment_on_cancel(uuid,text)'::regprocedure) into d; if position(t in d) = 0 then raise exception 'mutant target not found'; end if; execute replace(d, t, 'or true then'); end \$\$; select pg_temp.x();" >/dev/null ;;
    unrelated)    echo "U1"; FQ -d run -c "create or replace function public.zz_touch() returns trigger language plpgsql as \$\$ begin update courts set surface = surface || '' where club_id = (select id from clubs where slug = 'batroun') and sort = 1; update price_rules set label = label || '!' where club_id = (select id from clubs where slug = 'batroun') and label = 'peak'; return null; end \$\$; create trigger zz_touch after insert on clubs for each row when (new.slug like 'zz-%-club') execute function public.zz_touch();" >/dev/null ;;
    setting)      echo "U1"; FQ -d run -c "create or replace function public.zz_set() returns trigger language plpgsql as \$\$ begin insert into app_settings (key, value) values ('zz_left_behind', 'x') on conflict (key) do update set value = excluded.value; return null; end \$\$; create trigger zz_set after insert on clubs for each row when (new.slug like 'zz-%-club') execute function public.zz_set();" >/dev/null ;;
    beirut_clock) echo "S4|L"; FQ -d run -c "create or replace function public.zz_tz() returns trigger language plpgsql as \$\$ begin new.timezone := 'Asia/Beirut'; return new; end \$\$; create trigger zz_tz before insert on clubs for each row when (new.slug like 'zz-%-club') execute function public.zz_tz();" >/dev/null ;;
    leftover)     echo "Z1"; FQ -d run -c "create or replace function public.zz_keep() returns trigger language plpgsql as \$\$ begin if old.slug like 'zz-%-club' then return null; end if; return old; end \$\$; create trigger zz_keep before delete on clubs for each row execute function public.zz_keep();" >/dev/null ;;
    *) echo "unknown mutant"; exit 2 ;;
  esac
}

status=0; rows=""
run_at() {   # <utc instant> <label> [mutant]
  start_at "$(echo "$1" | sed 's/T/ /; s/Z$//')"
  FQ -d postgres -c "drop database if exists run" -c "create database run template tmpl" >/dev/null || exit 2
  local expect=""; [ -n "${3:-}" ] && expect=$(mutate "$3")
  local URL="postgresql:///run?host=$ROOT/sock&port=$PORT" s c sf cf
  sudo -u postgres env DB="$URL" EXPECT_DOORS="${EXPECT_DOORS:-closed}" bash supabase/tests/staging_smoke.sh > "$ROOT/smoke.log" 2>&1; s=$?
  sudo -u postgres env DB="$URL" EXPECT_DOORS="${EXPECT_DOORS:-closed}" bash supabase/tests/staging_cancel.sh > "$ROOT/cancel.log" 2>&1; c=$?
  local a=0 af="" aok=""
  if [ "${CLOCK_API:-0}" = 1 ]; then api_up; api_run "$URL"; a=$?
    af=$(grep -E '^  FAIL' "$ROOT/api.log" | sed -E 's/^  FAIL  ([A-Za-z0-9]+).*/\1/' | tr '\n' ' '); aok=", api $(grep -cE '^  ok' "$ROOT/api.log")/$(grep -cE '^  (ok|FAIL)' "$ROOT/api.log")"
    grep -q '^checks: ' "$ROOT/api.log" || { a=1; af="$af(no result: $(tail -1 "$ROOT/api.log" | cut -c1-80))"; }
  fi
  sf=$(grep -E '^  FAIL' "$ROOT/smoke.log" | sed -E 's/^  FAIL  ([A-Za-z0-9]+).*/\1/' | tr '\n' ' ')
  cf=$(grep -E '^  FAIL' "$ROOT/cancel.log" | sed -E 's/^  FAIL  ([A-Za-z0-9]+).*/\1/' | tr '\n' ' ')
  local zone; zone=$(grep -m1 -oE 'zone [^,]*, now [0-9:]+ local' "$ROOT/smoke.log")
  local sok=$(grep -cE '^  ok' "$ROOT/smoke.log") cok=$(grep -cE '^  ok' "$ROOT/cancel.log")
  if [ -z "${3:-}" ]; then
    if [ $s = 0 ] && [ $c = 0 ] && [ $a = 0 ]; then echo "ok    $2 ($1): smoke $sok/$sok, cancel $cok/$cok$aok; $zone"
    else echo "FAIL  $2 ($1): smoke exit $s [$sf], cancel exit $c [$cf], api exit $a [$af]; $zone"; status=1; grep -E 'FAIL|Error' "$ROOT/api.log" 2>/dev/null | head -4 | sed 's/^/      /'; sed 's/^/      /' "$ROOT/smoke.log" | grep -E 'FAIL|ERROR' | head -5; sed 's/^/      /' "$ROOT/cancel.log" | grep -E 'FAIL|ERROR' | head -5; fi
  else
    # the mutant must be caught: every expected check id appears among the failures
    local all="$sf $cf $af" miss=""
    for id in $(echo "$expect" | tr '|' ' '); do echo " $all " | grep -q " $id" || miss="$miss $id"; done
    if [ -z "$miss" ] && { [ $s != 0 ] || [ $c != 0 ]; }; then echo "ok    MUTANT $3 caught at $2: failed [$all]"
    else echo "FAIL  MUTANT $3 NOT caught at $2 (expected $expect; failures [$all])"; status=1; fi
  fi
}

if [ -n "${MUTANT:-}" ]; then
  run_at 2026-12-11T21:59:00Z 23:59_Beirut "$MUTANT"
else
  while read -r inst label; do [ -n "$inst" ] && run_at "$inst" "$label"; done <<< "$INSTANTS"
fi
echo; [ $status = 0 ] && echo "CLOCK MATRIX: PASS" || echo "CLOCK MATRIX: FAIL"
exit $status
