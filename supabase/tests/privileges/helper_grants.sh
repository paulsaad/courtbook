#!/usr/bin/env bash
# Draft 0144 (internal helper grants) on a scratch copy of club090 — LOCAL ONLY, nothing applied anywhere else.
#   PSQL="sudo -u postgres psql" bash supabase/tests/privileges/helper_grants.sh
# Proves, for every function the draft revokes: anon, a player, staff of an unrelated club and staff of the club itself
# all get "permission denied" calling it directly; service_role still may. For every function it keeps: the grants are
# exactly as before (nothing else touched). CONTROL=nodraft runs the same checks without the draft: the direct calls
# must then NOT be refused (so the refusals above come from the draft, not from the test).
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_helpers
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (club090/build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
LIST=$(HELPER_DB=$SRC python3 supabase/tests/privileges/helper_grants.py list) || { echo "SETUP: inventory failed"; exit 2; }
COUNT=$(echo "$LIST" | grep -c .)
GRANTS0=$(q "select md5(string_agg(p.oid::regprocedure::text || ':' || coalesce(array_to_string(p.proacl, ' '), '-'), ',' order by p.oid::regprocedure::text))
               from pg_proc p where p.pronamespace = 'public'::regnamespace and p.oid::regprocedure::text <> all (string_to_array('$(echo "$LIST" | paste -sd'#')', '#'))")
if [ "${CONTROL:-}" != nodraft ]; then
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/0144_internal_helper_grants.sql >/dev/null 2>&1 || { echo "SETUP: the draft does not apply"; exit 2; }
fi
CED=c9000000-0000-4000-8000-0000000c0001
PLY=c9000000-0000-4000-8000-00000000a006; OTH=c9000000-0000-4000-8000-00000000a004; REC=c9000000-0000-4000-8000-00000000a003; OWN=c9000000-0000-4000-8000-00000000a001
# a direct call with null arguments of the right types: the EXECUTE check comes before anything runs
call() {  # role sub signature
  local sig=$3 name args
  name=${sig%%(*}; args=${sig#*(}; args=${args%)}
  local nulls=""; [ -n "$args" ] && nulls=$(python3 -c 'import sys,re
a=sys.argv[1]; parts=[]; d=0; cur=""
for ch in a:
    if ch=="(": d+=1
    if ch==")": d-=1
    if ch=="," and d==0: parts.append(cur); cur=""
    else: cur+=ch
parts.append(cur)
# (11 Dec) a STRICT function called with nulls is folded to null by the planner before any permission check: give the
# simple types a value so the call really reaches the function (phone_digits, phone_query were "allowed" that way)
sample={"text": "'1'", "integer": "1", "numeric": "1", "boolean": "true"}
print(", ".join(sample.get(p.strip(), "null") + "::" + p.strip() for p in parts))' "$args")
  local pre="set role $1;"; [ -n "$2" ] && pre="$pre set request.jwt.claim.sub = '$2';"
  $PSQL -X -q -At -d $T -c "$pre" -c "select $name($nulls)" 2>&1 | grep -q "permission denied for function" && echo denied || echo allowed
}
echo "== $COUNT functions revoked by the draft$([ "${CONTROL:-}" = nodraft ] && echo ' (CONTROL nodraft: NOT applied)')"
want=denied; [ "${CONTROL:-}" = nodraft ] && want=allowed
bad=""
while read -r sig; do
  [ -z "$sig" ] && continue
  r="$(call authenticated $PLY "$sig") $(call authenticated $OTH "$sig") $(call authenticated $REC "$sig") $(call authenticated $OWN "$sig")"
  # anon: only where anon had it before (checked against the catalogue of the untouched copy below), else denied anyway
  a=$(call anon "" "$sig"); aw=$want
  # without the draft, anon is refused where it never had the grant: expect what the catalogue says
  [ "${CONTROL:-}" = nodraft ] && { [ "$(q "select has_function_privilege('anon', '$sig'::regprocedure, 'execute')")" = t ] && aw=allowed || aw=denied; }
  [ "$r $a" = "$want $want $want $want $aw" ] || bad="$bad [$sig: $r anon $a]"
done <<< "$LIST"
chk "H1 every revoked helper called directly by a player, another club's staff, this club's receptionist and owner, and anon: $want" "${bad:-none}" "none"
if [ "${CONTROL:-}" != nodraft ]; then
  chk "H2 service_role may still execute every one of them" \
    "$(q "select count(*) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.oid::regprocedure::text = any (string_to_array('$(echo "$LIST" | paste -sd'#')', '#')) and not has_function_privilege('service_role', p.oid, 'execute')")" "0"
  chk "H3 no other function's grants changed" \
    "$(q "select md5(string_agg(p.oid::regprocedure::text || ':' || coalesce(array_to_string(p.proacl, ' '), '-'), ',' order by p.oid::regprocedure::text))
          from pg_proc p where p.pronamespace = 'public'::regnamespace and p.oid::regprocedure::text <> all (string_to_array('$(echo "$LIST" | paste -sd'#')', '#'))")" "$GRANTS0"
  # the legitimate callers still work through their definer functions: the desk, the money, the roles
  chk "H5 the desk still works through its functions (overview, calendar read) as a receptionist" \
    "$($PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$REC';" -c "select (club_overview('$CED')->>'courts_active')::int > 0" -c "select count(*) >= 0 from desk_bookings('$CED', now(), now() + interval '1 day')" 2>&1 | paste -sd' ')" "t t"
fi
echo
echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "HELPER GRANTS: PASS" || echo "HELPER GRANTS: FAIL"
[ $fails = 0 ]
