#!/usr/bin/env bash
# WS7 (13 Dec): what revoking a session does to a desk member's calls in flight or right after. LOCAL ONLY, on a scratch
# copy of club090. The database authorizes every call from the token's claims (Supabase: a JWT stays valid until its
# expiry, 1 hour by default) and from the CURRENT membership and account state, read inside the call. It does not look
# the session up (only the push claim does: session_gone, badge_ws7.sh W4). So:
#   V1 a receptionist's session and refresh tokens deleted (sign-out everywhere): a desk write with the same token still
#      succeeds until the token expires (documented limit; the remedy is V2 or V3, which act at once)
#   V2 the receptionist's membership removed: the very next desk write and read are refused (forbidden / not found),
#      whatever the token
#   V3 a removal while the member's write is running waits for that write (0140: the membership row is held FOR SHARE
#      by the running write); the write is kept, the removal completes after it, and the next write is refused
#      (perm_races.sh proves both orders for every 0.9.0 write)
#   V4 the player's account closing: a booking by that account is refused at once (closed_account), whatever the token
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/session_revocation.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_sessrev
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; OWN=c9000000-0000-4000-8000-00000000a001
PL=c9000000-0000-4000-8000-00000000a006; SID=7c0e0000-0000-4000-8000-000000000001
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | tail -1; }
as() {  # <sub> <sql>: one call as that account, with a session id in its claims; the first ERROR word or the answer
  local o; o=$(mktemp); $PSQL -X -q -At -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false), set_config('request.jwt.claims', json_build_object('sub', '$1', 'role', 'authenticated', 'session_id', '$SID')::text, false)" -c "$2" > "$o" 2>&1; if grep -q '^ERROR:' "$o"; then sed -n 's/^ERROR:  \([a-z_]*\).*/\1/p' "$o" | head -1; else grep -v '^$' "$o" | tail -1; fi; rm -f "$o"; }
COURT=$(q "select id from courts where club_id = '$CED' and active order by sort limit 1")
slot() { echo "(((now() at time zone 'Asia/Beirut')::date + $1) + time '11:00') at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + $1) + time '12:00') at time zone 'Asia/Beirut'"; }
q "insert into auth.sessions (id, user_id) values ('$SID', '$REC')" >/dev/null 2>&1 || q "create table if not exists auth.sessions (id uuid primary key, user_id uuid)" >/dev/null
q "insert into auth.sessions (id, user_id) values ('$SID', '$REC') on conflict do nothing" >/dev/null
B0=$(as $REC "select booking_id from staff_book_req('$CED', '$COURT', $(slot 40), 'Sess Test', '+447700900555', gen_random_uuid())")
chk "V0 the receptionist books at the desk (session present)" "$([[ "$B0" =~ ^[0-9a-f-]{36}$ ]] && echo booked || echo "$B0")" booked
q "delete from auth.sessions where user_id = '$REC'" >/dev/null; q "delete from auth.refresh_tokens where user_id = '$REC'" >/dev/null 2>&1
B1=$(as $REC "select booking_id from staff_book_req('$CED', '$COURT', $(slot 41), 'Sess Test', '+447700900555', gen_random_uuid())")
chk "V1 session and refresh tokens deleted: the same token still books until it expires (documented limit; V2/V3 act at once)" "$([[ "$B1" =~ ^[0-9a-f-]{36}$ ]] && echo booked || echo "$B1")" booked
q "delete from club_staff where club_id = '$CED' and profile_id = '$REC'" >/dev/null
R2=$(as $REC "select booking_id from staff_book_req('$CED', '$COURT', $(slot 42), 'Sess Test', '+447700900555', gen_random_uuid())")
chk "V2a membership removed: the next desk write is refused" "$R2" forbidden
R2b=$(as $REC "select count(*) from club_customers('$CED', null, 50, 0)")
chk "V2b ...and the customer list is refused" "$([ "$R2b" = 0 ] || [[ "$R2b" =~ ^[a-z_]+$ ]] && echo refused || echo "$R2b rows")" refused
q "insert into club_staff (club_id, profile_id, role) values ('$CED', '$REC', 'receptionist')" >/dev/null
# V3 (the in-flight order perm_races.sh proves for every write, here once with the 0.8.0 desk write): the receptionist's
# booking is running (held up behind another session's lock on the court) when the owner removes them. The removal must
# WAIT for that write (the membership row is held FOR SHARE by the running write, 0140): the write is kept, and the
# removal completes after it. A write that starts after the removal is refused (V2).
( $PSQL -X -q -d $T -c "begin" -c "select id from courts where id = '$COURT' for update" -c "select pg_sleep(3)" -c "commit" >/dev/null 2>&1 & )
sleep 0.5
( as $REC "select booking_id from staff_book_req('$CED', '$COURT', $(slot 43), 'Sess Test', '+447700900555', gen_random_uuid())" > /tmp/sessrev_v3.out & )
sleep 0.8; t0=$(date +%s%N); q "delete from club_staff where club_id = '$CED' and profile_id = '$REC'" >/dev/null; waited=$(( ($(date +%s%N) - t0) / 1000000 ))
sleep 1
V3=$(cat /tmp/sessrev_v3.out); after=$(q "select count(*) from bookings where court_id = '$COURT' and start_at = (((now() at time zone 'Asia/Beirut')::date + 43) + time '11:00') at time zone 'Asia/Beirut' and status in ('confirmed', 'pending')")
chk "V3 a removal while the member's desk write is running waits for it (${waited} ms): the write is kept, then the removal completes" "$([[ "$V3" =~ ^[0-9a-f-]{36}$ ]] && echo kept || echo "$V3") $after $([ $waited -ge 1000 ] && echo waited || echo "did-not-wait")" "kept 1 waited"
R3=$(as $REC "select booking_id from staff_book_req('$CED', '$COURT', $(slot 45), 'Sess Test', '+447700900555', gen_random_uuid())")
chk "V3b ...and the member's next write after the removal is refused" "$R3" forbidden
q "update profiles set rules_accepted_at = coalesce(rules_accepted_at, now()) where id = '$PL'" >/dev/null
q "insert into account_deletions (subject_id, status, requested_via) values ('$PL', 'requested', 'app')" >/dev/null 2>&1 || q "select request_account_deletion('app')" >/dev/null
st=$(q "select status from account_deletions where subject_id = '$PL' order by requested_at desc limit 1")
# a free hour inside the player's booking window
FREE=$(q "select d || ' ' || h from generate_series(1, 6) d, generate_series(9, 20) h where not exists (select 1 from bookings b where b.court_id = '$COURT' and b.status in ('confirmed', 'pending') and b.period && tstzrange((((now() at time zone 'Asia/Beirut')::date + d) + make_time(h, 0, 0)) at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + d) + make_time(h + 1, 0, 0)) at time zone 'Asia/Beirut')) order by d, h limit 1")
set -- $FREE; ps="(((now() at time zone 'Asia/Beirut')::date + $1) + make_time($2, 0, 0)) at time zone 'Asia/Beirut', (((now() at time zone 'Asia/Beirut')::date + $1) + make_time($2 + 1, 0, 0)) at time zone 'Asia/Beirut'"
R4=$(as $PL "select reserve_quoted('$COURT', $ps, gen_random_uuid(), booking_quote('$COURT', $ps))")
chk "V4 the player's account is closing ($st): a booking by that account is refused at once (account_closed), whatever the token" "$R4" account_closed
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "SESSION REVOCATION: PASS" || echo "SESSION REVOCATION: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
