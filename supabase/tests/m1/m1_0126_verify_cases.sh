#!/usr/bin/env bash
# The 0126 verification files on a scratch database built like staging at row 5 (0001-0126, demo seed, one player
# booking), LOCAL ONLY / CI:
#   supabase/live/m1_0126_postcheck.sql (Q4 corrected 9 Dec after staging run #330), supabase/live/m1_0126_state.sql
#   (the state the reviewed migrations produce) and supabase/live/m1_0126_probes.sql (behaviour, rolled back).
# Pins: the original Q4 stops on push_category / push_text exactly as on staging; the corrected Q4 passes, exempting only
# those two by exact signature and body; any other mention of either table (plain, qualified, quoted, upper case, dynamic
# SQL, query_to_xml, a statement or a category word in a literal, a comment), a changed body of either exempt function, or
# another signature of the same name still stops Q4; every planted drift stops the state check; the probes make their
# own club, court, booking and payment and fail on missing data (naming the step), a broken desk function, a staff read
# and a staff cancel; they pass under staging's real demo-club settings (at the desk: the cause of run #331) and under
# (12 Dec, WS5) every day is the CLUB's day (Asia/Beirut): the fixture booking at noon on day 2, the blocks from day 3,
# so the setup and K6/K7 hold at any hour (they failed late in the UTC day, when the club's date is already tomorrow).
# limited hours, a short booking window, another time zone, hidden demo clubs and fully blocked demo courts, where the
# previous probes (8bb968f8) stopped; and they leave the database exactly as they found it.
#   PSQL="sudo -u postgres psql" bash supabase/tests/m1/m1_0126_verify_cases.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_m1_0126v
POST=supabase/live/m1_0126_postcheck.sql; STATE=supabase/live/m1_0126_state.sql; PROBES=supabase/live/m1_0126_probes.sql
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null 2>&1' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF < "0127_"'); do
  $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "BUILD FAILED: $f"; exit 2; }
done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
PL=a1000000-0000-4000-8000-000000000001; BK=b1000000-0000-4000-8000-000000000001
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<SQL || { echo "SETUP FAILED"; exit 2; }
create schema staging_meta;
create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text);
insert into staging_meta.applied (name, sha) select substring(f from '[^/]+$'), '0000000' from (values ('0123_booking_confirmations.sql'), ('0124_push_infrastructure.sql')) v(f);
insert into staging_meta.applied (name, sha, applied_at) values ('0125_m1_expand.sql', '7554922', now() - interval '1 hour'), ('0126_m1_restrict.sql', '7554922', now());
insert into auth.users (id, phone) values ('$PL', '+96171990101');
update profiles set name = 'zz verify', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$PL';
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
-- club-local 10:00 two days ahead (F-TW1): "now + 2 days" fell outside the club's hours late in the evening (SETUP FAILED
-- from 23:00 Beirut, CI #393/#395 at 21:58 and 22:10 UTC)
select '$BK', c.club_id, c.id, '$PL', ((now() at time zone 'Asia/Beirut')::date + 2 + time '10:00') at time zone 'Asia/Beirut',
       ((now() at time zone 'Asia/Beirut')::date + 2 + time '11:00') at time zone 'Asia/Beirut',
       'confirmed', 'app', '$PL', 20, 1 from courts c where c.name = 'Padel 1';
SQL

fails=0; n=0
ok() { n=$((n+1)); echo "ok    $1"; }
bad() { n=$((n+1)); fails=$((fails+1)); echo "FAIL  $1"; [ -n "${2:-}" ] && echo "$2" | sed 's/^/        | /'; }
# rows item|detail|verdict of a status file, read only, optionally after SQL planted in the same transaction (rolled back)
rows() { local file=$1 plant=${2:-}
  { echo "begin;"; echo "$plant"; cat "$file"; echo "rollback;"; } \
    | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|'; }
stops() { echo "$1" | awk -F'|' '$NF != "OK" { print $1 }' | cut -c1-2 | paste -sd' ' -; }
pstops() { echo "$1" | awk -F'|' '$NF != "OK" { print $1 }'; }
probes() { { echo "begin;"; echo "${1:-}"; cat $PROBES; echo "rollback;"; } | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|'; }
q4() { echo "$1" | grep '^Q4' | awk -F'|' '{ print $2 }'; }
census() { $PSQL -d $DB -X -At -c "select (select count(*) from auth.users) || '/' || (select count(*) from club_staff) || '/' || (select count(*) from bookings) || '/' || (select count(*) from payments) || '/' || (select count(*) from profiles) || '/' || (select count(*) from clubs) || '/' || (select count(*) from courts) || '/' || (select count(*) from price_rules) || '/' || md5(coalesce((select string_agg(row(b.*)::text, ',' order by b.id) from bookings b), ''))"; }

# --- the staging failure, reproduced, and the correction
ORIG="select 'Q4o', coalesce((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')), 'none');"
o=$(echo "$ORIG" | $PSQL -d $DB -X -At -F'|' 2>&1)
[ "$o" = "Q4o|expire_stale_holds move_price_plan push_category push_text" ] && ok "R1 the original Q4 lists push_category and push_text, as on staging (#330)" || bad "R1 original Q4" "$o"
r=$(rows $POST)
[ "$(echo "$r" | wc -l)" = 4 ] && [ -z "$(stops "$r")" ] && ok "R2 corrected postcheck: Q1-Q4 all OK" || bad "R2 corrected postcheck" "$r"
[ "$(q4 "$r")" = "expire_stale_holds move_price_plan; exempt (0124's reviewed bodies): push_category(text) push_text(text,boolean)" ] \
  && ok "R3 Q4 lists the two readers and the two exempt functions by signature" || bad "R3 Q4 detail" "$(q4 "$r")"
r=$(rows $STATE)
[ "$(echo "$r" | wc -l)" = 5 ] && [ -z "$(stops "$r")" ] && ok "R4 state check: V1-V5 all OK" || bad "R4 state check" "$r"
before=$(census)
p=$(probes)
[ "$(echo "$p" | wc -l)" = 8 ] && [ -z "$(pstops "$p")" ] \
  && echo "$p" | grep -q "^the owner reads that booking and payment through the tables|1 booking, 1 payment|OK$" \
  && echo "$p" | grep -q "^staff cannot read that booking through the table|0 rows|OK$" \
  && echo "$p" | grep -q "^staff cannot read that payment through the table|0 rows|OK$" \
  && echo "$p" | grep -q "^staff sees that booking through desk_bookings|1 rows|OK$" \
  && echo "$p" | grep -q "^staff sees that payment's state through desk_payment_states|paid|OK$" \
  && echo "$p" | grep -q "^staff cancel_booking on it gets not_found|not_found|OK$" \
  && echo "$p" | grep -q "^the booking is unchanged after that attempt|unchanged|OK$" \
  && ok "R5 probes: eight rows OK on their own booking and payment (owner 1/1; staff 0/0 through the tables, 1 through desk_bookings, paid through desk_payment_states; cancel not_found; unchanged)" || bad "R5 probes" "$p"
[ "$(census)" = "$before" ] && ok "R6 the probes left nothing behind (users/staff/bookings/payments/profiles/clubs/courts/price rules, bookings hash: $before)" || bad "R6 probes residue" "$before -> $(census)"

# --- Q4 still catches every real read (each planted in a transaction that is rolled back)
plant_q4() {   # <label> <function sql> <name expected among the readers>
  local label=$1 sql=$2 name=${3:-zz_probe} r d
  r=$(rows $POST "$sql"); d=$(q4 "$r")
  echo "$r" | grep '^Q4' | grep -q '|STOP$' && echo "${d%%;*}" | grep -qw "$name" && ok "Q4 $label: STOP, $name listed" || bad "Q4 $label" "$r"
}
plant_q4 "a plain read"               "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from bookings \$f\$;"
plant_q4 "a schema-qualified read"    "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from public.payments \$f\$;"
plant_q4 "a quoted identifier"        "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from \"bookings\" \$f\$;"
plant_q4 "an upper-case read"         "create function zz_probe() returns bigint language sql as \$f\$ SELECT count(*) FROM BOOKINGS \$f\$;"
plant_q4 "dynamic SQL in a literal"   "create function zz_probe() returns bigint language plpgsql as \$f\$ declare n bigint; begin execute 'select count(*) from bookings' into n; return n; end \$f\$;"
plant_q4 "dynamic SQL, exact literal" "create function zz_probe() returns bigint language plpgsql as \$f\$ declare n bigint; begin execute format('select count(*) from %I', 'bookings') into n; return n; end \$f\$;"
plant_q4 "query_to_xml"               "create function zz_probe() returns xml language sql as \$f\$ select query_to_xml('select * from payments', true, false, '') \$f\$;"
plant_q4 "a statement in a literal"   "create function zz_probe() returns text language sql as \$f\$ select 'select * from bookings'::text \$f\$;"
plant_q4 "a read next to the literal" "create function zz_probe(k text) returns text language sql as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;"
plant_q4 "a comment naming the table" "create function zz_probe() returns int language plpgsql as \$f\$ begin return 1; -- not bookings
end \$f\$;"
plant_q4 "only a category literal (another function: no general exemption)" "create function zz_probe(k text) returns text language sql immutable as \$f\$ select case when k = 'x' then 'payments' end \$f\$;"
plant_q4 "push_category with another body" "create or replace function push_category(p_kind text) returns text language sql immutable set search_path = public as \$f\$ select case when p_kind = 'booking_confirmed' then 'bookings' end \$f\$;" push_category
plant_q4 "push_text, same body, now volatile" "alter function push_text(text, boolean) volatile;" push_text
plant_q4 "another push_category signature" "create function push_category(p_kind text, p_x int) returns text language sql immutable as \$f\$ select case when p_x = 1 then 'bookings' end \$f\$;" push_category
r=$(rows $POST "create function zz_probe() returns bigint language sql security definer as \$f\$ select count(*) from bookings \$f\$;")
echo "$r" | grep '^Q4' | grep -q '|OK$' && ! echo "$r" | grep -q zz_probe && ok "Q4 a SECURITY DEFINER reader: not listed (unchanged: Q4 is about invoker functions)" || bad "Q4 definer reader" "$r"

# --- the state check and the probes catch drift (rolled back)
plant_state() {   # <label> <sql> <file> <expected stopped rows>
  local r s; r=$(rows "$3" "$2"); s=$(stops "$r")
  [ "$s" = "$4" ] && ok "$1: stops $4" || bad "$1: wanted $4, got ${s:-none}" "$r"
}
plant_state "S1 a staff read policy on bookings"      "create policy \"bookings: read staff\" on bookings for select using (is_staff_of(club_id));" $STATE V3
plant_state "S1b the same, postcheck"                  "create policy \"bookings: read staff\" on bookings for select using (is_staff_of(club_id));" $POST Q1
plant_state "S2 cancel_booking back to invoker"        "alter function cancel_booking(uuid, boolean) security invoker;" $STATE V2
plant_state "S3 visitors may call cancel_booking"      "grant execute on function cancel_booking(uuid, boolean) to anon;" $STATE V2
plant_state "S4 a guard back to invoker"               "alter function reject_block_over_booking() security invoker;" $STATE V4
plant_state "S4b the same, postcheck (Q4 then lists it too)" "alter function reject_block_over_booking() security invoker;" $POST "Q3 Q4"
plant_state "S5 a later migration recorded"            "insert into staging_meta.applied (name, sha) values ('0127_booking_cutoff_snapshot.sql', '7554922');" $STATE V1
plant_state "S6 0126 recorded from another commit"     "update staging_meta.applied set sha = 'deadbee' where name = '0126_m1_restrict.sql';" $STATE V1
plant_state "S6b 0126 recorded before 0125"           "update staging_meta.applied set applied_at = now() - interval '2 hours' where name = '0126_m1_restrict.sql';" $STATE V1
plant_state "S7 row security off on payments"          "alter table payments disable row level security;" $STATE V3
plant_state "S8 push_category changed to read bookings" "create or replace function push_category(p_kind text) returns text language sql immutable set search_path = public as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;" $STATE V5
plant_state "S8b the same, postcheck"                  "create or replace function push_category(p_kind text) returns text language sql immutable set search_path = public as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;" $POST Q4
probe_ctl() {   # <label> <planted sql> <rows that must STOP, by number, space separated>
  local p got want=$3; p=$(probes "$2")
  got=$(echo "$p" | awk -F'|' '$NF != "OK"' | while IFS='|' read -r item rest; do
    case "$item" in setup*) echo 1;; "the owner reads"*) echo 2;; "staff cannot read that booking"*) echo 3;; "staff cannot read that payment"*) echo 4;;
      "staff sees that booking"*) echo 5;; "staff sees that payment"*) echo 6;; "staff cancel_booking"*) echo 7;; "the booking is unchanged"*) echo 8;; *) echo "?";; esac; done | paste -sd' ' -)
  [ "$(echo "$p" | wc -l)" = 8 ] && [ "$got" = "$want" ] && ok "$1: rows $want STOP" || bad "$1: wanted rows $want STOP, got ${got:-none}" "$p"
}
DESK_RET="table (id uuid, court_id uuid, player_id uuid, guest_name text, guest_phone text, start_at timestamptz, end_at timestamptz, status text, source text, credit_tx_id uuid, price_usd numeric, fee_usd numeric, hold_expires_at timestamptz, cancelled_at timestamptz)"
probe_ctl "P1 missing test data (no booking can be made)" "alter table bookings add constraint zz_no_booking check (false) not valid;" "1 2 3 4 5 6 7 8"
probe_ctl "P2 missing test data (no club can be made)" "alter table clubs add constraint zz_no_club check (false) not valid;" "1 2 3 4 5 6 7 8"
probe_ctl "P2b missing test data (the payment is refused)" "alter table payments add constraint zz_no_payment check (false) not valid;" "1 2 3 4 5 6 7 8"
for step in "booking:alter table bookings add constraint zz_no_booking check (false) not valid;" "club:alter table clubs add constraint zz_no_club check (false) not valid;" "payment:alter table payments add constraint zz_no_payment check (false) not valid;"; do
  p=$(probes "${step#*:}"); echo "$p" | head -1 | grep -q "^setup: .*|${step%%:*}: .*zz_no_.*|STOP$" && ok "P2c the setup row names the failing step (${step%%:*}) and its error" || bad "P2c setup names ${step%%:*}" "$p"
done
probe_ctl "P3 a broken desk function (desk_bookings returns nothing)" "create or replace function desk_bookings(p_club uuid, p_from timestamptz, p_to timestamptz, p_court uuid default null) returns $DESK_RET language sql security definer set search_path = public as \$f\$ select null::uuid, null::uuid, null::uuid, null::text, null::text, null::timestamptz, null::timestamptz, null::text, null::text, null::uuid, null::numeric, null::numeric, null::timestamptz, null::timestamptz where false \$f\$;" "5"
probe_ctl "P4 a broken desk payment function" "create or replace function desk_payment_states(p_bookings uuid[]) returns table (booking_id uuid, status text, kind text) language sql security definer set search_path = public as \$f\$ select null::uuid, null::text, null::text where false \$f\$;" "6"
probe_ctl "P5 staff may read bookings through the table" "create policy \"bookings: read staff\" on bookings for select using (is_staff_of(club_id));" "3"
probe_ctl "P6 staff may read payments through the table" "create policy \"payments: read staff\" on payments for select using (is_staff_of(club_id));" "4"
probe_ctl "P7 staff may cancel another's booking" "create or replace function cancel_booking(p_booking uuid, p_club_caused boolean default false) returns void language plpgsql security definer set search_path = public as \$f\$ begin update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking; end \$f\$;" "7 8"
probe_ctl "P8 the owner cannot read (the owner policy dropped: row 2 is not vacuous)" "drop policy \"bookings: read own\" on bookings;" "2"
# --- staging's real settings and other restrictive ones: the probes (own club) pass; the previous probes (8bb968f8) did not
OLD_PROBES=supabase/tests/m1/fixtures/m1_0126_probes_8bb968f8.sql; [ -s "$OLD_PROBES" ] || OLD_PROBES=
old_probes() { { echo "begin;"; echo "${1:-}"; cat "$OLD_PROBES"; echo "rollback;"; } | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|'; }
AT_DESK="update clubs set payment_mode = 'at_desk' where slug = 'batroun';"
if [ -n "$OLD_PROBES" ]; then
  p=$(old_probes "$AT_DESK")
  echo "$p" | head -1 | grep -q "|booking: outside_opening_hours|STOP$" && [ "$(echo "$p" | grep -c '|STOP$')" = 8 ] \
    && ok "K0 the previous probes, with the demo club at the desk (staging's setting): setup STOP 'booking: outside_opening_hours', as in run #331" || bad "K0 run #331 reproduced" "$p"
  p=$( { echo "begin;"; echo "$AT_DESK"; echo "insert into auth.users (id, phone) values ('c1000000-0000-4000-8000-000000000001', '+96171990777');";
         echo "update profiles set name='zz', rules_accepted_at=now(), age_confirmed_at=now(), age_confirmed_via='app' where id='c1000000-0000-4000-8000-000000000001';";
         echo "insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd) select 'c2000000-0000-4000-8000-000000000001', club_id, id, 'c1000000-0000-4000-8000-000000000001', ((current_date + 5) + time '10:00') at time zone 'Asia/Beirut', ((current_date + 5) + time '11:00') at time zone 'Asia/Beirut', 'confirmed', 'app', 'c1000000-0000-4000-8000-000000000001', 20, 1 from courts where name = 'Padel 2';";
         echo "\\set ON_ERROR_STOP 0"; echo "insert into payments (booking_id, club_id, profile_id, provider, amount_usd, fee_usd, total_usd, status) select 'c2000000-0000-4000-8000-000000000001', club_id, 'c1000000-0000-4000-8000-000000000001', 'simulated', 20, 1, 21, 'paid' from bookings where id = 'c2000000-0000-4000-8000-000000000001';"; echo "rollback;"; } | $PSQL -d $DB -X -q 2>&1 )
  echo "$p" | grep -q "wrong_payment_mode" && ok "K0b the hidden cause: at an open hour the payment is refused (wrong_payment_mode) for an at-desk club" || bad "K0b wrong_payment_mode" "$p"
else bad "K0 the fixture with the previous probes (8bb968f8) is missing"; fi
probes_pass() {   # <label> <planted staging-like settings>
  local p; p=$(probes "$2")
  [ "$(echo "$p" | wc -l)" = 8 ] && [ -z "$(pstops "$p")" ] && ok "$1: all eight probes OK" || bad "$1" "$p"
}
probes_pass "K1 the demo club at the desk (staging, run #331)" "$AT_DESK"
probes_pass "K2 the demo club open 18:00-20:00 only, 90-minute grid and bookings" "update clubs set open_time = '18:00', close_time = '20:00', slot_minutes = 90, min_booking_minutes = 90, max_booking_minutes = 90 where slug = 'batroun';"
probes_pass "K3 the demo club books 1 day ahead at most, one upcoming booking at most" "update clubs set booking_window_days = 1, max_upcoming_bookings = 1 where slug = 'batroun';"
probes_pass "K4 the demo club in another time zone (UTC+14)" "update clubs set timezone = 'Pacific/Kiritimati' where slug = 'batroun';"
probes_pass "K5 demo clubs hidden (hide_demo_clubs)" "insert into app_settings (key, value) values ('hide_demo_clubs', 'true') on conflict (key) do update set value = 'true';"
probes_pass "K6 every demo court blocked for 30 days (from club day 3: the fixture booking is on club day 2)" "insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) select club_id, id, ((now() at time zone 'Asia/Beirut')::date + 3)::timestamp at time zone 'Asia/Beirut', ((now() at time zone 'Asia/Beirut')::date + 33)::timestamp at time zone 'Asia/Beirut', 'zz', '$PL' from courts;"
probes_pass "K7 all of K1-K6 at once" "$AT_DESK update clubs set open_time = '18:00', close_time = '20:00', slot_minutes = 90, min_booking_minutes = 90, max_booking_minutes = 90, booking_window_days = 1, max_upcoming_bookings = 1, timezone = 'Pacific/Kiritimati' where slug = 'batroun'; insert into app_settings (key, value) values ('hide_demo_clubs', 'true') on conflict (key) do update set value = 'true'; insert into blocks (club_id, court_id, start_at, end_at, reason, created_by) select club_id, id, ((now() at time zone 'Asia/Beirut')::date + 3)::timestamp at time zone 'Asia/Beirut', ((now() at time zone 'Asia/Beirut')::date + 33)::timestamp at time zone 'Asia/Beirut', 'zz', '$PL' from courts;"
[ "$(census)" = "$before" ] && ok "P9 nothing left behind by the controls" || bad "P9 residue" "$before -> $(census)"
r=$(rows $POST); [ -z "$(stops "$r")" ] && r=$(rows $STATE) && [ -z "$(stops "$r")" ] && ok "P10 after all controls: postcheck and state check OK again" || bad "P10 after controls" "$r"

echo "$((n-fails)) passed, $fails failed"
[ $fails -eq 0 ]
