#!/usr/bin/env bash
# WS7 rehearsal (Main, 16 Dec): the staging demo-club coordinate change and its rollback, exactly as written in
# docs/release/090-staging/DEMO-CLUB-LOCATION.md, on a LOCAL scratch copy of courtbook_test (never staging).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/ws7_coordinates_rehearsal.sh
set -u
PSQL=${PSQL:-psql}; T=ws7_rehearsal
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-courtbook_test}" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
SET="update clubs set lat = 34.255300, lng = 35.658600 where slug = 'batroun' and is_demo and lat is null and lng is null returning slug, lat, lng;"
UNDO="update clubs set lat = null, lng = null where slug = 'batroun' and is_demo and lat = 34.255300 and lng = 35.658600 returning slug;"
VERIFY="select slug, lat, lng, active, is_demo from clubs where slug = 'batroun';"
# staging today: the demo club has no point (W7-1); the local fixture may have one, so start from staging's state
db "update clubs set lat = null, lng = null where slug = 'batroun'" >/dev/null
if [ "$(db "select to_regclass('staging_meta.applied') is not null")" = t ]; then APPLIED0=$(db "select md5(string_agg(name, ',' order by name)) from staging_meta.applied"); else APPLIED0="no staging_meta"; fi
OTHERS0=$(db "select md5(string_agg(slug || coalesce(lat::text, '-') || coalesce(lng::text, '-'), ',' order by slug)) from clubs where slug <> 'batroun'")

R=$(db "$SET")
ok "A1 the change sets exactly one row: batroun | 34.255300 | 35.658600" "$( [ "$R" = "batroun|34.255300|35.658600" ] && echo yes)" "$R"
R=$(db "$VERIFY")
ok "A2 verification shows the point, published demo club" "$( [ "$R" = "batroun|34.255300|35.658600|t|t" ] && echo yes)" "$R"
R=$(db "$SET")
ok "A3 run twice: the second time changes nothing (0 rows: the guard sees a point already set)" "$( [ -z "$R" ] && echo yes)" "$R"
R=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from clubs where slug = 'batroun' and lat is not null and active")
ok "A4 a signed-out visitor reads the point (the map's read)" "$( [ "$R" = 1 ] && echo yes)" "$R"
ok "A5 no other club changed" "$( [ "$(db "select md5(string_agg(slug || coalesce(lat::text, '-') || coalesce(lng::text, '-'), ',' order by slug)) from clubs where slug <> 'batroun'")" = "$OTHERS0" ] && echo yes)" "changed"
if [ "$APPLIED0" = "no staging_meta" ]; then
  echo "n/a  A6 no staging_meta schema in this local copy: the untouched-record argument is by construction (an UPDATE of clubs only)"
else
  ok "A6 the applied-migration record is untouched (the stage attestation reads it)" "$( [ "$(db "select md5(string_agg(name, ',' order by name)) from staging_meta.applied")" = "$APPLIED0" ] && echo yes)" "changed"
fi
# the rollback only undoes exactly this value
db "update clubs set lng = 35.658601 where slug = 'batroun'" >/dev/null
R=$(db "$UNDO")
ok "U1 the rollback refuses to touch a point that is not exactly the one set (0 rows)" "$( [ -z "$R" ] && echo yes)" "$R"
db "update clubs set lng = 35.658600 where slug = 'batroun'" >/dev/null
R=$(db "$UNDO")
ok "U2 the rollback clears exactly the point set (1 row)" "$( [ "$R" = batroun ] && echo yes)" "$R"
R=$(db "$VERIFY")
ok "U3 back to staging's state: no point" "$( [ "$R" = "batroun|||t|t" ] && echo yes)" "$R"
R=$(db "update clubs set lat = 34.255300 where slug = 'batroun' returning slug")
ok "G1 one coordinate without the other is refused (clubs_map_point_pair)" "$(echo "$R" | grep -q clubs_map_point_pair && echo yes)" "$R"
echo "summary: $pass PASS, $fail FAIL"
[ $fail -eq 0 ] && echo "WS7 REHEARSAL: PASS" || { echo "WS7 REHEARSAL: FAIL"; exit 1; }
