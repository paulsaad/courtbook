#!/usr/bin/env bash
# 0150 proposal (overnight 16 Dec, finding A-1): a platform admin's reads of booking notes and of the overview are
# recorded; members' are not; answers unchanged; only one line added to each function. LOCAL ONLY (scratch copy of club090).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/admin_read_audit.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=club090_admin_audit
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template ${SRC:-club090}" >/dev/null 2>&1 || { echo "needs club090"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
Q() { $PSQL -X -At -d $T "$@"; }
before_ov=$(Q -c "select md5(pg_get_functiondef('club_overview(uuid,date)'::regprocedure))"); before_bn=$(Q -c "select md5(pg_get_functiondef('booking_notes_list(uuid)'::regprocedure))")
D=$(mktemp -d); Q -c "select pg_get_functiondef('club_overview(uuid,date)'::regprocedure)" > $D/ov0.sql; Q -c "select pg_get_functiondef('booking_notes_list(uuid)'::regprocedure)" > $D/bn0.sql
# a note on a Cedars booking, written by its receptionist (before 0150, so the setup is the same either way)
B=$(Q -c "select id from bookings where club_id = 'c9000000-0000-4000-8000-0000000c0001' and status = 'confirmed' and start_at > now() order by start_at limit 1")
Q -q -c "begin; select set_config('request.jwt.claim.sub','c9000000-0000-4000-8000-00000000a003', true); set local role authenticated; select add_booking_note('$B', 'Audit note: side gate code 2290', gen_random_uuid()); commit;" >/dev/null
call() { Q -q -c "begin; select set_config('request.jwt.claim.sub','$1', true); set local role authenticated; $2; commit;" 2>&1 | tail -1; }
ans_before_admin=$(call c9000000-0000-4000-8000-00000000a005 "select md5(string_agg(body, '|')) from booking_notes_list('$B')")
$PSQL -X -q -v ON_ERROR_STOP=1 -d $T -1 -f supabase/migrations/0150_admin_read_audit.sql >/dev/null || { echo "0150 did not apply"; exit 1; }
fails=0; ok() { if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: got '$2' want '$3'"; fails=$((fails+1)); fi; }
n() { Q -c "select count(*) from admin_support_access where action = '$1'"; }
a0=$(n booking_notes_list); o0=$(n club_overview)
ans_admin=$(call c9000000-0000-4000-8000-00000000a005 "select md5(string_agg(body, '|')) from booking_notes_list('$B')")
ok "A1 the admin still reads the notes (D-A1 read-only): same answer" "$ans_admin" "$ans_before_admin"
ok "A2 ...and the read is recorded" "$(n booking_notes_list)" "$((a0+1))"
call c9000000-0000-4000-8000-00000000a005 "select club_overview('c9000000-0000-4000-8000-0000000c0001', null) is not null" >/dev/null
ok "A3 the admin's overview read is recorded" "$(n club_overview)" "$((o0+1))"
call c9000000-0000-4000-8000-00000000a003 "select count(*) from booking_notes_list('$B')" >/dev/null
call c9000000-0000-4000-8000-00000000a002 "select club_overview('c9000000-0000-4000-8000-0000000c0001', null) is not null" >/dev/null
ok "A4 a member's reads are not recorded as admin reads" "$(n booking_notes_list)/$(n club_overview)" "$((a0+1))/$((o0+1))"
ok "A5 an outsider is still refused" "$(Q -q -c "begin; select set_config('request.jwt.claim.sub','c9000000-0000-4000-8000-00000000a006', true); set local role authenticated; select count(*) from booking_notes_list('$B'); commit;" 2>&1 | grep -o forbidden | head -1)" "forbidden"
ok "A6 the recorded row names the admin, the club and the booking" "$(Q -c "select (admin_id = 'c9000000-0000-4000-8000-00000000a005' and club_id = 'c9000000-0000-4000-8000-0000000c0001' and booking_id = '$B')::text from admin_support_access where action = 'booking_notes_list' order by id desc limit 1")" "true"
Q -c "select pg_get_functiondef('club_overview(uuid,date)'::regprocedure)" > $D/ov1.sql; Q -c "select pg_get_functiondef('booking_notes_list(uuid)'::regprocedure)" > $D/bn1.sql
ok "A7 club_overview: exactly one line added (and STABLE → VOLATILE)" "$(diff $D/ov0.sql $D/ov1.sql | grep -c '^[<>]')" "3"
ok "A8 booking_notes_list: exactly one line added (and STABLE → VOLATILE)" "$(diff $D/bn0.sql $D/bn1.sql | grep -c '^[<>]')" "3"
ok "A9 grants unchanged" "$(Q -c "select has_function_privilege('authenticated','club_overview(uuid,date)','execute')::text || has_function_privilege('anon','club_overview(uuid,date)','execute')::text || has_function_privilege('authenticated','booking_notes_list(uuid)','execute')::text || has_function_privilege('anon','booking_notes_list(uuid)','execute')::text")" "truefalsetruefalse"
echo "summary: fails=$fails"; [ $fails = 0 ] && echo "ADMIN READ AUDIT: PASS" || { echo "ADMIN READ AUDIT: FAIL"; exit 1; }
