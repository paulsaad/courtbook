#!/usr/bin/env bash
# Review of #458 (13 Dec): the club list of a barred account (my_clubs, 0142) and the coach listing (0153: C-1 suspended,
# closing, paused or admin-blocked coaches hidden; C-2 only clubs the viewer can read; C-3 the admin block, which the coach
# cannot lift). Every read path: the directory, a club's coaches, the coach page, availability, the coaches and coach_clubs
# tables read directly. Scratch copy of club090. LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/coach_visibility.sh
#   CONTROL=listed   coach_listed_at without the account bar and the block (0.8.0's rule)   → S2 must FAIL
#   CONTROL=policy   the coaches and coach_clubs read policies as in 0.8.0 (any active coach approved anywhere) → H3 must FAIL
#   CONTROL=guard    the block guard lets the coach clear the block                          → K4 must FAIL
#   CONTROL=myclubs  my_clubs without the account bar                                         → M2 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_coachvis
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | { o=$(cat); e=$(echo "$o" | grep -m1 '^ERR '); [ -n "$e" ] && echo "$e" | cut -c1-60 || echo "$o" | tail -1; }; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
. supabase/tests/lib/mutate.sh
redef() { mutate_fn $T "$1" "$2" "$3"; }
case "${CONTROL:-}" in
  listed)  redef coach_listed_at "and coach_profile_listable(p_coach);" "and exists (select 1 from coaches c where c.id = p_coach and c.active);" ;;
  policy)  mutate_sql $T "coaches and coach_clubs read policies as in 0.8.0" "drop policy \"coach_clubs: read\" on coach_clubs; create policy \"coach_clubs: read\" on coach_clubs for select using (coach_id = my_coach_id() or club_rank_at_least(club_id, 2) or status = 'approved'); drop policy \"coaches: read listed or own\" on coaches; create policy \"coaches: read listed or own\" on coaches for select using (profile_id = auth.uid() or is_admin() or (active and exists (select 1 from coach_clubs cc where cc.coach_id = coaches.id and cc.status = 'approved')))" \
             "select qual not like '%coach_visible_to_me%' from pg_policies where policyname = 'coaches: read listed or own'" ;;
  guard)   redef coaches_block_guard "if auth.uid() is null or is_admin() then return new; end if;" "return new;" ;;
  myclubs) redef my_clubs "and not club_powers_barred(auth.uid())" "and true" ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
mutation_required
OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002; REC=c9000000-0000-4000-8000-00000000a003
OTH=c9000000-0000-4000-8000-00000000a004; ADM=c9000000-0000-4000-8000-00000000a005; V=c9000000-0000-4000-8000-00000000a006
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002; NEW=c9000000-0000-4000-8000-0000000c0003
P1=c9000000-0000-4000-8000-0000000b0001; P2=c9000000-0000-4000-8000-0000000b0002; P3=c9000000-0000-4000-8000-0000000b0003
P4=c9000000-0000-4000-8000-0000000b0004
DEMO() { q "insert into app_settings (key, value) values ('hide_demo_clubs', '$1') on conflict (key) do update set value = excluded.value" >/dev/null; }
DEMO false
coach() { q "insert into coaches (profile_id, sports, price_usd, whatsapp) values ('$1', '{padel}', 30, '+96170$2') returning id"; }
link() { q "insert into coach_clubs (coach_id, club_id, status) values ('$1', '$2', '${3:-approved}')" >/dev/null; }
C1=$(coach $P1 111111); C2=$(coach $P2 222222); C3=$(coach $P3 333333); C4=$(coach $P4 444444)
link $C1 $CED; link $C1 $TRI; link $C2 $CED; link $C3 $NEW; link $C4 $CED pending
q "insert into availability_rules (coach_id, club_id, weekday, start_time, end_time) select '$C1', '$CED', d, '17:00', '21:00' from generate_series(0, 6) d" >/dev/null
DIR() { as $1 "select coalesce(string_agg(distinct w, ',' order by w), '-') from (select right(whatsapp, 1) w from coaches_directory()) x"; }
ATC() { as $1 "select count(*) from coaches_at_club('$2')"; }
CARD() { as $1 "select coalesce((select jsonb_array_length(clubs)::text || '|' || coalesce(whatsapp, '-') from coach_card('$2')), 'none')"; }
AV() { as $1 "select count(*) from coach_availability('$2', '$3', current_date, 7)"; }
TBL() { as $1 "select (select count(*) from coaches where id = '$2') || '|' || (select count(*) from coach_clubs where coach_id = '$2') || '|' || (select count(*) from availability_rules where coach_id = '$2')"; }

# --- baseline: C1 at Cedars and Tripoli, C2 at Cedars, C3 only at the unpublished new club, C4 pending
chk "B1 directory: approved coaches at published clubs only (C1, C2)"    "$(DIR $V)" "1,2"
chk "B2 a club's coaches: Cedars lists C1 and C2"                         "$(ATC $V $CED)" "2"
chk "B3 coach page: C1 with both clubs and the WhatsApp number"          "$(CARD $V $C1)" "2|+96170111111"
chk "B4 availability: C1 at Cedars shows windows"                         "$([ "$(AV $V $C1 $CED)" -gt 0 ] && echo yes)" "yes"
chk "B5 tables read directly: C1 row, two club rows, seven windows"       "$(TBL $V $C1)" "1|2|7"
chk "H1 C-2: C3 (only at an unpublished club): no page, no number"       "$(CARD $V $C3)" "none"
chk "H2 C-2: C3 tables read directly: nothing"                            "$(TBL $V $C3)" "0|0|0"
chk "H3 C-2: the coaches table never shows C3's number to a stranger"     "$(as $V "select count(*) from coaches where whatsapp like '%333333'")" "0"
chk "H4 C-2: the unpublished club's own owner sees C3 there"              "$(ATC $OWN $NEW)|$(CARD $OWN $C3)" "1|1|+96170333333"
chk "H5 pending association: C4 nowhere"                                  "$(CARD $V $C4)|$(TBL $V $C4)" "none|0|0|0"
chk "H6 the coach sees their own profile and requests"                    "$(TBL $P3 $C3)|$(TBL $P4 $C4)" "1|1|0|1|1|0"

# --- C-1: suspended
q "insert into account_suspensions (profile_id, reason, suspended_by) values ('$P1', 'test', '$ADM')" >/dev/null
chk "S1 suspended coach: not in the directory"                            "$(DIR $V)" "2"
chk "S2 suspended coach: no page, no club rows, no availability"          "$(CARD $V $C1)|$(TBL $V $C1)|$(AV $V $C1 $CED)" "none|0|0|0|0"
chk "S3 suspended coach: not in a club's coaches"                         "$(ATC $V $CED)" "1"
chk "S4 admin still sees the suspended coach"                             "$(CARD $ADM $C1)" "2|+96170111111"
q "delete from account_suspensions where profile_id = '$P1'" >/dev/null
chk "S5 suspension lifted: listed again"                                  "$(DIR $V)|$(CARD $V $C1)" "1,2|2|+96170111111"

# --- C-1: account under closure
q "insert into account_deletions (subject_id, requested_via, status, closing_at) values ('$P2', 'app', 'closing', now())" >/dev/null
chk "D1 closing coach: hidden everywhere"                                 "$(DIR $V)|$(CARD $V $C2)|$(TBL $V $C2)|$(ATC $V $CED)" "1|none|0|0|0|1"
q "update account_deletions set status = 'cancelled', cancelled_at = now() where subject_id = '$P2'" >/dev/null
chk "D2 closure cancelled: listed again"                                  "$(DIR $V)|$(CARD $V $C2)" "1,2|1|+96170222222"

# --- the coach's own pause (unchanged behaviour)
chk "P1 the coach pauses"                                                 "$(as $P2 "update coaches set active = false where profile_id = '$P2' returning active")" "f"
chk "P2 paused: hidden"                                                   "$(DIR $V)|$(CARD $V $C2)" "1|none"
chk "P3 the coach reactivates"                                            "$(as $P2 "update coaches set active = true where profile_id = '$P2' returning active")" "t"
chk "P4 reactivated: listed"                                              "$(CARD $V $C2)" "1|+96170222222"

# --- C-3: the admin block
chk "K1 only an admin blocks"                                             "$(as $OWN "select admin_block_coach('$P1', 'x')")" "ERR forbidden"
chk "K2 a reason is required"                                             "$(as $ADM "select admin_block_coach('$P1', '  ')")" "ERR reason_required"
as $ADM "select admin_block_coach('$P1', 'fake profile')" >/dev/null
chk "K3 blocked: hidden everywhere"                                       "$(DIR $V)|$(CARD $V $C1)|$(TBL $V $C1)|$(AV $V $C1 $CED)|$(ATC $V $TRI)" "2|none|0|0|0|0|0"
chk "K4 the coach cannot clear the block (direct write)"                  "$(as $P1 "update coaches set blocked_at = null, blocked_by = null, block_reason = null where profile_id = '$P1' returning 1")" "ERR forbidden"
chk "K5 the coach cannot change the reason"                               "$(as $P1 "update coaches set block_reason = 'ok' where profile_id = '$P1' returning 1")" "ERR forbidden"
chk "K6 the coach cannot lift it through the admin call"                  "$(as $P1 "select admin_unblock_coach('$P1', 'please')")" "ERR forbidden"
as $P1 "update coaches set active = false where profile_id = '$P1'" >/dev/null
chk "K7 pause and reactivate leave the block in place"                    "$(as $P1 "update coaches set active = true where profile_id = '$P1' returning active")|$(CARD $V $C1)" "t|none"
chk "K8 the coach still sees their own profile and the block"             "$(as $P1 "select (blocked_at is not null)::text from coaches where profile_id = '$P1'")|$(CARD $P1 $C1)" "true|2|+96170111111"
chk "K9 a second block is refused"                                        "$(as $ADM "select admin_block_coach('$P1', 'again')")" "ERR already_blocked"
chk "K10 the block is logged"                                             "$(q "select count(*) from moderation_log where action = 'coach_block' and profile_id = '$P1'")" "1"
chk "K11 a new coach cannot create a row already blocked"                 "$(as $V "insert into coaches (profile_id, sports, price_usd, blocked_at) values ('$V', '{padel}', 10, now()) returning 1")" "ERR forbidden"
chk "K12 suspension lifted does not lift the block"                       "$(q "insert into account_suspensions (profile_id, reason) values ('$P1', 't')" >/dev/null; q "delete from account_suspensions where profile_id = '$P1'" >/dev/null; CARD $V $C1)" "none"
as $ADM "select admin_unblock_coach('$P1', 'verified')" >/dev/null
chk "K13 admin unblocks"                                                  "$(CARD $V $C1)" "2|+96170111111"
chk "K14 a second unblock is refused; both logged"                        "$(as $ADM "select admin_unblock_coach('$P1', 'x')")|$(q "select count(*) from moderation_log where action in ('coach_block', 'coach_unblock') and profile_id = '$P1'")" "ERR not_blocked|2"

# --- C-2: club visibility changes
q "update clubs set active = false where id = '$CED'" >/dev/null
chk "U1 Cedars unpublished: C2 (only there) hidden, number included"      "$(CARD $V $C2)|$(as $V "select count(*) from coaches where whatsapp like '%222222'")" "none|0"
chk "U2 C1 still listed through Tripoli, Cedars left off its page"        "$(CARD $V $C1)|$(ATC $V $CED)|$(AV $V $C1 $CED)" "1|+96170111111|0|0"
chk "U3 the coach-club row for the unpublished club is not readable"      "$(as $V "select count(*) from coach_clubs where club_id = '$CED'")" "0"
chk "U4 Cedars staff still see their coaches there"                       "$(ATC $REC $CED)" "2"
q "update clubs set active = true where id = '$CED'" >/dev/null
DEMO true
chk "Y1 demo clubs hidden: no coach listed to a player"                   "$(DIR $V)|$(CARD $V $C1)|$(as $V "select count(*) from coaches")" "-|none|0"
chk "Y2 demo clubs hidden: a club member still sees their club's coaches" "$(ATC $REC $CED)" "2"
DEMO false

# --- my_clubs and the person's own membership rows (review of #458, Aux)
MC() { as $1 "select count(*) || '|' || (select count(*) from club_staff where profile_id = '$1') from my_clubs()"; }
chk "M1 members list their clubs and read their own rows"                 "$(MC $REC)|$(MC $MAN)|$(MC $OWN)" "1|1|2|2|2|2"
q "insert into account_suspensions (profile_id, reason) values ('$REC', 't'), ('$MAN', 't')" >/dev/null
chk "M2 suspended: no club listed, no own rows read"                      "$(MC $REC)|$(MC $MAN)" "0|0|0|0"
chk "M3 others unaffected"                                                "$(MC $OWN)|$(MC $OTH)" "2|2|1|1"
q "delete from account_suspensions where profile_id in ('$REC', '$MAN')" >/dev/null
chk "M4 restored: listed again"                                           "$(MC $REC)|$(MC $MAN)" "1|1|2|2"
q "insert into account_deletions (subject_id, requested_via, status, closing_at) values ('$OWN', 'app', 'closing', now())" >/dev/null
chk "M5 owner under closure: nothing listed"                              "$(MC $OWN)" "0|0"
q "update account_deletions set status = 'cancelled', cancelled_at = now() where subject_id = '$OWN'" >/dev/null
chk "M6 closure cancelled: listed again"                                  "$(MC $OWN)" "2|2"
q "delete from club_staff where profile_id = '$REC'" >/dev/null
chk "M7 removed: nothing"                                                 "$(MC $REC)" "0|0"
q "update club_staff set role = 'receptionist' where profile_id = '$MAN' and club_id = '$CED'" >/dev/null
chk "M8 demoted: the new role listed"                                     "$(as $MAN "select string_agg(role, ',' order by role) from my_clubs()")" "owner,receptionist"
chk "M9 a player has no clubs and no rows"                                "$(MC $V)" "0|0"
chk "M10 admin reads team rows through the admin policy"                  "$([ "$(as $ADM "select count(*) from club_staff")" -gt 0 ] && echo yes)" "yes"
chk "M11 a suspended member cannot read the team list either"             "$(q "insert into account_suspensions (profile_id, reason) values ('$OTH', 't')" >/dev/null; as $OTH "select count(*) from club_staff")" "0"

# --- last: a fixture's retirement cannot be undone
q "delete from account_suspensions where profile_id = '$OTH'" >/dev/null
q "update clubs set active = false, fixture_generation = 'dfx-090-club.1-g98', fixture_retired_at = now() where id = '$TRI'" >/dev/null
chk "R1 retired fixture club: left off the page and the directory"        "$(CARD $V $C1)|$(DIR $V)|$(ATC $V $TRI)" "1|+96170111111|1,2|0"
chk "R2 retired fixture: its former staff do not see it on the page"     "$(CARD $OTH $C1)" "1|+96170111111"
chk "R3 retired fixture (permanent): own rows unreadable; my_clubs leaves it out (Paul, 13 Dec); every club read refused" "$(MC $OTH)|$(as $OTH "select count(*) from coaches_at_club('$TRI')")" "0|0|0"
echo "coach_visibility: $((n-fails)) of $n"
[ $fails -eq 0 ] && echo "COACH VISIBILITY: PASS" || { echo "COACH VISIBILITY: FAIL"; exit 1; }
