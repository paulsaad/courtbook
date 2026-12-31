#!/usr/bin/env bash
# WS3 (10 Dec night), finding O1: the overview and the usage report must follow the opening hours of draft 0143
# (several intervals a day, date closures), not only the club's single open/close pair. Every figure below is worked
# out by hand from the hours set here. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/overview_hours.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_ovh
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
COURTS=$(q "select count(*) from courts where club_id = '$CED' and active")
TODAY=$(q "select (now() at time zone 'Asia/Beirut')::date")
D1=$(q "select ('$TODAY'::date + 50)::text"); D2=$(q "select ('$TODAY'::date + 51)::text")
hours() { as $MAN "select count(*) from club_set_hours('$CED', null, '$1'::jsonb, false, (select count(*)::int from club_set_hours('$CED', null, '$1'::jsonb, true, 0)))"; }
ov() { as $OWN "select $2 from club_overview('$CED', '$1') o"; }
blocked() { q "select coalesce(sum(extract(epoch from (least(b.end_at, ('$1'::date + time '$3') at time zone 'Asia/Beirut') - greatest(b.start_at, ('$1'::date + time '$2') at time zone 'Asia/Beirut'))) / 60), 0)::int
                 from blocks b join courts k on k.id = b.court_id where k.club_id = '$CED' and k.active
                  and b.start_at < ('$1'::date + time '$3') at time zone 'Asia/Beirut' and b.end_at > ('$1'::date + time '$2') at time zone 'Asia/Beirut'"; }

echo "== a whole day closed (today: a holiday decided this morning)"
before=$(ov "$TODAY" "(o->'today'->>'confirmed')")
hours "[{\"date\": \"$TODAY\", \"closed\": true, \"note\": \"holiday\"}]" >/dev/null
chk "O1 closed today: the overview says closed now" "$(ov "$TODAY" "(o->>'is_open_now')")" "false"
chk "O1b closed today: no minute is available (occupancy over 0 available minutes: ratio null)" "$(ov "$TODAY" "(o->'occupancy_today'->>'available_min')::numeric::int || '|' || coalesce(o->'occupancy_today'->>'ratio', 'null')")" "0|null"
chk "O1c the day's bookings are still counted (kept, never cancelled by the hours)" "$(ov "$TODAY" "(o->'today'->>'confirmed')")" "$before"

echo "== a split day (07:00–13:00 and 16:00–23:00) on $D1"
hours "[{\"date\": \"$D1\", \"intervals\": [{\"open\": \"07:00\", \"close\": \"13:00\"}, {\"open\": \"16:00\", \"close\": \"23:00\"}]}]" >/dev/null
B1=$(blocked "$D1" 07:00 13:00); B2=$(blocked "$D1" 16:00 23:00)
chk "O2 split day: available = courts × (6 h + 7 h) minus the blocks inside those hours" \
  "$(ov "$D1" "(o->'occupancy_today'->>'available_min')::numeric::int")" "$(( COURTS * 780 - B1 - B2 ))"
chk "O2b the usage report agrees for that day (available minutes)" \
  "$(as $MAN "select (r->'totals'->>'available_min')::numeric::int from club_usage_report('$CED', '$D1', '$D1') r")" "$(( COURTS * 780 - B1 - B2 ))"
chk "O2c the usage report's 14:00 hour on that day: nothing available (closed between 13:00 and 16:00: the hour is not listed, or 0)" \
  "$(as $MAN "select coalesce(sum((h->>'available_min')::numeric), 0)::int from club_usage_report('$CED', '$D1', '$D1') r, jsonb_array_elements(r->'hours') h where (h->>'hour')::int = 14")" "0"

echo "== an evening closed on $D2 with its bookings acknowledged (kept)"
kept=$(q "select count(*) from bookings where club_id = '$CED' and status in ('confirmed', 'no_show') and (start_at at time zone 'Asia/Beirut')::date = '$D2'")
hours "[{\"date\": \"$D2\", \"intervals\": [{\"open\": \"07:00\", \"close\": \"18:00\"}]}]" >/dev/null
chk "O3 every booking of the day is still counted in the overview, outside the new hours or not" "$(ov "$D2" "(o->'today'->>'confirmed')")" "$kept"
chk "O3b ...and in the usage report's bookings for that day" "$(as $MAN "select (r->'totals'->>'bookings') from club_usage_report('$CED', '$D2', '$D2') r")" "$kept"

echo "== a club without any schedule is unchanged (Tripoli: the single pair)"
TRI=c9000000-0000-4000-8000-0000000c0002
TO=$(q "select (extract(epoch from (close_time - open_time)) / 60)::int from clubs where id = '$TRI'")
TC=$(q "select count(*) from courts where club_id = '$TRI' and active")
TB=$(q "select coalesce(sum(extract(epoch from (least(b.end_at, ('$D1'::date + c.close_time) at time zone c.timezone) - greatest(b.start_at, ('$D1'::date + c.open_time) at time zone c.timezone))) / 60), 0)::int
          from blocks b join courts k on k.id = b.court_id join clubs c on c.id = k.club_id where k.club_id = '$TRI' and k.active
           and b.start_at < ('$D1'::date + c.close_time) at time zone c.timezone and b.end_at > ('$D1'::date + c.open_time) at time zone c.timezone")
chk "O4 Tripoli on $D1: available = courts × its single open–close span minus blocks" \
  "$(q "select coalesce(sum(open_min - closed_min), 0)::int from club_court_days('$TRI', '$D1', '$D1')")" "$(( TC * TO - TB ))"

echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "OVERVIEW HOURS: PASS" || echo "OVERVIEW HOURS: FAIL"
[ $fails = 0 ]
