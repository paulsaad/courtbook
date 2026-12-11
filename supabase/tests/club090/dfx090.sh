#!/usr/bin/env bash
# dfx-090-club.1 (supabase/fixtures/dfx-090-club), rehearsed on a scratch copy of club090 (build.sh). LOCAL ONLY: the
# loader refuses any database that is not a marked club090 copy; nothing here can reach staging.
#   L  load, verify (V1–V4), refusals, nothing outside the fixture touched
#   S  a session on lane A leaves lane I exactly as loaded; C7 (a role removed mid-session) closes that desk only
#   R  retirement: no role, no account, hidden; every client-executable read path, the tables and the admin lists exclude
#      it; a retired account's token reads nothing; ledger and access log unchanged; retiring again changes nothing
#   G  the next generation: fresh ids, verified, retired      I  a load and a retirement killed half way: nothing
#      changed, the rerun finishes                             D  everything outside the fixtures identical at the end
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/dfx090.sh
#   CONTROL=nogate    the platform read gate without the retired check   → R5 must FAIL (an admin reads the overview)
#   CONTROL=nopolicy  the clubs read policy without the retired check    → R6 must FAIL (an admin reads the club row)
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_dfx; F=supabase/fixtures/dfx-090-club
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1; rm -f /tmp/dfx090_*' EXIT
case "${CONTROL:-}" in
  nogate)   $PSQL -X -q -d $T -c "create or replace function club_rank_at_least(p_club uuid, p_min int) returns boolean language sql stable security definer set search_path = public as \$\$ select club_rank(p_club) >= p_min or is_admin() \$\$" >/dev/null ;;
  nopolicy) $PSQL -X -q -d $T -c "drop policy \"clubs: read\" on clubs; create policy \"clubs: read\" on clubs for select using (club_readable_by_me(id, is_demo))" >/dev/null ;;
  '') ;; *) echo "unknown control"; exit 2 ;;
esac
MARK="set courtbook.fixture_target = 'local-disposable'"   # the loader's target mark, set in the loading session itself
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT|^NOTICE' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-60; }
load() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=$1 -v t0="$2" -c "$MARK" -f $F/load.sql 2>&1 | grep -E 'ERROR|loaded' | sed 's/^.*ERROR:  /ERR /; s/^.*NOTICE:  //' | cut -c1-140; }
verify() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=$1 -v t0="$2" -f $F/verify.sql 2>&1 | grep -oE 'verify: [0-9]+ of [0-9]+ checks (passed|failed)'; }
retire() { $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=$1 -c "$MARK" -f $F/retire.sql 2>&1 | grep -E 'ERROR|retired|nothing to do' | sed 's/^.*ERROR:  /ERR /; s/^.*NOTICE:  //' | cut -c1-140; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
ADM=c9000000-0000-4000-8000-00000000a005; PLY=c9000000-0000-4000-8000-00000000a006; OWNC=c9000000-0000-4000-8000-00000000a001
T1=$(q "select to_char(((now() at time zone 'Asia/Beirut')::date + 1) + time '10:00', 'YYYY-MM-DD HH24:MI')")
T2=$(q "select to_char(((now() at time zone 'Asia/Beirut')::date + 2) + time '09:00', 'YYYY-MM-DD HH24:MI')")
T3=$(q "select to_char(((now() at time zone 'Asia/Beirut')::date + 3) + time '11:00', 'YYYY-MM-DD HH24:MI')")
# everything that is not the fixture's: clubs, courts, prices, bookings, ledger, drawers, staff, access log, settings, accounts
OUTSIDE() { q "select md5(concat_ws('|',
  (select md5(string_agg(to_jsonb(c)::text, ',' order by id)) from clubs c where fixture_generation is null),
  (select md5(string_agg(to_jsonb(k)::text, ',' order by k.id)) from courts k join clubs c on c.id = k.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(p)::text, ',' order by p.id)) from price_rules p join clubs c on c.id = p.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(b)::text, ',' order by b.id)) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from club_ledger l join clubs c on c.id = l.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(s)::text, ',' order by s.id)) from cash_sessions s join clubs c on c.id = s.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(s)::text, ',' order by s.club_id, s.profile_id)) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from club_access_log l join clubs c on c.id = l.club_id where c.fixture_generation is null),
  (select md5(string_agg(to_jsonb(a)::text, ',' order by key)) from app_settings a),
  (select count(*)::text from auth.users where email not like 'club.%@courtbook.test')))"; }
O0=$(OUTSIDE)

echo "== L. load and verify"
chk "L1 generation 1 loads (one transaction) and verifies: every starting record, role, rule, lane and phone (V1–V4)" "$(load 1 "$T1" | grep -c 'g1 loaded') $(verify 1 "$T1")" "1 verify: 40 of 40 checks passed"
chk "L2 nothing outside the fixture changed" "$(OUTSIDE)" "$O0"
chk "L3 refused: the same generation again; the next while this one is live; T not on the hour; T after 14:00" \
  "$(load 1 "$T2" | grep -o 'generation 1 exists') | $(load 2 "$T2" | grep -o 'an earlier generation is not retired yet') | $(load 2 "${T2%:*}:30" | grep -o 'T must be on the hour') | $(load 2 "${T2% *} 15:00" | grep -o 'T must be on the hour')" \
  "generation 1 exists | an earlier generation is not retired yet | T must be on the hour | T must be on the hour"
chk "L4 refused in a database that is not a marked club090 copy (nothing written)" \
  "$($PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=7 -v t0="$T2" -f $F/load.sql 2>&1 | grep -o 'refusing: dfx-090-club.1 loads only into a marked local scratch copy') $(q "select count(*) from clubs where fixture_generation like '%-g7'")" \
  "refusing: dfx-090-club.1 loads only into a marked local scratch copy 0"
ACC() { q "select id from auth.users where email = '$1.g$2@courtbook.test'"; }
CED1=$(q "select id from clubs where slug = 'fx-cedars-g1'"); RA=$(ACC club.reception.a 1); RI=$(ACC club.reception.i 1); XA=$(ACC club.revoked.a 1); XI=$(ACC club.revoked.i 1); M1=$(ACC club.manager 1)

echo "== S. a session on lane A; lane I untouched; C7"
LANE_I() { q "select md5(concat_ws('|',
  (select md5(string_agg(to_jsonb(b)::text, ',' order by b.id)) from bookings b join courts k on k.id = b.court_id where b.club_id = '$CED1' and k.name in ('Padel 3', 'Padel 4', 'Tennis 2')),
  (select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from club_ledger l join bookings b on b.id = l.booking_id join courts k on k.id = b.court_id where b.club_id = '$CED1' and k.name in ('Padel 3', 'Padel 4', 'Tennis 2')),
  (select md5(string_agg(to_jsonb(s)::text, ',' order by s.id)) from cash_sessions s where s.club_id = '$CED1' and s.opened_by = '$RI')))"; }
LI0=$(LANE_I)
B1A=$(q "select b.id from bookings b join courts k on k.id = b.court_id where b.club_id = '$CED1' and k.name = 'Padel 1' and b.guest_name = 'Sami Test'")
B4A=$(q "select b.id from bookings b join courts k on k.id = b.court_id where b.club_id = '$CED1' and k.name = 'Padel 1' and b.guest_name = 'Karim Test'")
B8A=$(q "select b.id from bookings b join courts k on k.id = b.court_id where b.club_id = '$CED1' and k.name = 'Padel 1' and b.guest_name = 'Cancel Test'")
E2=$(q "select max(id) from club_ledger where booking_id = '$B4A'")
chk "S1 lane A's receptionist: F1 collects B1, F3 voids B4's second entry (charged twice), F4 the same void again is refused, K9 cancels B8" \
  "$(as $RA "select outstanding_cents from record_reception_payment('$B1A', 3600, 'cash', gen_random_uuid(), 3600, 0)") $(as $RA "select void_reception_payment($E2, 'charged twice', gen_random_uuid()) is not null") $(as $RA "select void_reception_payment($E2, 'charged twice', gen_random_uuid())" | cut -c1-15) $(as $RA "select club_cancel_booking('$B8A', true) is not null")" \
  "0 t ERR already_voi t"
chk "S2 lane I is exactly as loaded (bookings, ledger, drawer)" "$(LANE_I)" "$LI0"
O1=$(ACC club.owner 1)
C7R=$(as $O1 "select club_remove_member('$CED1', '$XA') is not null")   # C7: lane A's X role removed (the owner's own path: logged)
chk "S3 C7: lane A's X removed (logged); it reads nothing (my clubs, the day's money, the calendar); lane I's X still works" \
  "$C7R $(q "select count(*) from club_access_log where club_id = '$CED1' and action = 'removed' and subject = '$XA'") $(as $XA "select count(*) from my_clubs()") $(as $XA "select count(*) from club_money_day('$CED1', current_date)") $(as $XA "select count(*) from desk_bookings('$CED1', now(), now() + interval '1 day', null)") $(as $XI "select count(*) from my_clubs()")" \
  "t 1 0 ERR forbidden ERR forbidden 1"

echo "== R. retirement"
LEDGER() { q "select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) || ' ' || count(*) from club_ledger l join clubs c on c.id = l.club_id where c.fixture_generation = 'dfx-090-club.1-g$1'"; }
LOG() { q "select md5(string_agg(to_jsonb(l)::text, ',' order by l.id)) from club_access_log l join clubs c on c.id = l.club_id where c.fixture_generation = 'dfx-090-club.1-g$1' and l.id <= $2"; }
LMAX=$(q "select coalesce(max(id), 0) from club_access_log"); LG0=$(LEDGER 1); AL0=$(LOG 1 $LMAX)
chk "R1 generation 1 retires (one transaction)" "$(retire 1 | grep -oE 'retired: 2 clubs hidden, 9 accounts closed and deleted')" "retired: 2 clubs hidden, 9 accounts closed and deleted"
chk "R2 no role, no account, no sign-in left; both clubs hidden and marked retired; no walk-in still ahead" \
  "$(q "select count(*) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation like '%-g1'") $(q "select count(*) from auth.users where email like 'club.%.g1@courtbook.test'") $(q "select count(*) from profiles where id in ('$RA', '$RI', '$M1')") $(q "select string_agg(distinct (active::text || '/' || (fixture_retired_at is not null)::text), ',') from clubs where fixture_generation like '%-g1'") $(q "select count(*) from bookings b join clubs c on c.id = b.club_id where c.fixture_generation like '%-g1' and b.status in ('confirmed', 'pending') and b.start_at > now()")" \
  "0 0 0 false/true 0"
chk "R3 the ledger is untouched (every row, same count) and every earlier access-log row is unchanged (C7's among them)" "$(LEDGER 1) $(LOG 1 $LMAX) $([ -n "$AL0" ] && [ "$LMAX" -gt 0 ] && echo nonempty)" "$LG0 $AL0 nonempty"
chk "R4 a retired account's token reads and does nothing (my clubs, money, calendar, a walk-in)" \
  "$(as $RA "select count(*) from my_clubs()") $(as $M1 "select count(*) from club_period_report('$CED1', current_date, current_date)") $(as $RA "select count(*) from desk_bookings('$CED1', now(), now() + interval '1 day', null)") $(as $RA "select count(*) from staff_book_req('$CED1', (select id from courts where club_id = '$CED1' and name = 'Squash'), now() + interval '2 days', now() + interval '2 days 1 hour', 'x', null, gen_random_uuid())" | cut -c1-13)" \
  "0 ERR forbidden ERR forbidden ERR forbidden"
# every client-executable function an admin, a player or a visitor can call without arguments, and every one taking a
# club id given a retired one: nothing names, lists or counts a retired fixture club
SCAN() {  # <role> <sub or empty>
  set -- "$1" "${2:-}"
  $PSQL -X -q -At -d $T -c "do \$\$ declare f record; out text; ids text[] := (select array_agg(id::text) || array_agg(slug) || array_agg(name) from clubs where fixture_retired_at is not null);
    hits text := ''; calls int := 0; club uuid := (select id from clubs where fixture_retired_at is not null order by slug limit 1); i text;
  begin
    for f in select p.oid::regprocedure::text sig, p.proname, p.pronargs, p.pronargdefaults, p.proargtypes, p.prorettype::regtype::text rt
               from pg_proc p join pg_namespace s on s.oid = p.pronamespace
              where s.nspname = 'public' and p.prokind = 'f' and p.prorettype <> 'trigger'::regtype and p.provolatile in ('s', 'i')
                and has_function_privilege('$1', p.oid, 'execute')
                and (p.pronargs - p.pronargdefaults = 0 or (p.pronargs >= 1 and p.proargtypes[0] = 'uuid'::regtype and p.pronargs - p.pronargdefaults = 1)) loop
      begin
        execute 'set local role $1'; perform set_config('request.jwt.claim.sub', '$2', true);
        if f.pronargs - f.pronargdefaults = 0 then execute format('select coalesce(string_agg(t::text, %L), %L) from (select * from %s()) t', ',', '', f.proname) into out;
        else execute format('select coalesce(string_agg(t::text, %L), %L) from (select * from %s(%L::uuid)) t', ',', '', f.proname, club) into out; end if;
        execute 'reset role'; calls := calls + 1;
        foreach i in array ids loop if position(lower(i) in lower(coalesce(out, ''))) > 0 then hits := hits || f.proname || ' '; end if; end loop;
      exception when others then execute 'reset role'; calls := calls + 1;
      end;
    end loop;
    raise notice 'scan % calls, hits [%]', calls, btrim(hits);
  end \$\$" 2>&1 | grep -oE 'scan [0-9]+ calls, hits \[[^]]*\]'; }
S_ADM=$(SCAN authenticated $ADM); S_PLY=$(SCAN authenticated $PLY); S_ANON=$(SCAN anon "")
chk "R5 every stable read an admin, a player and a visitor may call (no argument, or a club id = the retired club): none names, lists or counts it" \
  "$(echo "$S_ADM" | grep -oE 'hits \[[^]]*\]') $(echo "$S_PLY" | grep -oE 'hits \[[^]]*\]') $(echo "$S_ANON" | grep -oE 'hits \[[^]]*\]')" "hits [] hits [] hits []"
echo "     ($S_ADM; $S_PLY; $S_ANON)"
chk "R6 the tables read directly (clubs, courts, prices) by an admin, a player and a visitor: no row of a retired club" \
  "$(as $ADM "select count(*) from clubs where fixture_generation is not null") $(as $ADM "select count(*) from courts where club_id = '$CED1'") $(as $PLY "select count(*) from clubs where slug like 'fx-%'") $($PSQL -X -q -At -d $T -c "set role anon" -c "select count(*) from price_rules where club_id = '$CED1'")" "0 0 0 0"
chk "R7 the admin lists and platform money leave it out (onboarding list, owner preflight, balances, monthly summary)" \
  "$(as $ADM "select count(*) from admin_clubs_onboarding() where slug like 'fx-%'") $(as $ADM "select count(*) from club_ownership_preflight() where slug like 'fx-%'") $(as $ADM "select count(*) from club_balances() where club_name like 'Fixture%'") $(as $ADM "select count(*) from payments_summary(date_trunc('month', now())::date) where club_name like 'Fixture%'")" \
  "0 0 0 0"
chk "R8 retiring again changes nothing; a signed-in admin cannot even reach the row to un-retire it (0 rows; still retired)" \
  "$(retire 1 | grep -o 'already retired') $(as $ADM "with u as (update clubs set fixture_retired_at = null, active = true where id = '$CED1' returning 1) select count(*) from u") $(q "select fixture_retired_at is not null and not active from clubs where id = '$CED1'")" "already retired 0 t"

echo "== G. the next generation"
chk "G1 generation 2 loads and verifies after generation 1 is retired" "$(load 2 "$T2" | grep -c 'g2 loaded') $(verify 2 "$T2")" "1 verify: 40 of 40 checks passed"
chk "G2 fresh ids: no club, court, account or booking of generation 1 reused" \
  "$(q "select count(*) from (select id from clubs where fixture_generation like '%-g1' intersect select id from clubs where fixture_generation like '%-g2') x") $(q "select count(*) from courts k join clubs c on c.id = k.club_id where c.fixture_generation like '%-g2' and k.id in (select k2.id from courts k2 join clubs c2 on c2.id = k2.club_id where c2.fixture_generation like '%-g1')") $(q "select count(*) from auth.users where email like 'club.%.g2@courtbook.test' and id in ('$RA', '$RI', '$XA', '$XI', '$M1')")" \
  "0 0 0"
chk "G3 generation 2 retires" "$(retire 2 | grep -oE 'retired: 2 clubs hidden, 9 accounts closed and deleted')" "retired: 2 clubs hidden, 9 accounts closed and deleted"

echo "== I. interrupted half way"
# a load blocked on its price rules (another session holds the table), then killed: nothing of generation 3 remains
$PSQL -X -q -d $T -c "begin; lock table price_rules in access exclusive mode; select pg_sleep(6); commit;" >/dev/null 2>&1 & HOLD=$!
sleep 0.5
( $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=3 -v t0="$T3" -c "$MARK" -f $F/load.sql > /tmp/dfx090_i1 2>&1 & )
for i in $(seq 1 60); do [ "$(q "select count(*) from pg_stat_activity where datname = '$T' and wait_event_type = 'Lock' and pid <> pg_backend_pid()")" -ge 1 ] && break; sleep 0.1; done
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and wait_event_type = 'Lock' and pid <> pg_backend_pid()" >/dev/null
sleep 0.5; wait $HOLD 2>/dev/null
chk "I1 a load killed half way (after its clubs and courts, before its prices): no club, court, account or staff row of generation 3" \
  "$(q "select count(*) from clubs where slug like '%-g3'") $(q "select count(*) from auth.users where email like 'club.%.g3@courtbook.test'") $(grep -c 'terminat' /tmp/dfx090_i1 | awk '{print ($1 >= 1)}')" "0 0 1"
chk "I2 the rerun loads generation 3 and verifies" "$(load 3 "$T3" | grep -c 'g3 loaded') $(verify 3 "$T3")" "1 verify: 40 of 40 checks passed"
# a retirement blocked on deleting one account's sign-in (another session holds that row), then killed: nothing changed
X3=$(ACC club.revoked.i 3); ST3=$(q "select count(*) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation like '%-g3'")
$PSQL -X -q -d $T -c "begin; select 1 from auth.users where id = '$X3' for update; select pg_sleep(6); commit;" >/dev/null 2>&1 & HOLD=$!
sleep 0.5
( $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -v gen=3 -c "$MARK" -f $F/retire.sql > /tmp/dfx090_i3 2>&1 & )
for i in $(seq 1 60); do [ "$(q "select count(*) from pg_stat_activity where datname = '$T' and wait_event_type = 'Lock' and pid <> pg_backend_pid()")" -ge 1 ] && break; sleep 0.1; done
q "select pg_terminate_backend(pid) from pg_stat_activity where datname = '$T' and wait_event_type = 'Lock' and pid <> pg_backend_pid()" >/dev/null
sleep 0.5; wait $HOLD 2>/dev/null
chk "I3 a retirement killed half way (roles removed, accounts being closed): every role, account and the clubs exactly as before" \
  "$(q "select count(*) from club_staff s join clubs c on c.id = s.club_id where c.fixture_generation like '%-g3'") $(q "select count(*) from auth.users where email like 'club.%.g3@courtbook.test'") $(q "select bool_and(active and fixture_retired_at is null) from clubs where fixture_generation like '%-g3'")" \
  "$ST3 9 t"
chk "I4 the rerun retires it" "$(retire 3 | grep -oE 'retired: 2 clubs hidden, 9 accounts closed and deleted')" "retired: 2 clubs hidden, 9 accounts closed and deleted"

echo "== D. outside the fixtures"
chk "D1 three generations loaded, used, interrupted and retired: everything outside the fixtures is identical to the start" "$(OUTSIDE)" "$O0"

echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "DFX-090-CLUB.1 (local): PASS" || echo "DFX-090-CLUB.1 (local): FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
