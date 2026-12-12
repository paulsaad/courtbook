#!/usr/bin/env bash
# WS5 (review of #435, round 2): 0144 is strict. LOCAL ONLY; scratch copies of club090 (built WITHOUT 0144, build.sh).
#   H1 at the final stage (after 0153) 0144 applies, and its closing check passes; applied again: still passes
#   H2 at an intermediate stage (before 0151, which defines phone_digits): it FAILS, nothing of it kept (no skip, no pass)
#   H3 an unintended grant (a helper of 0141 made executable by authenticated): it FAILS and names the function
#   H4 an expected helper missing: it FAILS and names it          H5 a reviewed client function missing: it FAILS
#   PSQL="sudo -u postgres psql" bash supabase/tests/privileges/helper_grants_strict.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; F=supabase/drafts/0144_internal_helper_grants.sql
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
fresh() { $PSQL -X -q -d postgres -c "drop database if exists $1" -c "create database $1 template $2" >/dev/null 2>&1; }
apply() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $1 -1 -f $F 2>&1 | grep -E 'ERROR' | sed 's/^.*ERROR:  //' | cut -c1-140; }
granted() { $PSQL -X -At -d $1 -c "select has_function_privilege('authenticated', 'unread_conversation_count()', 'execute')"; }
trap 'for d in hs_final hs_mid hs_grant hs_missing hs_kept; do $PSQL -X -q -d postgres -c "drop database if exists $d" >/dev/null 2>&1; done' EXIT
[ "$($PSQL -X -At -d $SRC -c "select has_function_privilege('authenticated', 'unread_conversation_count()', 'execute')")" = t ] || { echo "needs $SRC built without 0144"; exit 2; }
fresh hs_final $SRC
chk "H1 at the final stage: applies with no error; the helpers are closed; applied again: still no error" "$(apply hs_final)|$(granted hs_final)|$(apply hs_final)" "|f|"
# an intermediate stage: club090 up to 0150 + 0145–0149 (DRAFT_UNTIL=0150 keeps 0151–0153 out)
$PSQL -X -q -d postgres -c "drop database if exists club090_hsmid" >/dev/null 2>&1
PSQL="$PSQL" DRAFT_UNTIL=0150 bash supabase/tests/club090/build.sh club090_hsmid >/dev/null 2>&1 || { echo "SETUP: intermediate build failed"; exit 2; }
fresh hs_mid club090_hsmid; $PSQL -X -q -d postgres -c "drop database if exists club090_hsmid" >/dev/null 2>&1
R=$(apply hs_mid)
chk "H2 at an intermediate stage (before 0151): FAILS on the first helper that does not exist yet; nothing of 0144 kept" "$(echo "$R" | grep -c 'does not exist')|$(granted hs_mid)" "1|t"
fresh hs_grant $SRC; $PSQL -X -q -d hs_grant -c "grant execute on function club_money_day_visible(uuid, date) to authenticated" >/dev/null
chk "H3 an unintended grant (club_money_day_visible to authenticated): FAILS and names it; nothing kept" \
  "$(apply hs_grant | grep -o 'reviewed list does not have: club_money_day_visible(uuid,date)')|$(granted hs_grant)" "reviewed list does not have: club_money_day_visible(uuid,date)|t"
fresh hs_missing $SRC; $PSQL -X -q -d hs_missing -c "drop function unread_conversation_count()" >/dev/null
chk "H4 an expected helper missing: FAILS (the revoke itself refuses)" "$(apply hs_missing | grep -c 'unread_conversation_count() does not exist')" "1"
fresh hs_kept $SRC; $PSQL -X -q -d hs_kept -c "drop function club_removal_requests(uuid)" >/dev/null
chk "H5 a reviewed client function missing: FAILS and names it" "$(apply hs_kept | grep -o 'reviewed client functions missing: club_removal_requests(uuid)')" "reviewed client functions missing: club_removal_requests(uuid)"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "HELPER GRANTS STRICT: PASS" || echo "HELPER GRANTS STRICT: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
