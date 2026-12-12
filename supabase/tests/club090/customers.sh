#!/usr/bin/env bash
# WS4 (11 Dec): the club's customer workspace (draft 0151). Scratch copy of club090 with synthetic customers written in
# every way a Lebanese desk writes them. LOCAL ONLY.   PSQL="sudo -u postgres psql" bash supabase/tests/club090/customers.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_customers
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
CONTROL=${CONTROL:-}   # rawdigits: phone matching on plain digits only (0142's behaviour), must FAIL C1–C5; substring: C0, C23
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^SET$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
CED=c9000000-0000-4000-8000-0000000c0001; TRI=c9000000-0000-4000-8000-0000000c0002
REC=c9000000-0000-4000-8000-00000000a003; OTH=c9000000-0000-4000-8000-00000000a004; PLY=c9000000-0000-4000-8000-00000000a006
if [ "$CONTROL" = rawdigits ]; then
  $PSQL -X -q -d $T -c "create or replace function phone_digits(p text) returns text language sql immutable strict as \$\$ select regexp_replace(p, '\D', '', 'g') \$\$" \
        -c "create or replace function phone_query(p text) returns text language sql immutable strict as \$\$ select regexp_replace(p, '\D', '', 'g') \$\$" >/dev/null
  echo "CONTROL rawdigits installed: $(q "select phone_digits('+961 3 123 456')")"
  [ "$(q "select phone_digits('+961 3 123 456')")" = 9613123456 ] || { echo "control not installed"; exit 2; }
fi
if [ "$CONTROL" = substring ]; then   # matching anywhere in the number (11 Dec behaviour): C0 and C23 must fail
  $PSQL -X -q -d $T -c "create or replace function phone_matches(p_stored text, p_query_digits text) returns boolean language sql immutable as \$\$ select coalesce(length(p_query_digits) >= 3 and phone_digits(coalesce(p_stored, '')) like '%' || p_query_digits || '%', false) \$\$" >/dev/null
  [ "$(q "select phone_matches('70 999 888', '999')")" = t ] || { echo "control not installed"; exit 2; }
  echo "CONTROL substring installed"
fi
CC=$(q "select id from courts where club_id = '$CED' order by sort limit 1"); TC=$(q "select id from courts where club_id = '$TRI' order by sort limit 1")
# synthetic bookings written straight in (as the desk and the app leave them), on days 50–60 so nothing else is in the way
mk() {  # club court day hour name phone [player]
  q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, player_id, price_usd)
     values ('$1', '$2', (((now() at time zone 'Asia/Beirut')::date + $3) + time '$4') at time zone 'Asia/Beirut',
             (((now() at time zone 'Asia/Beirut')::date + $3) + time '$4' + interval '1 hour') at time zone 'Asia/Beirut',
             'confirmed', '${8:-staff}', $5, $6, ${7:-null}, 20) returning id" | grep -E '^[0-9a-f-]{36}$' || { echo "setup insert refused: $*" >&2; exit 2; }; }
mk $CED $CC 50 08:00 "'Rami Haddad'" "'+961 3 123 456'" >/dev/null || exit 2
mk $CED $CC 50 09:00 "'Rami Haddad'" "'03-123-456'" >/dev/null || exit 2
mk $CED $CC 50 10:00 "'رامي حداد'" "'٠٣ ١٢٣ ٤٥٦'" >/dev/null || exit 2
mk $CED $CC 50 11:00 "'Rami Haddad'" "'70 999 888'" >/dev/null || exit 2
mk $CED $CC 50 12:00 "'Lina Saad'" "'00961 3 123 456'" >/dev/null || exit 2
mk $CED $CC 50 13:00 "'50%_off'" "'71 000 111'" >/dev/null || exit 2
mk $TRI $TC 50 18:00 "'Rami Haddad'" "'03 123 456'" >/dev/null || exit 2
PB=$(mk $CED $CC 51 08:00 null null "'$PLY'" app); PBT=$(mk $TRI $TC 51 18:00 null null "'$PLY'" app)
[ -n "$PB" ] && [ -n "$PBT" ] || { echo "setup: player bookings refused"; exit 2; }

echo "== phone numbers as people write them"
VEC=$(python3 -I supabase/tests/club090/phone_vectors_sql.py)
chk "C0 the database turns every shared vector (phone_vectors.json, also checked on the website) into the same digits and matches" \
  "$(q "select coalesce(string_agg(i || ' -> ' || got || ' (wanted ' || w || ')', '; '), 'all match') from (select i, w, case k when 'digits' then phone_digits(i) when 'query' then phone_query(i) else phone_matches(i, phone_query(t))::text end got from (values $VEC) v(i, w, t, k)) z where got is distinct from w")" "all match"
chk "C1 '3123456' finds every way 3 123 456 was written at Cedars (+961, 03-, Arabic-Indic, 00961), and no other number" \
  "$(as $REC "select count(*) from club_customers('$CED', '3123456', 50, 0)")" "3"
chk "C2 '+961 3 123 456' finds the same three" "$(as $REC "select count(*) from club_customers('$CED', '+961 3 123 456', 50, 0)")" "3"
chk "C3 Arabic-Indic digits '٠٣١٢٣٤٥٦' find the same three" "$(as $REC "select count(*) from club_customers('$CED', '٠٣١٢٣٤٥٦', 50, 0)")" "3"
chk "C4 Eastern Arabic-Indic digits '۰۳۱۲۳۴۵۶' find the same three" "$(as $REC "select count(*) from club_customers('$CED', '۰۳۱۲۳۴۵۶', 50, 0)")" "3"
chk "C5 '0096131234' and '+961 3 1234' (the start of a number typed with its country code) find them too" \
  "$(as $REC "select count(*) from club_customers('$CED', '0096131234', 50, 0)") $(as $REC "select count(*) from club_customers('$CED', '+961 3 1234', 50, 0)")" "3 3"
chk "C5b '+961' alone (no digits that matter) matches nobody, not everyone" "$(as $REC "select count(*) from club_customers('$CED', '+961', 50, 0)")" "0"
chk "C6 Find (bookings) understands the same: '٠٣ ١٢٣ ٤٥٦' finds the 4 bookings with that number at Cedars, not Tripoli's" \
  "$(as $REC "select max(total_matches) from club_find_bookings('$CED', '٠٣ ١٢٣ ٤٥٦', 30, 0)")" "4"
mk $CED $CC 50 14:00 "'Paul Martin'" "'+1 312 345 6789'" >/dev/null || exit 2
chk "C23 a foreign number that CONTAINS a Lebanese number's digits is not found by it ('03 123 456' is inside +1 312 345 6789), but is by its own start" \
  "$(as $REC "select count(*) from club_customers('$CED', '03 123 456', 50, 0) where name = 'Paul Martin'") $(as $REC "select count(*) from club_customers('$CED', '+1 312 34', 50, 0) where name = 'Paul Martin'")" "0 1"
echo "== names, and nothing merged by itself"
chk "C7 an Arabic name is found by part of it" "$(as $REC "select string_agg(name, ',') from club_customers('$CED', 'حداد', 50, 0)")" "رامي حداد"
chk "C8 the same name with two numbers is two customers; the same number under two names is two customers" \
  "$(as $REC "select count(*) from club_customers('$CED', 'Rami Haddad', 50, 0)") $(as $REC "select count(*) from club_customers('$CED', '3123456', 50, 0)")" "2 3"
chk "C9 '+961 3 123 456' and '03-123-456' under the same name are ONE walk-in customer (same digits)" \
  "$(as $REC "select bookings from club_customers('$CED', 'Rami Haddad', 50, 0) where phone like '%123%' order by bookings desc limit 1")" "2"
chk "C10 '%' and '_' typed by the desk are characters, not wildcards" "$(as $REC "select count(*) from club_customers('$CED', '50%_', 50, 0)") $(as $REC "select count(*) from club_customers('$CED', '%', 50, 0)")" "1 1"
chk "C11 a registered player is one customer (player key), separate from any walk-in with their name" \
  "$(as $REC "select count(*) from club_customers('$CED', null, 200, 0) where customer_key = 'player:$PLY'")" "1"
echo "== one customer's bookings, this club only"
K=$(as $REC "select customer_key from club_customers('$CED', 'Rami Haddad', 50, 0) where phone like '%123%' limit 1")
chk "C12 Rami (3 123 456) has 2 bookings at Cedars, with money and attendance; the Tripoli one is not there" \
  "$(as $REC "select count(*) || ' ' || bool_and(price_cents = 2000) || ' ' || string_agg(distinct attendance, ',') from club_customer_bookings('$CED', '$K', 30, 0)")" "2 true upcoming"
chk "C13 the player's history at Cedars shows only Cedars' booking (not Tripoli's)" \
  "$(as $REC "select string_agg(booking_id::text, ',') from club_customer_bookings('$CED', 'player:$PLY', 30, 0) where booking_id in ('$PB', '$PBT')")" "$PB"
chk "C14 a key of someone who never booked here returns nothing" "$(as $REC "select count(*) from club_customer_bookings('$CED', 'player:c9000000-0000-4000-8000-0000000fffff', 30, 0)")" "0"
chk "C15 a malformed key is refused" "$(as $REC "select count(*) from club_customer_bookings('$CED', 'everyone', 30, 0)")" "ERR bad_customer"
echo "== isolation and roles"
chk "C16 another club's receptionist cannot list Cedars' customers or read one" \
  "$(as $OTH "select count(*) from club_customers('$CED', null, 50, 0)") $(as $OTH "select count(*) from club_customer_bookings('$CED', '$K', 30, 0)")" "ERR forbidden ERR forbidden"
chk "C17 a player cannot use the desk's customer search" "$(as $PLY "select count(*) from club_customers('$CED', 'Rami', 50, 0)")" "ERR forbidden"
chk "C18 Cedars' list never contains a customer known only at Tripoli (no global directory)" \
  "$(as $REC "select count(*) from club_customers('$CED', null, 200, 0) where customer_key like 'guest:rami haddad|3123456%'")" "1"
PLYPH=$(q "select phone from profiles where id = '$PLY'")
mk $CED $CC 52 10:00 "'Lara Player'" "'$PLYPH'" >/dev/null || exit 2
chk "C24 a walk-in who already has an account (same name and phone): two entries, never merged (D-CU1)" \
  "$(as $REC "select string_agg(kind, ',' order by kind) from club_customers('$CED', 'Lara Player', 50, 0)")" "player,walk_in"
echo "== a closed account"
R=$(as $PLY "select request_account_deletion('app')"); D=$(q "select delete_account_data('$PLY')"); case "$R $D" in *ERR*) echo "setup: account deletion refused: $R $D"; exit 2;; esac
chk "C21 after the player closes their account they are not a customer any more (no 'Former player' entry), and their old key returns nothing" \
  "$(as $REC "select count(*) from club_customers('$CED', null, 200, 0) where customer_key = 'player:$PLY' or name = 'Former player'") $(as $REC "select count(*) from club_customer_bookings('$CED', 'player:$PLY', 30, 0)")" "0 0"
mk $CED $CC 52 09:00 "'Former player'" "'71 222 333'" >/dev/null || exit 2
chk "C22 a walk-in the desk happens to name 'Former player' is still a customer (only app bookings with no player are closed accounts)" \
  "$(as $REC "select count(*) from club_customers('$CED', 'Former player', 50, 0)")" "1"
echo "== paging"
q "insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name, guest_phone, price_usd)
   select '$CED', '$CC', (((now() at time zone 'Asia/Beirut')::date + 55 + g / 14) + time '08:00' + ((g % 14) || ' hours')::interval) at time zone 'Asia/Beirut',
          (((now() at time zone 'Asia/Beirut')::date + 55 + g / 14) + time '09:00' + ((g % 14) || ' hours')::interval) at time zone 'Asia/Beirut',
          'confirmed', 'staff', 'Paging ' || g, '76 ' || lpad(g::text, 6, '0'), 20 from generate_series(0, 139) g" >/dev/null
TOT=$(as $REC "select max(total_matches) from club_customers('$CED', 'Paging', 50, 0)")
ALL=$(for o in 0 50 100; do as $REC "select string_agg(customer_key, ',') from club_customers('$CED', 'Paging', 50, $o)"; done | tr ',' '\n' | sort | uniq | wc -l)
chk "C19 140 matches: total says 140, three pages of 50 give 140 different customers (stable order, no repeats, none missing)" "$TOT $ALL" "140 140"
chk "C20 a negative offset is refused" "$(as $REC "select count(*) from club_customers('$CED', 'Paging', 50, -1)")" "ERR bad_offset"
echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "CUSTOMERS: PASS" || { echo "CUSTOMERS: FAIL"; exit 1; }
