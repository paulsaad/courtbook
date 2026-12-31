#!/usr/bin/env bash
# C6: the club reads' speed, and proof that the set-based rewrite (draft 0142, 10 Dec) gives the SAME answers as the
# first version (taken from git: OLD_REF, default the commit before the rewrite). Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/perf.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090; T=club090_perf; OLD_REF=${OLD_REF:-d1644eb3}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
# the first version, renamed zz_old_* (its usage report calls its own court-days)
git show "$OLD_REF:supabase/drafts/0142_club_portal_reads.sql" \
  | awk '/^create or replace function club_court_days\(/,/^\$\$;/; /^create or replace function club_usage_report\(/,/^end \$\$;/' \
  | sed 's/function club_court_days(/function zz_old_club_court_days(/; s/from club_court_days(/from zz_old_club_court_days(/; s/function club_usage_report(/function zz_old_club_usage_report(/' \
  | $PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null || { echo "could not load the old version from $OLD_REF"; exit 2; }
$PSQL -X -q -d $T -c "grant execute on function zz_old_club_court_days(uuid, date, date), zz_old_club_usage_report(uuid, date, date, uuid, text) to authenticated" >/dev/null
MAN=c9000000-0000-4000-8000-00000000a002; CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002; NEW=c9000000-0000-4000-8000-0000000c0003
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$MAN';" -c "$1" 2>&1 | grep -v '^CONTEXT' | tail -1; }
# the platform admin passes every club's read gate (audited path): compares any club
adm() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = 'c9000000-0000-4000-8000-00000000a005';" -c "$1" 2>&1 | grep -v '^CONTEXT' | tail -1; }
su() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
D="(now() at time zone 'Asia/Beirut')::date"
PADEL1=$(su "select id from courts where club_id = '$CED' order by sort, name limit 1")
for args in "'$CED', $D, $D" "'$CED', $D - 6, $D" "'$CED', $D - 29, $D" "'$CED', $D - 92, $D" "'$CED', $D, $D + 6" \
            "'$CED', $D - 29, $D, '$PADEL1'" "'$CED', $D - 29, $D, null, 'tennis'" "'$CED', date '2026-10-20', date '2026-11-05'" \
            "'$TRI', $D - 29, $D + 6" "'$NEW', $D - 6, $D"; do
  chk "R same report as the first version: ($args)" "$(adm "select (club_usage_report($args) - 'v') = (zz_old_club_usage_report($args) - 'v')")" "t"
done
chk "R court-days: every row identical over 93 days (Cedars)" \
  "$(su "select count(*) from ((select * from club_court_days('$CED', $D - 92, $D) except all select * from zz_old_club_court_days('$CED', $D - 92, $D))
                               union all (select * from zz_old_club_court_days('$CED', $D - 92, $D) except all select * from club_court_days('$CED', $D - 92, $D))) z")" "0"
t() { { echo "set role authenticated; set request.jwt.claim.sub = '$MAN';"; echo '\timing on'; for i in 1 2 3; do echo "$1;"; done; } \
      | $PSQL -X -q -At -d $T 2>&1 | grep -oE '^Time: [0-9.]+' | awk '{s+=$2; n++} END {printf "%.0f", s/n}'; }
old=$(t "select zz_old_club_usage_report('$CED', $D - 92, $D) is not null"); new=$(t "select club_usage_report('$CED', $D - 92, $D) is not null")
echo "     93-day report: first version ${old} ms, now ${new} ms (average of 3)"
chk "P1 the 93-day report answers in under 2 s" "$([ "${new%.*}" -lt 2000 ] && echo yes || echo "no (${new} ms)")" "yes"
ov=$(t "select club_overview('$CED') is not null"); echo "     overview: ${ov} ms"
chk "P2 the overview answers in under 500 ms" "$([ "${ov%.*}" -lt 500 ] && echo yes || echo "no (${ov} ms)")" "yes"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "CLUB090 PERF: PASS" || { echo "CLUB090 PERF: FAIL"; exit 1; }
