#!/usr/bin/env bash
# The 0126 verification files on a scratch database built like staging at row 5 (0001-0126, demo seed, one player
# booking), LOCAL ONLY / CI:
#   supabase/live/m1_0126_postcheck.sql (Q4 corrected 9 Dec after staging run #330), supabase/live/m1_0126_state.sql
#   (the state the reviewed migrations produce) and supabase/live/m1_0126_probes.sql (behaviour, rolled back).
# Pins: the original Q4 stops on push_category / push_text exactly as on staging; the corrected Q4 passes and lists them
# as literal-only; every planted real read (plain, qualified, quoted, upper case, dynamic SQL, query_to_xml, a statement
# in a literal, a read next to the literal) still stops Q4; every planted drift stops the state check or the probes; and
# the probes leave the database exactly as they found it.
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
insert into staging_meta.applied (name, sha) values ('0125_m1_expand.sql', '7554922'), ('0126_m1_restrict.sql', '7554922');
insert into auth.users (id, phone) values ('$PL', '+96171990101');
update profiles set name = 'zz verify', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id = '$PL';
insert into bookings (id, club_id, court_id, player_id, start_at, end_at, status, source, created_by, price_usd, fee_usd)
select '$BK', c.club_id, c.id, '$PL', date_trunc('hour', now()) + interval '2 days', date_trunc('hour', now()) + interval '2 days 1 hour',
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
q4() { echo "$1" | grep '^Q4' | awk -F'|' '{ print $2 }'; }
census() { $PSQL -d $DB -X -At -c "select (select count(*) from auth.users) || '/' || (select count(*) from club_staff) || '/' || (select count(*) from bookings where status = 'confirmed') || '/' || (select count(*) from profiles)"; }

# --- the staging failure, reproduced, and the correction
ORIG="select 'Q4o', coalesce((select string_agg(p.proname, ' ' order by p.proname) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and not p.prosecdef and (p.prosrc ~* '\mbookings\M' or p.prosrc ~* '\mpayments\M')), 'none');"
o=$(echo "$ORIG" | $PSQL -d $DB -X -At -F'|' 2>&1)
[ "$o" = "Q4o|expire_stale_holds move_price_plan push_category push_text" ] && ok "R1 the original Q4 lists push_category and push_text, as on staging (#330)" || bad "R1 original Q4" "$o"
r=$(rows $POST)
[ "$(echo "$r" | wc -l)" = 4 ] && [ -z "$(stops "$r")" ] && ok "R2 corrected postcheck: Q1-Q4 all OK" || bad "R2 corrected postcheck" "$r"
[ "$(q4 "$r")" = "reading: expire_stale_holds move_price_plan; only the literal 'bookings'/'payments', no dynamic SQL: push_category push_text" ] \
  && ok "R3 Q4 lists the two readers and the two literal-only functions" || bad "R3 Q4 detail" "$(q4 "$r")"
r=$(rows $STATE)
[ "$(echo "$r" | wc -l)" = 5 ] && [ -z "$(stops "$r")" ] && ok "R4 state check: V1-V5 all OK" || bad "R4 state check" "$r"
before=$(census)
p=$({ echo "begin;"; cat $PROBES; echo "rollback;"; } | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|')
[ "$(echo "$p" | wc -l)" = 3 ] && [ -z "$(stops "$p")" ] && echo "$p" | grep -q "^staff cannot cancel another's booking through cancel_booking|not_found|OK$" \
  && ok "R5 probes: three rows OK (staff 0 rows through the table; cancel of another's booking: not_found)" || bad "R5 probes" "$p"
[ "$(census)" = "$before" ] && ok "R6 the probes left nothing behind (users/staff/bookings/profiles $before)" || bad "R6 probes residue" "$before -> $(census)"

# --- Q4 still catches every real read (each planted in a transaction that is rolled back)
plant_q4() {   # <label> <function body sql> <expect: reading|literal>
  local label=$1 sql=$2 want=$3 r d
  r=$(rows $POST "$sql"); d=$(q4 "$r")
  if [ "$want" = reading ]; then
    echo "$r" | grep '^Q4' | grep -q '|STOP$' && echo "$d" | grep -q "^reading: [^;]*zz_probe" && ok "Q4 $label: STOP, listed as reading" || bad "Q4 $label" "$r"
  else
    echo "$r" | grep '^Q4' | grep -q '|OK$' && echo "$d" | grep -q "no dynamic SQL: .*zz_probe" && ok "Q4 $label: OK, listed as literal-only" || bad "Q4 $label" "$r"
  fi
}
plant_q4 "a plain read"               "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from bookings \$f\$;" reading
plant_q4 "a schema-qualified read"    "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from public.payments \$f\$;" reading
plant_q4 "a quoted identifier"        "create function zz_probe() returns bigint language sql as \$f\$ select count(*) from \"bookings\" \$f\$;" reading
plant_q4 "an upper-case read"         "create function zz_probe() returns bigint language sql as \$f\$ SELECT count(*) FROM BOOKINGS \$f\$;" reading
plant_q4 "dynamic SQL in a literal"   "create function zz_probe() returns bigint language plpgsql as \$f\$ declare n bigint; begin execute 'select count(*) from bookings' into n; return n; end \$f\$;" reading
plant_q4 "dynamic SQL, exact literal" "create function zz_probe() returns bigint language plpgsql as \$f\$ declare n bigint; begin execute format('select count(*) from %I', 'bookings') into n; return n; end \$f\$;" reading
plant_q4 "query_to_xml"               "create function zz_probe() returns xml language sql as \$f\$ select query_to_xml('select * from payments', true, false, '') \$f\$;" reading
plant_q4 "a statement in a literal"   "create function zz_probe() returns text language sql as \$f\$ select 'select * from bookings'::text \$f\$;" reading
plant_q4 "a read next to the literal" "create function zz_probe(k text) returns text language sql as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;" reading
plant_q4 "a comment naming the table" "create function zz_probe() returns int language plpgsql as \$f\$ begin return 1; -- not bookings
end \$f\$;" reading
plant_q4 "only a category literal"    "create function zz_probe(k text) returns text language sql immutable as \$f\$ select case when k = 'x' then 'payments' end \$f\$;" literal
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
plant_state "S7 row security off on payments"          "alter table payments disable row level security;" $STATE V3
plant_state "S8 push_category changed to read bookings" "create or replace function push_category(p_kind text) returns text language sql immutable set search_path = public as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;" $STATE V5
plant_state "S8b the same, postcheck"                  "create or replace function push_category(p_kind text) returns text language sql immutable set search_path = public as \$f\$ select case when exists (select 1 from bookings) then 'bookings' end \$f\$;" $POST Q4
p=$({ echo "begin;"; echo "create policy \"bookings: read staff\" on bookings for select using (is_staff_of(club_id));"; cat $PROBES; echo "rollback;"; } | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|')
echo "$p" | grep -q "^staff reads only own bookings through the table|[1-9][0-9]* rows|STOP$" && ok "P1 probes with a staff read policy: the table read stops" || bad "P1 probes control" "$p"
p=$({ echo "begin;"; echo "create or replace function cancel_booking(p_booking uuid, p_club_caused boolean default false) returns void language plpgsql security definer set search_path = public as \$f\$ begin update bookings set status = 'cancelled', cancelled_at = now() where id = p_booking; end \$f\$;"; cat $PROBES; echo "rollback;"; } | $PSQL -d $DB -X -At -F'|' -v ON_ERROR_STOP=1 2>&1 | grep '|')
echo "$p" | grep -q "^staff cannot cancel another's booking through cancel_booking|cancelled|STOP$" && ok "P2 probes with a staff cancel path: the cancel stops" || bad "P2 probes control" "$p"
[ "$(census)" = "$before" ] && ok "P3 nothing left behind by the controls" || bad "P3 residue" "$before -> $(census)"
r=$(rows $POST); [ -z "$(stops "$r")" ] && r=$(rows $STATE) && [ -z "$(stops "$r")" ] && ok "P4 after all controls: postcheck and state check OK again" || bad "P4 after controls" "$r"

echo "$((n-fails)) passed, $fails failed"
[ $fails -eq 0 ]
