#!/usr/bin/env bash
# 13 Dec: club_customers (0151) was made faster: every DISTINCT stored phone is normalised once instead of every
# booking's phone. This proves it gives the SAME answer as the reviewed version (customers_reference.sql, frozen),
# row for row and page by page, on a scratch copy of the club090 fixture build (DRAFT_0144=1 build.sh club090_fx) plus awkward data: the same person typed with
# different case and spaces, the phone with +961, 00961, a leading 0, Arabic-Indic digits, punctuation or none at all,
# players with and without a phone on their account, closed accounts, removed customers, every status, and volume.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/customers_equivalence.sh
#   CONTROL=rawkey   the new function keys walk-ins by the RAW phone (not normalised) → E1 and E2 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090_fx}; T=club090_custeq
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1 | tail -1; }
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -f supabase/tests/club090/customers_reference.sql >/dev/null || { echo "reference failed"; exit 2; }
if [ "${CONTROL:-}" = rawkey ]; then
  q "do \$\$ declare d text := pg_get_functiondef('club_customers(uuid,text,int,int)'::regprocedure); begin
       if position('|| y.d end k' in d) = 0 then raise exception 'control text not found'; end if;
       execute replace(d, '|| y.d end k', '|| coalesce(y.ph, '''') end k'); end \$\$" >/dev/null
fi
CED=c9000000-0000-4000-8000-0000000c0001
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 >/dev/null <<SQL || { echo "dataset failed"; exit 2; }
set session_replication_role = replica;
-- awkward spellings of the same and of different people, on every Cedars court, over 120 days (clear of the fixture: 400 days back, 200 ahead), every status
insert into bookings (club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, price_usd, created_by, customer_removed_at)
select k.club_id, k.id,
       (array['Rana Khoury', 'rana khoury', '  Rana Khoury ', 'RANA KHOURY', 'Rana  Khoury', 'Ziad', 'ziad', 'Zz Eq %_ Guest', 'محمد', 'Eq ' || (i % 400)])[1 + (i % 10)],
       (array['+961 3 123 456', '00961 3 123456', '03 123 456', '٠٣ ١٢٣ ٤٥٦', '(03) 123-456', null, '', '+1 312 345 6789', '71 444 9' || (i % 100), '03 ' || lpad((i % 400)::text, 6, '0')])[1 + ((i / 10) % 10)],
       ((current_date - 400 + (i / 64)) + make_time(7 + (i % 16), 0, 0)) at time zone 'Asia/Beirut',
       ((current_date - 400 + (i / 64)) + make_time(8 + (i % 16), 0, 0)) at time zone 'Asia/Beirut',
       (array['confirmed', 'confirmed', 'confirmed', 'no_show', 'cancelled', 'pending'])[1 + (i % 6)]::booking_status, 'staff', 20, null,
       case when i % 97 = 0 then now() end
  from generate_series(0, 7679) i
  cross join lateral (select id, club_id from courts where club_id = '$CED' and active order by sort offset ((i / 16) % 4) limit 1) k;   -- day i/64, hour i%16, court (i/16)%4: no two overlap
-- players: with a phone on the account, without (the booking's guest_phone then shows), a closed account's booking
update profiles set phone = '+961 3 123 456' where id = (select id from profiles where id::text like 'c9000000-%' order by id offset 6 limit 1);
insert into bookings (club_id, court_id, player_id, guest_name, guest_phone, start_at, end_at, status, source, price_usd)
select '$CED', k.id, p.id, case when i % 2 = 0 then 'Rana Khoury' end, case when i % 3 = 0 then '03 123 456' end,
       ((current_date + 200 + (i / 16)) + make_time(7 + (i % 16), 0, 0)) at time zone 'Asia/Beirut',
       ((current_date + 200 + (i / 16)) + make_time(8 + (i % 16), 0, 0)) at time zone 'Asia/Beirut', 'confirmed'::booking_status, 'app', 20
  from generate_series(0, 191) i
  cross join lateral (select id from profiles where id::text like 'c9000000-%' order by id offset 6 + (i % 4) limit 1) p
  cross join lateral (select id from courts where club_id = '$CED' and active order by sort offset 4 + (i % 2) limit 1) k;
insert into bookings (club_id, court_id, player_id, guest_name, start_at, end_at, status, source, price_usd)
select '$CED', (select id from courts where club_id = '$CED' and active order by sort offset 6 limit 1), null, 'Former player',
       ((current_date + 260) + make_time(7 + g, 0, 0)) at time zone 'Asia/Beirut', ((current_date + 260) + make_time(8 + g, 0, 0)) at time zone 'Asia/Beirut', 'confirmed'::booking_status, 'app', 20
  from generate_series(0, 3) g;
SQL
echo "data: $(q "select count(*) from bookings where club_id = '$CED'") Cedars bookings"
# every page of both answers, compared as text in order (limit 200 per page, until the total)
cmp() {  # club query → 'same' or the first difference; as an owner of that club
  local OWN; OWN=$(q "select profile_id from club_staff where club_id = '$1' and role = 'owner' order by profile_id limit 1")
  [ -n "$OWN" ] || { echo "no owner for $1"; return; }
  $PSQL -X -q -At -d $T -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$OWN';" -c "
    with t as (select (select count(*) from club_customers_reference('$1', \$q\$$2\$q\$, 1, 0)) as any_),
    pages as (select generate_series(0, greatest(coalesce((select max(total_matches) from club_customers_reference('$1', \$q\$$2\$q\$, 1, 0)), 0), 1) - 1, 200) o)
    select coalesce((select 'offset ' || o || ', row ' || i || ': ' || coalesce(a[i], '∅') || ' ≠ ' || coalesce(b[i], '∅') from (
      select o, (select array_agg(r::text order by n) from (select row_number() over () n, r from club_customers_reference('$1', \$q\$$2\$q\$, 200, o::int) r) x) a,
                (select array_agg(r::text order by n) from (select row_number() over () n, r from club_customers('$1', \$q\$$2\$q\$, 200, o::int) r) y) b
        from pages) z, lateral (select min(i) i from generate_series(1, greatest(coalesce(cardinality(a), 0), coalesce(cardinality(b), 0))) i
                                  where a[i] is distinct from b[i]) d
     where a is distinct from b order by o limit 1), 'same')" 2>&1 | tail -1
}
QUERIES=("" "rana" "Rana Khoury" "  rana  " "RANA" "khoury" "ziad" "zz eq %_" "%" "_" "محمد" "eq 3" "eq 39" "former"
         "03 123 456" "+961 3 123" "00961 3" "0096131" "٠٣ ١٢٣" "3123456" "312" "+1 312" "71 444 9" "71 444 95" "03" "+961" "03 000" "03 0001" "x" "123")
bad=0; first=""
for c in $CED c9000000-0000-4000-8000-0000000c0002 c9000000-0000-4000-8000-0000000c0003; do
  for qq in "${QUERIES[@]}"; do
    r=$(cmp "$c" "$qq")
    if [ "$r" != same ]; then bad=$((bad + 1)); [ -z "$first" ] && first="${c: -1} '$qq': $r"; fi
  done
done
chk "E1 the faster club_customers answers exactly as the reviewed one: every page, ${#QUERIES[@]} searches (names, case and spaces, wildcards, Arabic, phones in every spelling, too short) × 3 clubs" "$bad" "0"
[ -n "$first" ] && echo "     first difference: $first"
OWN=$(q "select profile_id from club_staff where club_id = '$CED' and role = 'owner' order by profile_id limit 1")
# E2/E3 read the answer as the database owner with the owner's identity (phone_digits is not granted to app users)
as_own() { q "set request.jwt.claim.sub = '$OWN'; $1"; }
chk "E2 the comparison has teeth (a phone search, so the fast path): walk-ins typed 'Rana Khoury', 'rana khoury', '  Rana Khoury ', 'RANA KHOURY' with +961 3 123 456, 00961 3 123456, 03 123 456, Arabic digits or (03) 123-456 are ONE customer" \
  "$(as_own "select count(*) from club_customers('$CED', '3 123 456', 200, 0) where kind = 'walk_in' and lower(btrim(name)) = 'rana khoury' and phone_digits(phone) = '3123456'")" "1"
chk "E3 the volume is real: the full list has more than 400 customers" \
  "$(as_own "select (max(total_matches) > 400)::text from club_customers('$CED', null, 1, 0)")" "true"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "CUSTOMERS EQUIVALENCE: PASS" || echo "CUSTOMERS EQUIVALENCE: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
