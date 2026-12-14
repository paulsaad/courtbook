#!/usr/bin/env bash
# WS6 (overnight 7→8 Dec): runs the time-sensitive unit and component tests with the PROCESS CLOCK moved (libfaketime,
# '@' = the clock starts there and keeps running) and the DEVICE TIME ZONE changed (TZ), so a test or a piece of app
# code that silently depends on "now" being a particular hour, date or zone fails here. LOCAL ONLY; nothing external.
#   bash e2e/time/clock-matrix.sh [quick|summer]          (from mobile/; needs faketime: apt-get install faketime)
# Rows: Beirut-local times on an ordinary day (00:00 06:00 12:00 20:00 21:00 23:00 23:30 23:59), month end, year end,
# Lebanon's DST start (last Sunday of March, 00:00 → 01:00) and end (last Sunday of October), each in the phone zones
# Asia/Beirut, Europe/Stockholm, UTC and America/New_York (a player abroad: the club's Beirut schedule must not move).
set -u
cd "$(dirname "$0")/../.."
command -v faketime >/dev/null || { echo "faketime not installed"; exit 2; }
files=$(grep -rlE "Date\.now\(\)|new Date\(|Asia/Beirut|setSystemTime|formatInTimeZone|cutoff|hold_expires|holdLeft|weekGroups|dateLeftWindow|days\(" __tests__ | sort)
n=$(echo "$files" | wc -l)
out=e2e/journeys/out/clock-matrix; mkdir -p "$out"; : > "$out/summary.txt"
# Beirut is UTC+2 in winter, UTC+3 in summer: the faketime values below are UTC instants for the named Beirut time.
rows=(
  "ordinary 00:00|2026-12-08 22:00:00" "ordinary 06:00|2026-12-09 04:00:00" "ordinary 12:00|2026-12-09 10:00:00"
  "ordinary 20:00|2026-12-09 18:00:00" "ordinary 21:00|2026-12-09 19:00:00" "ordinary 23:00|2026-12-09 21:00:00"
  "ordinary 23:30|2026-12-09 21:30:00" "ordinary 23:59|2026-12-09 21:59:00"
  "month end 23:30 (31 Jan)|2027-01-31 21:30:00" "year end 23:59 (31 Dec)|2026-12-31 21:59:00"
  "DST start eve 23:30 (27 Mar 2027)|2027-03-27 21:30:00" "DST start 01:30 (28 Mar 2027)|2027-03-27 22:30:00"
  "DST end 00:30 (31 Oct 2027)|2027-10-30 21:30:00"
  "summer 23:30 (15 Jul 2027)|2027-07-15 20:30:00" "summer 00:30 (16 Jul 2027)|2027-07-15 21:30:00"
  "summer month end 23:30 (31 Jul 2027)|2027-07-31 20:30:00")   # 14 Dec (T2): summer is UTC+3; 21:00-22:00Z is already the next Beirut day
zones=("Asia/Beirut" "Europe/Stockholm" "UTC" "America/New_York")
[ "${1:-}" = summer ] && { rows=("${rows[13]}" "${rows[14]}" "${rows[15]}"); zones=("Asia/Beirut" "UTC" "Europe/Stockholm"); }
[ "${1:-}" = quick ] && { rows=("${rows[4]}" "${rows[6]}" "${rows[9]}"); zones=("Asia/Beirut" "Europe/Stockholm"); }
bad=0
for r in "${rows[@]}"; do label=${r%%|*}; at=${r#*|}
  for z in "${zones[@]}"; do
    tag=$(echo "$label-$z" | tr ' /():' '_____')
    # a relative offset (seconds from now): independent of the zone faketime would otherwise read "@date" in
    off=$(python3 -c "import datetime,time,sys; t=datetime.datetime.strptime(sys.argv[1],'%Y-%m-%d %H:%M:%S').replace(tzinfo=datetime.timezone.utc).timestamp(); print(int(t-time.time()))" "$at")
    FAKETIME_NO_CACHE=1 TZ=$z faketime -f "+${off}s" npx jest --forceExit --silent $files >"$out/$tag.log" 2>&1
    res=$(grep -E "^Tests:" "$out/$tag.log" | tail -1)
    fails=$(grep -E "^\s+● .* › " "$out/$tag.log" | sed -E 's/^\s+● //' | sort -u | head -8 | tr '\n' ';')
    printf '%-38s %-18s %s %s\n' "$label" "$z" "${res:-NO RESULT}" "$fails" | tee -a "$out/summary.txt"
    echo "$res" | grep -q "failed" && bad=1
    [ -z "$res" ] && bad=1
  done
done
echo "files: $n time-sensitive test files"; exit $bad
