#!/usr/bin/env bash
# Draft 0167 (22 Dec): deleting the closed-test tester accounts, on club090 (s9) + 0154-0165 + the draft. Local only.
#   C1 nothing is eligible before the end is announced, or before day 60; the request is refused then
#   C2 only registered accounts are considered: an unregistered account is never listed, whatever its e-mail
#   C3 excluded with the reason: kept, admin, club staff, coach, activity at a real (non-fixture, non-demo) club
#   C4 the request needs the exact phrase; with it on day 60+, only the eligible accounts are closed (normal path),
#      the excluded and unregistered ones are untouched; a second request closes nothing more
#   C5 nothing of this is callable or readable by a signed-in account
#   PSQL="psql" bash supabase/tests/retention/closed_test_testers.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=ct_testers; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/097-retention/0167_closed_test_testers.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ctt.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ctt.err; exit 2; }
done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
mk() { db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), '$1', now()) returning id"; }
T1=$(mk t01@99tests.test); T2=$(mk t02@99tests.test); T3=$(mk t03@99tests.test); T4=$(mk t04@99tests.test); T5=$(mk t05@99tests.test); T6=$(mk t06@99tests.test)
U=$(mk unregistered@99tests.test)                                   # same domain, never registered
# a real club (not a fixture, not demo) with a court, and a test club (marked as the ct-094 fixture marks its clubs)
REAL=$(db "select c.id from clubs c where exists (select 1 from courts k where k.club_id = c.id) order by c.id limit 1")
db "update clubs set fixture_generation = null, is_demo = false where id = '$REAL'" >/dev/null   # club090's clubs are all demo
TESTCLUB=$(db "select c.id from clubs c where c.id <> '$REAL' order by c.id limit 1")
db "update clubs set fixture_generation = 'dfx-094-ct.1-g1' where id = '$TESTCLUB'" >/dev/null
COURT=$(db "select id from courts where club_id = '$REAL' limit 1")
for p in $T1 $T2 $T3 $T4 $T5 $T6; do db "select closed_test_register('$p', 'test')" >/dev/null; done
db "select closed_test_keep('$T2', 'became an ordinary user')" >/dev/null
db "update profiles set roles = array_append(roles, 'admin') where id = '$T3'" >/dev/null
db "insert into club_staff (club_id, profile_id, role) values ('$TESTCLUB', '$T4', 'receptionist')" >/dev/null
db "alter table bookings disable trigger user; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source)
    values ('$REAL', '$COURT', '$T5', now() - interval '10 days', now() - interval '10 days' + interval '1 hour', 'confirmed', 'app'); alter table bookings enable trigger user" >/dev/null \
  || echo "note: real-club booking seed: $(db "insert into bookings (club_id, player_id, start_at, end_at, status, source) values ('$REAL', '$T5', now(), now() + interval '1 hour', 'confirmed', 'app')")"

# ---- C1
P1=$(db "select coalesce(string_agg(reason, ',' order by profile_id) filter (where eligible), '') || '|' || count(*) filter (where reason = 'end_not_announced') from closed_test_deletion_preview()")
R1=$(db "select closed_test_request_deletions('delete the closed-test tester accounts')")
db "select closed_test_announce_end(now() - interval '59 days', 'test')" >/dev/null
P2=$(db "select count(*) filter (where eligible) || '|' || count(*) filter (where reason = 'before_day_60') from closed_test_deletion_preview()")
R2=$(db "select closed_test_request_deletions('delete the closed-test tester accounts')")
ok "C1 nothing eligible and the request refused before the end is announced and before day 60" \
   "$( [ "$P1" = "|2" ] && has "$R1" before_day_60 && [ "$P2" = "0|2" ] && has "$R2" before_day_60 && echo yes)" "$P1 | $R1 | $P2 | $R2"

# ---- C2, C3
db "select closed_test_announce_end(now() - interval '61 days', 'test')" >/dev/null
L=$(db "select string_agg(case profile_id when '$T1' then 'T1' when '$T2' then 'T2' when '$T3' then 'T3' when '$T4' then 'T4' when '$T5' then 'T5' when '$T6' then 'T6' else 'other' end || '=' || eligible || ':' || coalesce(reason, '-'), ' ' order by 1) from closed_test_deletion_preview()")
ok "C2 only registered accounts are listed (not the unregistered one with the same e-mail domain)" "$(echo "$L" | grep -qv other && [ "$(echo "$L" | wc -w)" = 6 ] && echo yes)" "$L"
ok "C3 excluded with the reason: kept, admin, club staff, activity at a real club; T1 and T6 eligible" \
   "$( [ "$L" = "T1=true:- T2=false:kept T3=false:admin T4=false:club_staff T5=false:activity_outside_test T6=true:-" ] && echo yes)" "$L"

# ---- C4
W=$(db "select closed_test_request_deletions('delete testers')")
R=$(db "select closed_test_request_deletions('delete the closed-test tester accounts')")
CL=$(db "select string_agg(case subject_id when '$T1' then 'T1' when '$T6' then 'T6' else 'other' end, ',' order by 1) from account_deletions")
R3=$(db "select closed_test_request_deletions('delete the closed-test tester accounts')")
ok "C4 the exact phrase is required; with it, only T1 and T6 are closed (normal path); a second request closes nothing" \
   "$(has "$W" authorization_required && has "$R" '"requested": 2' && [ "$CL" = "T1,T6" ] && has "$R3" '"requested": 0' && echo yes)" "$W | $R | $CL | $R3"

# ---- C5
as() { db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$T6', true); $1; commit" 2>&1; }
x=$(as "select * from closed_test_deletion_preview()"; as "select closed_test_request_deletions('delete the closed-test tester accounts')"; as "select count(*) from closed_test_testers"; as "select closed_test_announce_end(now(), 'me')")
ok "C5 nothing callable or readable by a signed-in account" "$( [ "$(echo "$x" | grep -c 'permission denied')" = 4 ] && echo yes)" "$x"
echo "closed-test testers: $pass passed, $fail failed"; [ $fail = 0 ]
