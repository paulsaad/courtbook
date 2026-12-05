#!/usr/bin/env bash
# #222 draft: the global daily screening cap (supabase/drafts/photo_screening.sql, section 4) on a scratch copy of
# courtbook_test. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/photo/screening_cap.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_screening_cap; DRAFT=supabase/drafts/photo_screening.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 \
  || { echo "could not make the scratch copy (run run.sh first)"; exit 2; }
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_screening_cap" >/dev/null 2>&1' EXIT
$PSQL -q -d $T -X -v ON_ERROR_STOP=1 -f $DRAFT >/dev/null || { echo "the draft does not apply"; exit 2; }

status=0; n=0
q() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as_service() { q "set role service_role; $1"; }
expect() { n=$((n + 1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; status=1; fi; }
has() { n=$((n + 1)); if echo "$2" | grep -q "$3"; then echo "ok   $1"; else echo "FAIL $1: wanted '$3' in [$2]"; status=1; fi; }
reset() { q "delete from photo_screening_day" >/dev/null; }

# parallel callers, one connection each; prints how many got a unit
parallel() {   # <function call> <callers>
  local dir; dir=$(mktemp -d)
  for i in $(seq 1 "$2"); do as_service "select $1" > "$dir/$i" & done; wait
  cat "$dir"/* | grep -c '^t$'; rm -rf "$dir"
}

echo "== the cap"
reset
r=$(for i in 1 2 3 4 5; do as_service "select take_photo_screening_unit(3)"; done | tr '\n' ' ')
expect "C1 cap 3: five calls → t t t f f" "$r" "t t t f f "
expect "C1b today's count stops at the cap" "$(as_service "select photo_screening_today()")" "3"
expect "C1c a refused call changes nothing" "$(q "select used from photo_screening_day")" "3"
expect "C2 the default cap is 500" "$(reset; q "insert into photo_screening_day values ((now() at time zone 'utc')::date, 499)"; as_service "select take_photo_screening_unit(), take_photo_screening_unit()")" "t|f"

echo "== atomic under concurrency"
reset
expect "C3 60 parallel callers, cap 25 → exactly 25 units" "$(parallel 'take_photo_screening_unit(25)' 60)" "25"
expect "C3b the stored count is exactly 25" "$(q "select used from photo_screening_day")" "25"
# negative control: the same rule written as read-then-write (with a pause between) overshoots
q "create function naive_unit(p_cap int) returns boolean language plpgsql as \$\$ declare u int; begin
     select coalesce((select used from photo_screening_day where day = current_date), 0) into u; perform pg_sleep(0.2);
     if u >= p_cap then return false; end if;
     insert into photo_screening_day values (current_date, 1) on conflict (day) do update set used = photo_screening_day.used + 1;
     return true; end \$\$; grant execute on function naive_unit(int) to service_role; grant all on photo_screening_day to service_role" >/dev/null
reset
c=$(parallel 'naive_unit(25)' 60)
n=$((n + 1)); if [ "$c" -gt 25 ]; then echo "ok   C3c control: read-then-write lets $c through a cap of 25"; else echo "FAIL C3c control did not overshoot ($c)"; status=1; fi
q "drop function naive_unit(int); revoke all on photo_screening_day from service_role" >/dev/null

echo "== a new day starts at zero"
reset
q "insert into photo_screening_day values ((now() at time zone 'utc')::date - 1, 500), ((now() at time zone 'utc')::date - 200, 7)" >/dev/null
expect "C4 yesterday full, today takes" "$(as_service "select take_photo_screening_unit(500)")" "t"
expect "C4b yesterday unchanged" "$(q "select used from photo_screening_day where day = (now() at time zone 'utc')::date - 1")" "500"

echo "== the cap cannot be removed by a wrong value"
for v in 0 -1 5001 null; do
  has "C5 cap $v refused" "$(as_service "select take_photo_screening_unit($v)")" "screening_cap_invalid"
done

echo "== server only"
has "C6 anon cannot call it" "$(q "set role anon; select take_photo_screening_unit(3)")" "permission denied"
has "C6b authenticated cannot call it" "$(q "set role authenticated; select take_photo_screening_unit(3)")" "permission denied"
has "C6c a signed-in caller is refused even with execute rights" "$(q "set request.jwt.claim.sub = '00000000-0000-0000-0000-000000000001'; select take_photo_screening_unit(3)")" "forbidden"
has "C6d authenticated cannot read the table" "$(q "set role authenticated; select * from photo_screening_day")" "permission denied"
has "C6e authenticated cannot write the table" "$(q "set role authenticated; update photo_screening_day set used = 0")" "permission denied"
has "C6f anon cannot read today's count" "$(q "set role anon; select photo_screening_today()")" "permission denied"

echo "== no personal data"
expect "C7 the table has only a date and a count" "$(q "select string_agg(column_name || ':' || data_type, ',' order by ordinal_position) from information_schema.columns where table_name = 'photo_screening_day'")" "day:date,used:integer"

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
