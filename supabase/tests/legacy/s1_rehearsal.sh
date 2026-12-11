#!/usr/bin/env bash
# WS3 (11 Dec): a full LOCAL rehearsal of 0.8.0 step S1 (close the legacy booking doors), run on a scratch copy of the
# local courtbook_test that is made to look like staging: the staging marker lists every applied migration, the test-only
# t_* shims are removed (staging has none), the doors are OPEN and the demo club books at the desk.
# S1 is performed with the EXACT reviewed files and runner the workflow uses:
#   .github/scripts/run-check.sh <db> supabase/live/b080_switch_preflight.sql status      (read-only session)
#   psql -1 -f supabase/recovery/b080_legacy_switch_close.sql + "exactly one closed setting"
#   .github/scripts/run-check.sh <db> supabase/live/b080_switch_postcheck.sql status
# Around it, a BEFORE and AFTER matrix:
#   W  every function that can put a booking on a court (inserts one, moves one, confirms one; transitively through what it
#      calls), its security mode and who may execute it (anon / authenticated / service_role), and whether it reads the door;
#   B  behaviour per role (visitor, player, club staff, staff of another club, app admin, server key) for each client path;
#   E  existing bookings: a fingerprint of every booking row; one existing booking is still readable and cancellable;
#   M  matchmaking linked to a booking (post_match on the player's own booking, join_match) and the staff calendar
#      (staff_book_req walk-in, desk reads, a staff move).
# INVARIANT checked after S1: the only client-executable booking writers are the doors (which now refuse) and the
# reviewed paths (reserve_quoted, staff_book, staff_book_req, move_booking_priced); the cores stay non-executable.
# Negative controls (CONTROL=…, each must make the run FAIL; the change is made only in the scratch copy):
#   backdoor   a new client-executable function that calls hold_slot_core          → W1
#   coregrant  EXECUTE on hold_slot_core granted to authenticated                   → W1, W2
#   nodoorchk  hold_slot no longer reads the door (body replaced by the core call)  → B-after (player books through it)
#   loosevalue the door reader accepts 'allowed ' (trailing space) as open          → X2 (a near-miss value opens it)
#   twice      S1 run a second time: the preflight must STOP and nothing changes    → reported as S1-twice (always run)
# LOCAL ONLY. Usage: PSQL="sudo -u postgres psql" REPO=<checkout of int> bash s1_rehearsal.sh
set -u
REPO=${REPO:-$(cd "$(dirname "$0")/../../.." && pwd)}
cd "$REPO"
PSQL=${PSQL:-psql}; DB=courtbook_s1; status=0
where=$($PSQL -At -X -d courtbook_test -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket) ;; *) echo "refusing: needs the local courtbook_test (got '$where')"; exit 2;; esac
$PSQL -q -X -d postgres -c "drop database if exists $DB" -c "create database $DB template courtbook_test" >/dev/null 2>&1 || { echo "needs courtbook_test"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -q -X -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
URL="postgresql:///$DB?host=/var/run/postgresql"
q()  { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1;" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$' | tail -1; }
rb() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1;" "rollback;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$' | tail -1; }
role_sql() { case $1 in anon) echo "set local role anon;";; service) echo "set local role service_role;";; *) echo "set local role authenticated; set local request.jwt.claim.sub = '$1';";; esac; }
try() { rb "$(role_sql "$1") $2"; }                 # every behavioural probe is rolled back
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "expected '$3', got '$2'"; }
at() { echo "(((current_date + $1)::timestamp + '$2'::time) at time zone 'Asia/Beirut')"; }
U() { printf 'e5100000-0000-4000-8000-%012d' "$1"; }

# --- make the copy look like staging ---------------------------------------------------------------------------------
q "create schema if not exists staging_meta; create table if not exists staging_meta.applied (name text primary key, applied_at timestamptz default now())" >/dev/null
for f in supabase/migrations/*.sql; do echo "insert into staging_meta.applied (name) values ('$(basename "$f")') on conflict do nothing;"; done | $PSQL -d $DB -X -q >/dev/null
$PSQL -d $DB -X -At -c "select 'drop function ' || p.oid::regprocedure || ';' from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname ~ '^t_'" | $PSQL -d $DB -X -q -v ON_ERROR_STOP=1 >/dev/null || { echo "setup: could not remove the test shims"; exit 2; }
expect "X0 staging-like copy: no test-only t_* function left" "$($PSQL -d $DB -X -At -c "select count(*) from pg_proc where proname ~ '^t_' and pronamespace = 'public'::regnamespace")" "0"
q "update app_settings set value = 'allowed' where key = 'legacy_booking'; update clubs set payment_mode = 'at_desk' where slug = 'batroun'" >/dev/null
P=$(U 1); P2=$(U 2); STAFF=$(U 3); OSTAFF=$(U 4); ADMIN=$(U 5)
q "insert into auth.users (id, phone) values ('$P', '+96170510001'), ('$P2', '+96170510002'), ('$STAFF', '+96170510003'), ('$OSTAFF', '+96170510004'), ('$ADMIN', '+96170510005');
   update profiles set rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app', name = 'S1 ' || right(id::text, 2) where id::text like 'e5100000-%';
   update profiles set roles = '{player,admin}' where id = '$ADMIN';
   insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'batroun';
   insert into club_staff (club_id, profile_id) select id, '$OSTAFF' from clubs where slug = 'other'" >/dev/null
CLUB=$(q "select id from clubs where slug = 'batroun'")
q "insert into courts (club_id, name, sport, sort) select '$CLUB', 'zz-s1-' || n, 'padel', 970 + n from generate_series(1, 3) n" >/dev/null
C1=$(q "select id from courts where name = 'zz-s1-1'"); C2=$(q "select id from courts where name = 'zz-s1-2'"); C3=$(q "select id from courts where name = 'zz-s1-3'")
# existing legitimate bookings made while the doors are open (as 0.7.x and 0.8.0 make them), kept across S1
EXIST=$(q "set local role authenticated; set local request.jwt.claim.sub = '$P'; select booking_id from book_at_desk('$C3', $(at 4 10:00), $(at 4 11:00), gen_random_uuid())")
[[ "$EXIST" =~ ^[0-9a-f-]{36}$ ]] || { echo "setup: the existing booking was not made ($EXIST)"; exit 2; }
QT=$(q "set local role authenticated; set local request.jwt.claim.sub = '$P2'; select booking_quote('$C3', $(at 4 12:00), $(at 4 13:00))::text")
EXIST2=$(q "set local role authenticated; set local request.jwt.claim.sub = '$P2'; select reserve_quoted('$C3', $(at 4 12:00), $(at 4 13:00), gen_random_uuid(), '$QT'::jsonb)->>'booking_id'")
[[ "$EXIST2" =~ ^[0-9a-f-]{36}$ ]] || { echo "setup: the accepted-price booking was not made ($EXIST2)"; exit 2; }

case "${CONTROL:-}" in
  "") ;;
  backdoor)   q "create function public.zz_quick_hold(p_club uuid, p_court uuid, p_start timestamptz, p_end timestamptz) returns void language plpgsql security definer set search_path = public as \$\$ begin perform hold_slot_core(p_club, p_court, p_start, p_end, gen_random_uuid()); end \$\$; grant execute on function public.zz_quick_hold(uuid, uuid, timestamptz, timestamptz) to authenticated; select 'made'" | grep -qx made || { echo "control not installed"; exit 2; }; echo "CONTROL backdoor";;
  coregrant)  q "grant execute on function hold_slot_core(uuid, uuid, timestamptz, timestamptz, uuid) to authenticated" >/dev/null; echo "CONTROL coregrant";;
  nodoorchk)  $PSQL -d $DB -X -At -c "select pg_get_functiondef('hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)'::regprocedure)" | grep -v "legacy_booking_allowed" | $PSQL -d $DB -X -q -v ON_ERROR_STOP=1 >/dev/null || { echo "control not installed"; exit 2; }
              [ "$(q "select (prosrc ~ 'legacy_booking_allowed') from pg_proc where oid = 'hold_slot(uuid,uuid,timestamptz,timestamptz,uuid)'::regprocedure")" = f ] || { echo "control not installed"; exit 2; }; echo "CONTROL nodoorchk";;
  loosevalue) q "create or replace function legacy_booking_allowed() returns boolean language sql stable security definer set search_path = public as \$\$ select coalesce((select lower(trim(value)) = 'allowed' from app_settings where key = 'legacy_booking'), false) \$\$" >/dev/null; echo "CONTROL loosevalue";;
  *) echo "unknown CONTROL"; exit 2;;
esac

# --- W: booking writers and who may execute them ---------------------------------------------------------------------
writers() { $PSQL -d $DB -X -At -F '|' <<'SQL'
with recursive fns as (
  select p.oid, p.proname::text collate "C" as proname, p.prosrc, p.prosecdef, p.prorettype from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public'),
w(oid, proname, depth) as (
  select oid, proname, 0 from fns where prosrc ~* 'insert\s+into\s+(public\.)?bookings\M'
     or prosrc ~* 'update\s+(public\.)?bookings\s+(\w+\s+)?set[^;]*(court_id|start_at|end_at)\s*='
     or prosrc ~* 'update\s+(public\.)?bookings\s+(\w+\s+)?set[^;]*status\s*=\s*''confirmed'''
  union
  select f.oid, f.proname, w.depth + 1 from fns f join w on f.prosrc ~* ('\m' || w.proname || '\s*\(') and f.oid <> w.oid where w.depth < 6)
select distinct f.oid::regprocedure::text, case when f.prosecdef then 'definer' else 'invoker' end,
  case when f.prorettype = 'trigger'::regtype then 'trigger' else
  has_function_privilege('anon', f.oid, 'execute')::int::text || has_function_privilege('authenticated', f.oid, 'execute')::int::text || has_function_privilege('service_role', f.oid, 'execute')::int::text end,
  (f.prosrc ~ 'legacy_booking_allowed\s*\(')::int,
  coalesce((select string_agg(c, ',' order by c) from unnest(f.proconfig) c), '')
from w join pg_proc f on f.oid = w.oid order by 1;
SQL
}
APPROVED='^(public\.)?(reserve_quoted|staff_book|staff_book_req|move_booking_priced)\('
DOORS='^(public\.)?(hold_slot|book_at_desk)\('
check_writers() {   # $1 = label
  local rows; rows=$(writers); echo "$rows" > /tmp/s1_writers_$1.txt
  local client; client=$(echo "$rows" | awk -F'|' '$3 ~ /^[01]1[01]$|^1/ { print $1 }')
  local rogue; rogue=$(echo "$client" | grep -vE "$APPROVED|$DOORS" || true)
  [ -z "$rogue" ] && ok "W1 $1: every booking writer a client can execute is a door or a reviewed path ($(echo "$client" | wc -l) functions)" \
                  || bad "W1 $1: client-executable booking writer outside the reviewed set" "$rogue"
  local cores; cores=$(echo "$rows" | grep -E '_core\(' | awk -F'|' '$3 != "000" && $3 != "001" { print $1 " " $3 }')
  [ -z "$cores" ] && ok "W2 $1: the cores are executable by no client role" || bad "W2 $1: a core is client-executable" "$cores"
  local nopath; nopath=$(echo "$rows" | awk -F'|' '$2 == "definer" && $5 !~ /search_path=/ { print $1 }')
  [ -z "$nopath" ] && ok "W3 $1: every definer booking writer has a fixed search_path" || bad "W3 $1: definer without search_path" "$nopath"
  local doors; doors=$(echo "$rows" | grep -E "$DOORS" | awk -F'|' '$4 != 1 { print $1 }')
  [ -z "$doors" ] && ok "W4 $1: both doors read the switch" || bad "W4 $1: a door does not read the switch" "$doors"
}

# --- B: behaviour per role -------------------------------------------------------------------------------------------
quote() { try "$P" "select booking_quote('$1', $(at "$2" "$3"), $(at "$2" "$3") + interval '1 hour')::text"; }
norm() { case "$1" in ERR*) echo "$1" | awk '{print $1" "$2}' | sed 's/[:,]$//';; "") echo "none";; *) [[ "$1" =~ ^[0-9a-f-]{36}$ ]] && echo "booked" || echo "$1";; esac; }
behaviour() {   # prints "path role outcome" lines; every call is rolled back
  local qt; qt=$(quote "$C1" 6 10:00)
  for who in anon "$P" "$STAFF" "$OSTAFF" "$ADMIN" service; do
    local r; case $who in anon) r=visitor;; "$P") r=player;; "$STAFF") r=staff;; "$OSTAFF") r=other_staff;; "$ADMIN") r=admin;; service) r=server;; esac
    echo "hold_slot $r $(norm "$(try "$who" "select booking_id from hold_slot('$CLUB', '$C1', $(at 6 10:00), $(at 6 11:00), gen_random_uuid())")")"
    echo "book_at_desk $r $(norm "$(try "$who" "select booking_id from book_at_desk('$C1', $(at 6 10:00), $(at 6 11:00), gen_random_uuid())")")"
    echo "reserve_quoted $r $(norm "$(try "$who" "select reserve_quoted('$C1', $(at 6 10:00), $(at 6 11:00), gen_random_uuid(), '$qt'::jsonb)->>'booking_id'")")"
    echo "staff_book_req $r $(norm "$(try "$who" "select booking_id from staff_book_req('$CLUB', '$C1', $(at 0 21:00), $(at 0 22:00), 'Walk-in S1', null, gen_random_uuid())")")"
    echo "hold_slot_core $r $(norm "$(try "$who" "select booking_id from hold_slot_core('$CLUB', '$C1', $(at 6 10:00), $(at 6 11:00), gen_random_uuid())")")"
    echo "book_at_desk_core $r $(norm "$(try "$who" "select booking_id from book_at_desk_core('$C1', $(at 6 10:00), $(at 6 11:00), gen_random_uuid())")")"
  done
}
fingerprint() { q "select count(*) || ' ' || md5(coalesce(string_agg(b::text, '|' order by b.id), '')) from bookings b"; }

echo "== BEFORE S1 (doors open)"
check_writers before; WB=$(cat /tmp/s1_writers_before.txt); echo "$WB" | sed 's/^/     W: /'
BB=$(behaviour); echo "$BB" > /tmp/s1_beh_before.txt; echo "$BB" | sed "s/^/     /"
FB=$(fingerprint)
expect "X1 the switch reads open before S1" "$(q "select legacy_booking_allowed()")" "t"

echo "== S1, with the exact reviewed files"
bash .github/scripts/run-check.sh "$URL" supabase/live/b080_switch_preflight.sql status >/tmp/s1_pre.txt 2>&1 \
  && ok "S1a preflight (read-only session) passes" || { bad "S1a preflight" "$(tail -5 /tmp/s1_pre.txt)"; }
n=$($PSQL "$URL" -X -At -v ON_ERROR_STOP=1 -1 -f supabase/recovery/b080_legacy_switch_close.sql -c "select count(*) from app_settings where key = 'legacy_booking' and value = 'refused'" 2>&1 | tail -1)
expect "S1b the switch statement leaves exactly one closed setting" "$n" "1"
bash .github/scripts/run-check.sh "$URL" supabase/live/b080_switch_postcheck.sql status >/tmp/s1_post.txt 2>&1 \
  && ok "S1c postcheck (read-only session) passes" || bad "S1c postcheck" "$(tail -5 /tmp/s1_post.txt)"
expect "S1d nothing but the setting changed: every booking row identical" "$(fingerprint)" "$FB"
# a second run: the preflight must stop and the statement must change nothing
bash .github/scripts/run-check.sh "$URL" supabase/live/b080_switch_preflight.sql status >/tmp/s1_pre2.txt 2>&1 \
  && bad "S1e a second S1: the preflight should STOP (door already closed)" || ok "S1e a second S1: the preflight stops"
expect "S1f ...and the statement alone changes nothing (0 rows updated)" "$($PSQL "$URL" -X -At -1 -f supabase/recovery/b080_legacy_switch_close.sql 2>&1 | tail -1)" "UPDATE 0"

echo "== AFTER S1 (doors closed)"
check_writers after; WA=$(cat /tmp/s1_writers_after.txt)
expect "W5 the writer inventory and its privileges did not change (S1 changes a setting, nothing else)" "$(echo "$WA" | md5sum)" "$(echo "$WB" | md5sum)"
BA=$(behaviour); echo "$BA" > /tmp/s1_beh_after.txt; echo "$BA" | sed "s/^/     /"
expect "X2 the switch reads closed" "$(q "select legacy_booking_allowed()")" "f"
nm=""; for v in "allowed " " allowed" "Allowed" "ALLOWED" "allowed\n" "open" "true" ""; do
  r=$(rb "update app_settings set value = E'$v' where key = 'legacy_booking'; select legacy_booking_allowed()"); [ "$r" = f ] || nm="$nm [$v]=$r"; done
r=$(rb "delete from app_settings where key = 'legacy_booking'; select legacy_booking_allowed()"); [ "$r" = f ] || nm="$nm [missing]=$r"
[ -z "$nm" ] && ok "X3 no near-miss value (spaces, case, 'open', 'true', empty, missing row) opens the doors" || bad "X3 a near-miss value opens the doors" "$nm"
# expected AFTER: the doors refuse with update_required for every role that could call them; everything else as before
diffs=$(diff <(echo "$BB") <(echo "$BA") | grep '^[<>]' || true)
unexpected=$(echo "$BA" | awk '($1 == "hold_slot" || $1 == "book_at_desk") && $2 != "visitor" && $3" "$4 != "ERR update_required" { print }')
[ -z "$unexpected" ] && ok "B1 after S1 both doors answer update_required to player, staff, other staff, admin and the server key" || bad "B1 a door still answers otherwise" "$unexpected"
expect "B2 visitors still cannot call the doors at all" "$(echo "$BA" | awk '($1 == "hold_slot" || $1 == "book_at_desk") && $2 == "visitor" { print $3" "$4 }' | sort -u | tr '\n' ' ')" "ERR permission "
others=$(diff <(echo "$BB" | grep -vE '^(hold_slot|book_at_desk) ') <(echo "$BA" | grep -vE '^(hold_slot|book_at_desk) ') || true)
[ -z "$others" ] && ok "B3 every other path gives each role the same answer as before S1 (reserve_quoted, staff_book_req, cores)" || bad "B3 another path changed" "$others"
expect "B4 the player books through reserve_quoted after S1" "$(echo "$BA" | awk '$1 == "reserve_quoted" && $2 == "player" { print $3 }')" "booked"
expect "B5 the club's staff makes a walk-in after S1; staff of another club cannot" "$(echo "$BA" | awk '$1 == "staff_book_req" && ($2 == "staff" || $2 == "other_staff") { print $3 ($4 ? " "$4 : "") }' | tr '\n' ' ')" "booked ERR forbidden "
expect "B6 the cores stay out of reach of every client role" "$(echo "$BA" | awk '$1 ~ /_core$/ && $2 != "server" { print $3" "$4 }' | sort -u | tr '\n' ' ')" "ERR permission "

echo "== existing bookings, matchmaking and the staff calendar after S1"
expect "E1 the booking made through the open door is readable by its player" "$(try "$P" "select status from bookings where id = '$EXIST'")" "confirmed"
expect "E2 ...and cancellable by its player" "$(try "$P" "select cancel_booking('$EXIST')::text is not null")" "t"
expect "E3 the accepted-price booking is readable and cancellable too" "$(try "$P2" "select (select status from bookings where id = '$EXIST2') || ' ' || (cancel_booking('$EXIST2')::text is not null)")" "confirmed true"
expect "E4 the club's staff sees both on the desk" "$(try "$STAFF" "select count(*) from desk_bookings('$CLUB', $(at 4 00:00), $(at 5 00:00), null) where id in ('$EXIST', '$EXIST2')")" "2"
GAME=$(q "set local role authenticated; set local request.jwt.claim.sub = '$P'; select post_match('$CLUB', 'padel', $(at 4 10:00), $(at 4 11:00), null, null, 3, 's1 game', '$EXIST', 'open', null)")
[[ "$GAME" =~ ^[0-9a-f-]{36}$ ]] && ok "M1 a game linked to the booking made before S1 can be posted after it" || bad "M1 post_match on the existing booking" "$GAME"
J=$(try "$P2" "select join_match('$GAME')"); case "$J" in ERR*|"") bad "M2 another player can join the game after S1" "$J";; *) ok "M2 another player can join the game after S1 ($J)";; esac
WALK=$(q "set local role authenticated; set local request.jwt.claim.sub = '$STAFF'; select booking_id from staff_book_req('$CLUB', '$C2', $(at 0 21:00), $(at 0 22:00), 'Walk-in S1', null, gen_random_uuid())")
[[ "$WALK" =~ ^[0-9a-f-]{36}$ ]] && ok "M3 staff calendar: a walk-in after S1" || bad "M3 walk-in after S1" "$WALK"
expect "M4 ...the same court and time cannot be taken twice (constraint, not the UI)" "$(norm "$(try "$P" "select reserve_quoted('$C2', $(at 0 21:00), $(at 0 22:00), gen_random_uuid(), (select booking_quote('$C2', $(at 0 21:00), $(at 0 22:00))))->>'booking_id'")")" "ERR slot_taken"

echo
[ $status = 0 ] && echo "S1 REHEARSAL: PASS${CONTROL:+ (CONTROL=$CONTROL)}" || echo "S1 REHEARSAL: FAIL${CONTROL:+ (CONTROL=$CONTROL)}"
exit $status
