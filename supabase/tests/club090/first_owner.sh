#!/usr/bin/env bash
# WS5 (11 Dec): existing clubs after the roles migration, and their first owner (draft 0150). Scratch copy of club090.
# LOCAL ONLY. Synthetic clubs cover: no staff, one member, several members with bookings and money, an identified future
# owner who is not a member yet, a disputed club left without an owner, incomplete contact details, an unpublished club.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/first_owner.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_owner
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
ADM=c9000000-0000-4000-8000-00000000a005; ADM2=c9000000-0000-4000-8000-0000000fa002
OWN=c9000000-0000-4000-8000-00000000a001; PLY=c9000000-0000-4000-8000-00000000a006
U() { printf 'c9000000-0000-4000-8000-0000000f%04d' "$1"; }
q "insert into auth.users (id, email) select ('c9000000-0000-4000-8000-0000000f' || lpad(g::text, 4, '0'))::uuid, 'fo' || g || '@example.test' from generate_series(100, 120) g;
   insert into auth.users (id, email) values ('$ADM2', 'admin2@example.test');
   update profiles set name = 'FO ' || right(id::text, 3), rules_accepted_at = now() where id::text like 'c9000000-0000-4000-8000-0000000f%';
   update profiles set roles = '{player,admin}' where id = '$ADM2'" >/dev/null
# CONTROL=oldassign: 0140's behaviour (a second owner silently added) → A5 and A9 fail. CONTROL=nolock: the assignment no
# longer locks the club's members → A9 fails (the second admin does not wait and a second owner is made).
fdef() { $PSQL -X -At -d $T -c "select pg_get_functiondef('admin_set_club_owner(uuid,uuid,text)'::regprocedure)"; }
case "${CONTROL:-}" in
  "") ;;
  oldassign) o=$(fdef); mutate_text $T oldassign "$o" "$(printf '%s\n' "$o" | grep -v "raise exception 'owner_exists'")";;
  nolock)    o=$(fdef); mutate_text $T nolock "$o" "$(printf '%s\n' "$o" | grep -v "perform lock_club_members")";;
  *) echo "unknown CONTROL"; exit 2;;
esac
mutation_required
club() {  # slug active contact members(role:n ...) → club id
  local slug=$1 active=$2 contact=$3; shift 3
  q "insert into clubs (name, slug, active, is_demo, payment_mode, contact_phone, open_time, close_time) values ('Club $slug', '$slug', $active, false, 'at_desk', $contact, '07:00', '23:00')" >/dev/null
  local id; id=$(q "select id from clubs where slug = '$slug'")
  q "insert into courts (club_id, name, sport, sort) values ('$id', 'Court 1', 'padel', 1);
     insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label) values ('$id', null, 127, '00:00', '23:59', 20, 'all')" >/dev/null
  for m in "$@"; do q "insert into club_staff (club_id, profile_id, role) values ('$id', '$(U "${m%%:*}")', '${m##*:}')" >/dev/null; done
  echo "$id"
}
NONE=$(club zz-none true "'+96170000100'")
ONE=$(club zz-one true "'+96170000101'" 101:manager)
MANY=$(club zz-many true "'+96170000102'" 102:manager 103:manager 104:receptionist)
FUT=$(club zz-future true "'+96170000105'" 106:receptionist)
DISP=$(club zz-disputed true "'+96170000107'" 107:manager 108:manager 109:receptionist)
NOCON=$(club zz-nocontact true null 110:manager)
UNPUB=$(club zz-unpub false "'+96170000111'" 111:manager)
# bookings and money at the several-member club (a walk-in and a reception payment), before any owner exists
CRT=$(q "select id from courts where club_id = '$MANY'")
at() { echo "(((now() at time zone 'Asia/Beirut')::date + $1) + time '$2') at time zone 'Asia/Beirut'"; }
BK=$(as "$(U 104)" "select booking_id from staff_book_req('$MANY', '$CRT', $(at 3 10:00), $(at 3 11:00), 'Guest W', null, gen_random_uuid())")
as "$(U 104)" "select open_cash_session('$MANY', 0)" >/dev/null   # the receptionist's drawer
OWE=$(q "select outstanding_cents from booking_money('$BK')"); REV=$(q "select count(*) from club_ledger where booking_id = '$BK'")
PAY=$(as "$(U 104)" "select entry_id from record_reception_payment('$BK', 500, 'cash', gen_random_uuid(), $OWE, $REV)")
row() { as $ADM "select concat_ws(' ', state, owners, managers, receptionists, future_bookings > 0, ledger_entries > 0, contact_complete, needs_owner_decision) from club_ownership_preflight() where slug = '$1'"; }

echo "== preflight (read only, admin only)"
chk "P1 only an admin reads the preflight (a manager and a player are refused)" "$(as "$(U 101)" "select count(*) from club_ownership_preflight()") $(as $PLY "select count(*) from club_ownership_preflight()")" "ERR forbidden ERR forbidden"
chk "P2 no staff: live, nobody, needs a decision" "$(row zz-none)" "live 0 0 0 f f t t"
chk "P3 one member: needs a decision (the member is never assumed to be the owner)" "$(row zz-one)" "live 0 1 0 f f t t"
chk "P4 several members with a booking and money: counted, needs a decision" "$(row zz-many)" "live 0 2 1 t t t t"
chk "P5 incomplete contact details are flagged" "$(row zz-nocontact)" "live 0 1 0 f f f t"
chk "P6 an unpublished club is listed as inactive and not counted as needing a decision yet" "$(row zz-unpub)" "inactive 0 1 0 f f t f"
chk "P7 a club that already has an owner does not need one" "$(row cedars | awk '{print $2, $NF}')" "1 f"
chk "P8 the preflight changes nothing (no owner anywhere new, no log row)" "$(q "select count(*) from club_access_log where action = 'owner_assigned'")" "0"

echo "== ownerless clubs keep working (booking and reception)"
chk "O1 the desk took a walk-in and a reception payment at the several-member club with no owner" "$( [[ "$BK" =~ ^[0-9a-f-]{36}$ ]] && [[ "$PAY" =~ ^[0-9]+$ ]] && echo yes)" "yes"
chk "O2 a manager still invites a receptionist and changes nothing owner-only" "$(as "$(U 107)" "select length(create_club_invitation('$DISP', 'receptionist', 'evening desk'))")" "64"
chk "O3 owner-only work has nobody yet: a manager reads the money (D-M1, 93 days) but not the owner's access log" \
  "$(as "$(U 107)" "select count(*) > 0 from club_period_report('$DISP', (now() at time zone 'Asia/Beirut')::date - 7, (now() at time zone 'Asia/Beirut')::date)") $(as "$(U 107)" "select count(*) from club_access_log_list('$DISP', 10, null)")" "t ERR forbidden"
chk "O4 a member can be removed from an ownerless club (0140 owner safeguard guards owners only)" "$(as "$(U 107)" "select club_remove_member('$DISP', '$(U 109)')")" "removed"
chk "O5 nobody becomes owner by themselves: a manager's own promotion is refused, so is a non-admin assignment" "$(as "$(U 107)" "select club_set_role('$DISP', '$(U 107)', 'owner')") $(as "$(U 107)" "select admin_set_club_owner('$DISP', '$(U 107)', 'me')")" "ERR bad_role ERR forbidden"

echo "== first-owner assignment"
chk "A1 a reason is required" "$(as $ADM "select admin_set_club_owner('$FUT', '$(U 112)', '  ')")" "ERR reason_required"
chk "A2 the identified future owner, not yet a member, becomes the first owner" "$(as $ADM "select admin_set_club_owner('$FUT', '$(U 112)', 'contract signed 11 Dec, checked by phone')")" "assigned"
chk "A3 ...the existing receptionist is not promoted; the preflight no longer asks" "$(q "select role from club_staff where club_id = '$FUT' and profile_id = '$(U 106)'") $(row zz-future | awk '{print $2, $NF}')" "receptionist 1 f"
chk "A4 repeating the same assignment (a lost answer, an interrupted session) is safe: unchanged, one log row" "$(as $ADM "select admin_set_club_owner('$FUT', '$(U 112)', 'retry')") $(q "select count(*) from club_access_log where club_id = '$FUT' and action = 'owner_assigned'")" "unchanged 1"
chk "A5 a second, different first owner is refused: adding or replacing an owner is a transfer" "$(as $ADM2 "select admin_set_club_owner('$FUT', '$(U 113)', 'other admin')") $(q "select count(*) from club_staff where club_id = '$FUT' and role = 'owner'")" "ERR owner_exists 1"
chk "A6 naming one of several managers promotes exactly that person; the others keep their roles" "$(as $ADM "select admin_set_club_owner('$MANY', '$(U 103)', 'owner confirmed in person')") $(q "select string_agg(right(profile_id::text, 3) || ':' || role, ' ' order by profile_id) from club_staff where club_id = '$MANY'")" "assigned 102:manager 103:owner 104:receptionist"
# an interrupted assignment: the transaction never commits → nothing assigned, nothing logged; doing it again works once
q "begin; set local role authenticated; set local request.jwt.claim.sub = '$ADM'; select admin_set_club_owner('$NONE', '$(U 114)', 'interrupted'); rollback;" >/dev/null
chk "A7 an interrupted assignment leaves nothing behind (no owner, no log row)" "$(q "select (select count(*) from club_staff where club_id = '$NONE') || ' ' || (select count(*) from club_access_log where club_id = '$NONE')")" "0 0"
chk "A8 ...and resuming assigns it once" "$(as $ADM "select admin_set_club_owner('$NONE', '$(U 114)', 'resumed')") $(q "select count(*) from club_access_log where club_id = '$NONE' and action = 'owner_assigned'")" "assigned 1"
# two admins assign two different people to the same club at the same moment: deterministic (lockstep)
J=$(sudo -u postgres env PG_MODULE=${PG_MODULE:-/tmp/pgdeps/node_modules} node supabase/tests/lib/lockstep.mjs $T "$ADM" "select admin_set_club_owner('$ONE', '$(U 101)', 'admin one')" "$ADM2" "select admin_set_club_owner('$ONE', '$(U 115)', 'admin two')")
chk "A9 two admins at once: the second waits for the first, then is refused (owner_exists); exactly one owner" \
  "$(echo "$J" | python3 -c "import sys,json; d=json.loads(sys.stdin.read()); print(d['waited'], d['a'].get('value'), d['b'].get('error'))") $(q "select count(*) from club_staff where club_id = '$ONE' and role = 'owner'")" "True assigned owner_exists 1"
chk "A10 an unpublished club can be given its owner before it is published" "$(as $ADM "select admin_set_club_owner('$UNPUB', '$(U 111)', 'before publication')")" "assigned"
chk "A11 a closing account cannot be made owner" "$(q "insert into account_deletions (subject_id, status, requested_via) values ('$(U 116)', 'requested', 'app')" >/dev/null; as $ADM "select admin_set_club_owner('$NOCON', '$(U 116)', 'x')")" "ERR account_closing"

echo "== a second owner goes through the transfer path, never through first assignment"
# 0151 (review 16 Dec night, N-4): a new owner must be eligible as a registration's named owner (not barred, 18+ confirmed,
# e-mail confirmed). Real accounts confirm their e-mail at sign-in (the local auth shim leaves it empty) and answer the 18+
# question before club work; this fixture member had not, so both are set for her.
q "update auth.users set email_confirmed_at = now() where id = '$(U 106)'" >/dev/null
q "update profiles set age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web') where id = '$(U 106)'" >/dev/null
TR=$(as "$(U 112)" "select request_ownership_transfer('$FUT', '$(U 106)', 'owner')")
chk "T1 the owner proposes the receptionist as co-owner; she accepts; MatchSlot approves (a transfer needs an existing member)" "$(as "$(U 106)" "select accept_ownership_transfer('$TR')") $(as $ADM "select approve_ownership_transfer('$TR', true, 'co-owner confirmed')") $(q "select count(*) from club_staff where club_id = '$FUT' and role = 'owner'")" "accepted approved 2"

echo "== the assignment report"
chk "R1 every assignment and approved transfer is listed with its reason and whether the person is still owner" "$(as $ADM "select count(*) || ' ' || bool_and(still_owner) || ' ' || bool_and(reason is not null) from club_owner_assignment_report()")" "$(q "select count(*) from club_access_log where action in ('owner_assigned', 'transfer_approved')") true true"
chk "R2 only an admin reads it" "$(as "$(U 112)" "select count(*) from club_owner_assignment_report()")" "ERR forbidden"
chk "R3 the owner of the club sees the assignment in the club's own access log" "$(as "$(U 112)" "select count(*) from club_access_log_list('$FUT') where action in ('owner_assigned', 'transfer_approved')")" "2"
chk "R4 the report counts exactly what was assigned here: 5 first owners + 1 approved transfer" "$(q "select count(*) from club_access_log where action in ('owner_assigned', 'transfer_approved')")" "6"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "FIRST OWNER: PASS" || { echo "FIRST OWNER: FAIL"; exit 1; }
