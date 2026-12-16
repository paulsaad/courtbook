#!/usr/bin/env bash
# WS6 (overnight 16 Dec): the 0.9.0 club day at chosen instants (tz_ws6.sql), each in a throwaway PostgreSQL cluster whose
# clock IS that instant (libfaketime), on a copy of club090. LOCAL ONLY. Checks, for every instant:
#   Z1 the overview's day = the Beirut date        Z2 a payment made now is counted on the Beirut day, not the day before
#   Z3 the booking window is counted in Beirut days (the same pattern at every instant)
#   Z4 a slot that ended before now is refused     Z5 DST days have the same slots as an ordinary day; an hour is an hour
#   PSQL="sudo -u postgres psql" bash supabase/tests/clock/tz_ws6.sh
set -u
cd "$(dirname "$0")/../../.."
BIN=${PGBIN:-/usr/lib/postgresql/16/bin}; FT=${FAKETIME_LIB:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}; SRC=${SRC:-club090}
ROOT=$(mktemp -d /tmp/tzws6.XXXXXX); chmod 755 "$ROOT"; chown postgres "$ROOT"; PORT=${CLOCK_PORT:-5447}
stop() { sudo -u postgres "$BIN/pg_ctl" -D "$ROOT/data" -m fast stop >/dev/null 2>&1 || true; }
trap 'stop; rm -rf "$ROOT"' EXIT
sudo -u postgres "$BIN/initdb" -D "$ROOT/data" -A trust -U postgres >/dev/null || exit 2
mkdir -p "$ROOT/sock"; chown postgres "$ROOT/sock"
start_at() { stop; sudo -u postgres env LD_PRELOAD="$FT" FAKETIME="@$1" FAKETIME_DONT_RESET=1 "$BIN/pg_ctl" -D "$ROOT/data" -o "-p $PORT -k $ROOT/sock -c listen_addresses=''" -l "$ROOT/log" -w start >/dev/null || { tail -5 "$ROOT/log"; exit 2; }; }
FQ() { sudo -u postgres psql -h "$ROOT/sock" -p $PORT -X -q -At "$@"; }
start_at "$(date -u +'%Y-%m-%d %H:%M:%S')"
sudo -u postgres pg_dumpall --roles-only 2>/dev/null | grep -vE "ROLE postgres( |;)" | FQ -d postgres >/dev/null 2>&1
FQ -d postgres -c "create database tmpl" && sudo -u postgres pg_dump -d "$SRC" | FQ -d tmpl >/dev/null 2>"$ROOT/restore.err"
grep -q ERROR "$ROOT/restore.err" && { echo "restore errors:"; head -3 "$ROOT/restore.err"; }
fails=0; oks=0
check() { if [ "$2" = "$3" ]; then oks=$((oks+1)); echo "ok   $1"; else fails=$((fails+1)); echo "FAIL $1: got '$2', want '$3'"; fi; }
WINDOW_PATTERN=""
for I in ${INSTANTS:-2026-12-16T21:59:00Z 2026-12-16T22:01:00Z 2026-12-31T21:59:00Z 2026-12-31T22:01:00Z 2027-03-27T21:59:00Z 2027-03-27T22:01:00Z 2027-06-30T20:59:00Z 2027-06-30T21:01:00Z 2027-10-30T20:30:00Z 2027-10-30T21:30:00Z}; do
  start_at "$(date -u -d "$I" +'%Y-%m-%d %H:%M:%S')"
  FQ -d postgres -c "drop database if exists t" -c "create database t template tmpl" >/dev/null
  out=$(FQ -d t -f supabase/tests/clock/tz_ws6.sql 2>&1 | grep '|')
  v() { echo "$out" | grep "^$1|" | head -1 | cut -d'|' -f2-; }
  L=$(TZ=Asia/Beirut date -d "$I" +%F); Y=$(TZ=Asia/Beirut date -d "$I - 1 day" +%F)
  echo "== $I (Beirut $(TZ=Asia/Beirut date -d "$I" '+%F %H:%M %Z'); database says $(v now_utc) / $(v beirut_date), UTC+$(v beirut_offset))"
  check "Z0 the database clock is the instant" "$(v now_utc)" "$(date -u -d "$I" +%Y-%m-%dT%H:%M)"
  check "Z1 the overview's day is the Beirut date" "$(v Z1_overview_day)" "$L"
  check "Z2 the payment is recorded" "$(echo "$(v Z2_pay)" | grep -qE "^[0-9]+$" && echo yes || v Z2_pay)" "yes"
  check "Z2b counted on the Beirut day" "$(v Z2_today_delta)" "100"
  check "Z2c not on the day before" "$(v Z2_yesterday_delta)" "0"
  check "Z2d its ledger row's local day is the Beirut date" "$(v Z2_ledger_local_day)" "$L"
  check "Z3a nothing offered starts beyond now + the window (last offered $(v Z3b_last_offered_local) Beirut)" "$(v Z3a_offered_within_limit)" "within"
  check "Z3b the last offered slot is actually booked by a player (availability and reservation agree)" "$(v Z3b_last_offered_reservable)" "booked"
  check "Z4 a slot that ended before now is refused at the desk, as too old" "$(v Z4_past_walkin)" "ERR:walk_in_too_old"
  S=$(v Z5_hours); check "Z5 DST days have the same hours as the same weekday a week earlier ($S)" "$(echo "$S" | awk '{split($1,a,"/"); split($2,b,"/"); print (a[1]==a[2] && b[1]==b[2] && a[1]!="x") ? "same" : "different"}')" "same"
  check "Z5b the server's time-zone data knows 2027's spring-forward (one hour is one hour)" "$(v Z5_hour_on_dst_day)" "01:00:00"
done
echo "summary: $oks ok, $fails FAIL"
[ $fails = 0 ] && echo "TZ WS6: PASS" || { echo "TZ WS6: FAIL"; exit 1; }
