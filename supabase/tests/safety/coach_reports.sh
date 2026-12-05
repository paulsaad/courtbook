#!/usr/bin/env bash
# Coach reports draft (supabase/drafts/coach_reports.sql) on a scratch copy of courtbook_test. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/safety/coach_reports.sh
#   WITHOUT_DRAFT=1 ...   negative control: a coach cannot be reported today
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_coach_reports; DRAFT=supabase/drafts/coach_reports.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_coach_reports" >/dev/null 2>&1' EXIT
[ -n "${WITHOUT_DRAFT:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -f $DRAFT >/dev/null 2>&1 || { echo "the draft does not apply"; exit 2; }
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
COACH_P=11111111-1111-1111-1111-111111111111; R1=22222222-2222-2222-2222-222222222222; R2=55555555-5555-4555-8555-555555555555
C=$(q "select id from coaches where profile_id = '$COACH_P'")
echo "$C" | grep -qE '^[0-9a-f-]{36}$' || { echo "fixture: no coach"; exit 2; }
q "delete from notifications; delete from reports" >/dev/null
status=0; n=0
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q -- "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
admins=$(q "select count(*) from profiles where 'admin' = any (roles) and id <> '$COACH_P'")

r=$(as $R1 "select report_content('coach', '$C', 'inappropriate', 'asked for money upfront')")
expect "K1 a player reports a coach without having shared a game" "$(q "select count(*) from reports where target_kind = 'coach' and target_key = '$C'")" "1"
expect "K1b the report names the coach's account, so the existing admin actions apply" "$(q "select profile_id from reports where target_kind = 'coach'")" "$COACH_P"
has "K1c the admin list shows it with the coach's name" "$(as 33333333-3333-3333-3333-333333333333 "select target_kind || '|' || coalesce(reported_name, '') from admin_reports('open')")" "^coach|"
expect "K2 every admin is told once (Activity)" "$(q "select count(*) from notifications where kind = 'coach_reported'")" "$admins"
as $R2 "select report_content('coach', '$C', 'spam', null)" >/dev/null
expect "K3 a second ordinary report while unread: no second notice" "$(q "select count(*) from notifications where kind = 'coach_reported'")" "$admins"
q "delete from reports where reporter_id = '$R2'" >/dev/null
as $R2 "select report_content('coach', '$C', 'danger', 'unsafe behaviour at a session')" >/dev/null
expect "K4 a safety concern ('danger') always notifies, even with one unread" "$(q "select count(*) from notifications where kind = 'coach_reported' and body like '%safety concern%'")" "$admins"
expect "K4b the notice names nobody" "$(q "select count(*) from notifications where kind = 'coach_reported' and body !~ '^A coach was reported'")" "0"
as $R1 "select report_content('coach', '$C', 'inappropriate', 'again')" >/dev/null
expect "K5 the same reporter again while open: one report (existing rule)" "$(q "select count(*) from reports where reporter_id = '$R1' and target_kind = 'coach'")" "1"
has "K6 a coach cannot report their own listing" "$(as $COACH_P "select report_content('coach', '$C', 'spam', null)")" "bad_target"
has "K7 an unknown coach id" "$(as $R1 "select report_content('coach', gen_random_uuid(), 'spam', null)")" "not_found"
has "K8 signed out" "$($PSQL -d $T -X -q -At -c "set role anon" -c "select report_content('coach', '$C', 'spam', null)" 2>&1)" "permission denied\|not_authenticated"
has "K9 a bad reason is still refused" "$(as $R1 "select report_content('coach', '$C', 'whatever', null)")" "bad_reason"
expect "K10 a player cannot read reports" "$(as $R1 "select count(*) from reports" 2>&1 | grep -c 'permission denied\|^0$')" "1"
has "K11 the other kinds still work as before (a game report)" "$(as $R1 "select report_content('game', gen_random_uuid(), 'spam', null)")" "not_found"
[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"; exit $status
