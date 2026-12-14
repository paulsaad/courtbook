#!/usr/bin/env bash
# WS7/WS8 (15 Dec): who may close and reopen a court, at the database (the website and the app both write here).
# Paul's decision F1 (14 Dec): owner, manager and receptionist may close and reopen; players, revoked staff and other
# clubs may not; weekly (recurring) closures stay manager and up; a refused removal deletes nothing and is detectable
# (the deleted row is returned only when the delete happened). Scratch copy of club090 (build.sh, final stage). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/closure_permissions_ws7.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_closure_t
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1; }
. supabase/tests/lib/mutate.sh
# CONTROL=recdelete: the blocks delete rule raised to manager → C2 (reception reopens) must fail
[ "${CONTROL:-}" = recdelete ] && mutate_sql $T recdelete "alter policy \"blocks: staff delete\" on blocks using (club_rank_may_change(club_id, 2))" "select pg_get_expr(polqual, polrelid) like '%, 2)%' from pg_policy where polname = 'blocks: staff delete'"
# CONTROL=anyone: the delete AND read rules opened to every signed-in user → C5/C6/C6b must fail. (Opening the delete
# rule alone is not caught, and correctly so: a delete that names a column also needs the row to pass the read rule,
# so the read rule is the second lock. Found while writing this suite: either rule alone keeps a player out.)
[ "${CONTROL:-}" = anyone ] && mutate_sql $T anyone "alter policy \"blocks: staff delete\" on blocks using (true); alter policy \"blocks: staff read\" on blocks using (true)" "select bool_and(pg_get_expr(polqual, polrelid) = 'true') from pg_policy where polname in ('blocks: staff delete', 'blocks: staff read')"
# CONTROL=series1: weekly closures opened to reception → C8 must fail
[ "${CONTROL:-}" = series1 ] && mutate_fn $T staff_block_series 'perform require_club_rank(p_club, 2);' 'perform require_club_rank(p_club, 1);'
mutation_required
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
CED=c9000000-0000-4000-8000-0000000c0001; SQ=c9000000-0000-4000-8000-00000000d107; P4=c9000000-0000-4000-8000-00000000d104
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004
PL=$(q "select p.id from profiles p where not exists (select 1 from club_staff s where s.profile_id = p.id) and exists (select 1 from bookings b where b.player_id = p.id) limit 1")
[ -n "$PL" ] || { echo "SETUP: no player"; exit 2; }
D=$(q "select ((now() at time zone 'Asia/Beirut')::date + 25)::text")
at() { echo "('$D $1'::timestamp at time zone 'Asia/Beirut')"; }
# nothing on Squash that day, so every step below is about permission, not overlap
q "delete from bookings where court_id = '$SQ' and start_at::date between '$D'::date - 1 and '$D'::date + 1" >/dev/null
q "set session_replication_role = replica; delete from blocks where court_id in ('$SQ', '$P4') and start_at::date between '$D'::date - 1 and '$D'::date + 1" >/dev/null
close_() { as "$1" "select staff_block('$CED', '$SQ', $(at "$2"), $(at "$3"), 'WS7 $1')"; }
reopen() { as "$1" "with d as (delete from blocks where id = '$2' returning id) select count(*) from d"; }
exists_() { q "select count(*) from blocks where id = '$1'"; }

echo "== closing and reopening: owner, manager, receptionist"
for who in OWN:$OWN:08 MAN:$MAN:10 REC:$REC:12; do
  IFS=: read -r name id h <<< "$who"
  B=$(close_ "$id" "$h:00" "$h:30"); B=${B%% *}
  chk "C1 $name closes a court (staff_block answers the block)" "$(exists_ "$B")" "1"
  chk "C2 $name reopens it: the delete returns the row, the block is gone" "$(reopen "$id" "$B") $(exists_ "$B")" "1 0"
done

echo "== never anyone else; a refused removal deletes nothing and returns no row"
B=$(close_ $MAN "14:00" "14:30"); B=${B%% *}
chk "C3 a player cannot close (forbidden)" "$(close_ "$PL" "15:00" "15:30")" "ERR forbidden"
chk "C4 staff of another club cannot close here (forbidden)" "$(close_ $OTH "15:00" "15:30")" "ERR forbidden"
chk "C5 a player's removal: 0 rows deleted (detectable), the block stays" "$(reopen "$PL" "$B") $(exists_ "$B")" "0 1"
chk "C6 another club's staff: 0 rows deleted, the block stays" "$(reopen $OTH "$B") $(exists_ "$B")" "0 1"
chk "C6b a player cannot even see the block (no reason, no identity in the staff table read)" "$(as "$PL" "select count(*) from blocks where id = '$B'")" "0"
chk "C6c anonymous: no delete right on the table" "$($PSQL -X -q -At -d $T -c "set role anon;" -c "delete from blocks where id = '$B'" 2>&1 | sed 's/^.*ERROR:  /ERR /' | tail -1) $(exists_ "$B")" "ERR permission denied for table blocks 1"
chk "C7 a direct insert (bypassing staff_block) is refused even for the owner: no insert right on the table" \
  "$(as $OWN "insert into blocks (club_id, court_id, start_at, end_at) values ('$CED', '$SQ', $(at "16:00"), $(at "16:30"))")" "ERR permission denied for table blocks"

echo "== weekly closures stay manager and up; one occurrence may be reopened by reception"
DOW=$(q "select extract(isodow from '$D'::date)::int")
chk "C8 a receptionist cannot create a weekly closure (forbidden)" \
  "$(as $REC "select count(*) from staff_block_series('$CED', array['$P4']::uuid[], $DOW, '07:00', '07:30', '$D'::date, '$D'::date + 14, 'x', false)")" "ERR forbidden"
S=$(as $MAN "select series_id from staff_block_series('$CED', array['$P4']::uuid[], $DOW, '07:00', '07:30', '$D'::date, '$D'::date + 14, 'Weekly coaching', false) limit 1")
chk "C9 the manager's weekly closure: 3 occurrences" "$(q "select count(*) from blocks where series_id = '$S'")" "3"
chk "C10 a receptionist cannot end the weekly closure (forbidden), nothing removed" "$(as $REC "select staff_end_block_series('$S', '$D'::date)") $(q "select count(*) from blocks where series_id = '$S'")" "ERR forbidden 3"
O1=$(q "select id from blocks where series_id = '$S' order by start_at limit 1")
chk "C11 a receptionist reopens one occurrence: that date only; the other two and the series record stay" \
  "$(reopen $REC "$O1") $(q "select count(*) from blocks where series_id = '$S'") $(q "select (ended_from is null)::text from block_series where id = '$S'")" "1 2 true"

echo "== closing over a booking, and two staff reopening at once"
BK=$(q "set session_replication_role = replica; insert into bookings (club_id, court_id, player_id, start_at, end_at, status, source, client_token, price_usd) values ('$CED', '$SQ', '$PL', $(at "18:00"), $(at "19:00"), 'confirmed', 'app', gen_random_uuid(), 20) returning id" | head -1)
chk "C12 closing over a confirmed booking is refused; the booking stays" "$(close_ $REC "18:30" "19:30") $(q "select status from bookings where id = '$BK'")" "ERR block_overlaps_booking confirmed"
B2=$(close_ $REC "20:00" "20:30"); B2=${B2%% *}
r1=$(mktemp); r2=$(mktemp)
for f in "$r1:$OWN" "$r2:$REC"; do IFS=: read -r out id <<< "$f"
  ( $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$id';" -c "begin" -c "select pg_sleep(0.3)" -c "with d as (delete from blocks where id = '$B2' returning id) select count(*) from d" -c "commit" 2>&1 | grep -E '^[0-9]+$' | tail -1 > "$out" ) & done; wait
chk "C13 two staff reopen the same block at once: exactly one deletes it (1 + 0); the other sees 0 rows, never an error or a second success" "$(( $(cat "$r1") + $(cat "$r2") )) $(exists_ "$B2")" "1 0"
rm -f "$r1" "$r2"

echo "== revoked staff"
B3=$(close_ $REC "21:00" "21:30"); B3=${B3%% *}
q "delete from club_staff where club_id = '$CED' and profile_id = '$REC'" >/dev/null
chk "C14 removed from the club: cannot close (forbidden), and a removal deletes nothing (0 rows), the block stays" \
  "$(close_ $REC "22:00" "22:30") / $(reopen $REC "$B3") $(exists_ "$B3")" "ERR forbidden / 0 1"

echo
echo "CLOSURE PERMISSIONS (WS7/WS8): $((n - fails)) of $n checks passed"
[ $fails -eq 0 ] && echo "CLOSURE PERMISSIONS: PASS" || { echo "CLOSURE PERMISSIONS: FAIL"; exit 1; }
