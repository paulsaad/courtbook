#!/usr/bin/env bash
# 0123 recovery grace period (7 Dec, §4): the approved 2 minutes compared with 15 seconds and none (0). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/confirmations/grace.sh          (all three)
#   GRACES="0 seconds" PSQL=... bash supabase/tests/confirmations/grace.sh             (one)
# On the FINAL database (0123, 0124, 0125, 0126). For each grace, recover_booking_confirmation is re-created from the
# migration with only its grace interval replaced; every scenario then runs on fresh bookings. Checks marked [all] must
# hold for every grace; lines marked [diff] show where the graces differ. Times are measured, not asserted.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=courtbook_grace; status=0
GRACES=${GRACES:-"0 seconds|15 seconds|2 minutes"}
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = '"'"'$DB'"'"' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
for f in $(ls supabase/migrations/*.sql | sort); do $PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -c "set client_min_messages to warning" -f "$f" >/dev/null 2>&1 || { echo "BUILD FAILED $f"; exit 2; }; done
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "set client_min_messages to warning" -f supabase/seed.sql >/dev/null || exit 2
q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
svc() { echo "set local role service_role; set local request.jwt.claim.sub = '';"; }
U() { printf 'c9000000-0000-4000-8000-%012d' "$1"; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
P=$(U 1); STAFF=$(U 9)
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) select ('c9000000-0000-4000-8000-' || lpad(n::text, 12, '0'))::uuid, '+9617299100' || n from generate_series(1, 9) n;
update profiles set name = 'zz g', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id::text like 'c9000000-%';
insert into club_staff (club_id, profile_id) select id, '$STAFF' from clubs where slug = 'batroun';
update clubs set max_upcoming_bookings = 20, payment_mode = 'at_desk' where slug = 'batroun';
insert into courts (club_id, name, sport, sort) select id, 'zz-g-' || n, 'padel', 960 + n from clubs, generate_series(1, 8) n where slug = 'batroun';
insert into price_rules (club_id, court_id, weekday_mask, start_time, end_time, price_usd, label)
  select c.club_id, c.id, 127, '00:00', '23:59', 20, 'g' from courts c where c.name like 'zz-g-%';
create function zz_fail_notice() returns trigger language plpgsql as \$\$ begin
  if current_setting('test.fail_notice', true) = 'on' and new.kind = 'booking_confirmed' then raise exception 'injected notice failure'; end if; return new; end \$\$;
create trigger zz_fail_notice before insert on notifications for each row execute function zz_fail_notice();
create function zz_fail_queue() returns trigger language plpgsql as \$\$ begin
  if current_setting('test.fail_queue', true) = 'on' then raise exception 'injected queue failure'; end if; return new; end \$\$;
create trigger zz_fail_queue before insert on notice_outbox for each row execute function zz_fail_queue();
create table zz_cancel_clock (booking_id uuid primary key, at timestamptz not null);
create function zz_cancel_clock() returns trigger language plpgsql security definer set search_path = public as \$\$ begin
  insert into zz_cancel_clock values (new.id, clock_timestamp()) on conflict do nothing; return null; end \$\$;
create trigger zz_cancel_clock after update of status on bookings for each row when (new.status = 'cancelled') execute function zz_cancel_clock();
SQL
CT() { $PSQL -At -d $DB -c "select id from courts where name = 'zz-g-$1'"; }
CLUB=$($PSQL -At -d $DB -c "select id from clubs where slug = 'batroun'")
echo 0 > /tmp/grace_slot   # a file, not a variable: mk runs in $(...) subshells. Each booking: its own hour (days 2..13, 08:00..21:00)
slot() { echo "((current_date + $1)::timestamp + time '$2') at time zone 'Asia/Beirut'"; }
mk() {  # <player> <court n> <fail: none|notice|both> -> booking id (committed now; created_at = now)
  local f=""; [ "$3" = notice ] && f="set local test.fail_notice = 'on';"; [ "$3" = both ] && f="set local test.fail_notice = 'on'; set local test.fail_queue = 'on';"
  local n_slot=$(( $(cat /tmp/grace_slot) + 1 )); echo $n_slot > /tmp/grace_slot; local d=$((2 + n_slot / 14)) h=$((8 + n_slot % 14))
  local out; out=$(q "$f $(as $1) select booking_id from book_at_desk('$(CT $2)', $(slot $d $(printf '%02d:00' $h)), $(slot $d $(printf '%02d:00' $((h + 1)))), gen_random_uuid());"); echo "$out" | grep -E '^[0-9a-f-]{36}$' || echo "mk refused: $out" >&2
}
soon() {  # <booking> <seconds until start> <seconds since created>: move a booking to start soon (direct, test-only)
  q "alter table bookings disable trigger user; update bookings set start_at = now() + interval '$2 seconds', end_at = now() + interval '$2 seconds' + interval '1 hour', created_at = now() - interval '$3 seconds' where id = '$1'; alter table bookings enable trigger user;" | grep ERR >&2
}
age() {  # <booking> <seconds since created>: only the creation time moves (the slot stays where it is)
  q "update bookings set created_at = now() - interval '$2 seconds' where id = '$1';" | grep ERR >&2
}
free() { for b in "$@"; do q "alter table bookings disable trigger user; update bookings set status = 'cancelled' where id = '$b'; alter table bookings enable trigger user;" | grep ERR >&2; done; }   # test cleanup: the moved slot is free again
nconf() { q "select count(*) from notifications where booking_id = '$1' and kind = 'booking_confirmed';"; }
rec() { q "$(svc) select coalesce(recover_booking_confirmation(null)::text, 'none');"; }
set_grace() {
  awk '/^create or replace function recover_booking_confirmation/{p=1} p{print} p&&/^end \$\$;/{exit}' supabase/migrations/0123_booking_confirmations.sql \
    | sed -e "s/ and b.created_at < now() - interval '2 minutes'//" \
          -e "s/^\(       and b.start_at > now() and b.created_at > now() - interval '14 days'\)$/\1 and b.created_at < now() - interval '$1'/" \
    | $PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null || exit 2   # works on the migration with or without the 2-minute grace (P-316)
  $PSQL -At -d $DB -c "select (prosrc ~ 'interval ''$1''')::text from pg_proc where proname = 'recover_booking_confirmation'"
}
drain() { for i in $(seq 1 40); do [ "$(rec)" = none ] && break; done; }

IFS='|' read -ra GL <<< "$GRACES"
for G in "${GL[@]}"; do
  echo "=================== grace: $G"
  check "setup: recovery re-created with grace $G" "$(set_grace "$G")" "^true$"
  q "update notifications set read_at = now() where read_at is null;" >/dev/null; drain
  # 1. a booking starting in less than two minutes (both earlier paths failed): recovered before it starts?
  B=$(mk $P 1 both); soon $B 90 0
  r1=$(rec); soon $B 90 20; r2=$(rec); soon $B -5 125; r3=$(rec); m=$(q "$(svc) select note_missed_confirmations();")
  echo "diff 1 start in 90 s: at once=$( [ "$r1" = "$B" ] && echo recovered || echo none), after 20 s=$( [ "$r2" = "$B" ] && echo recovered || echo none), after start=$( [ "$r3" = "$B" ] && echo recovered || echo none) -> confirmations $(nconf $B), recorded missed $m"
  # 2. a staff-created booking for a player that begins immediately (a desk booking made at the counter)
  S=$(mk $(U 2) 2 both); q "update bookings set source = 'staff', created_by = '$STAFF' where id = '$S';" >/dev/null; soon $S 30 0
  s1=$(rec); soon $S -1 35; s2=$(rec)
  free $B $S
  echo "diff 2 desk booking starting in 30 s: at once=$( [ "$s1" = "$S" ] && echo recovered || echo none), after start=$( [ "$s2" = "$S" ] && echo recovered || echo none) -> confirmations $(nconf $S)"
  # 3. initial confirmation failure only: the queue owns it; recovery never takes it, whatever the grace
  Qb=$(mk $(U 3) 3 notice); age $Qb 600
  check "[all] 3 notice failed, queue pending: recovery leaves it to the queue (even after 10 min)" "$(rec) $(nconf $Qb) $(q "select count(*) from notice_outbox where booking_id = '$Qb' and status = 'pending';")" "^none 0 1$"
  check "[all] 3b the queue delivers it exactly once" "$(q "$(svc) select delivered from deliver_pending_notices(100, null);") $(nconf $Qb) $(rec) $(nconf $Qb)" "^1 1 none 1$"
  # 4. confirmation and queue both failed: when is it recovered?
  Bb=$(mk $(U 4) 4 both); t0=$(rec); age $Bb 20; t20=$(rec); age $Bb 130; t130=$(rec)
  echo "diff 4 both failed: at once=$( [ "$t0" = "$Bb" ] && echo recovered || echo none), at 20 s=$( [ "$t20" = "$Bb" ] && echo recovered || echo none), at 130 s=$( [ "$t130" = "$Bb" ] && echo recovered || echo none)"
  check "[all] 4b in every case exactly one confirmation in the end" "$(nconf $Bb)" "^1$"
  # 5. concurrent outbox delivery and recovery on a booking whose first write failed (queue pending, then made owed)
  Ob=$(mk $(U 5) 5 notice)
  ( for i in 1 2 3; do q "$(svc) select delivered from deliver_pending_notices(100, null);" >/dev/null; done ) &
  ( for i in 1 2 3 4 5; do rec >/dev/null; done ) & wait
  check "[all] 5 delivery racing recovery: exactly one confirmation, ledger via outbox" "$(nconf $Ob) $(q "select via from booking_confirmations where booking_id = '$Ob';")" "^1 outbox$"
  # 6. concurrent cancellation: 8 fresh owed bookings; the player cancels half, the desk the other half, while 4 recovery runs go
  rm -f /tmp/grace_can; CB=()
  for i in 1 2 3 4 5 6 7 8; do CB+=("$(mk $(U 6) 6 both)"); done
  if [ "$G" != "0 seconds" ]; then for b in "${CB[@]}"; do age $b 600; done; fi   # make them eligible under this grace
  for r in 1 2 3 4; do ( for k in 1 2 3; do rec >/dev/null; done ) & done
  for i in "${!CB[@]}"; do ( if [ $((i % 2)) = 0 ]; then q "$(as $(U 6)) select cancel_booking('${CB[$i]}', false);"; else q "$(as $STAFF) select club_cancel_booking('${CB[$i]}', true);"; fi >> /tmp/grace_can ) & done; wait
  ids=$(printf "'%s'," "${CB[@]}" | sed 's/,$//')
  check "[all] 6 cancellations racing recovery: all cancelled, none refused" "$(q "select count(*) filter (where status = 'cancelled') from bookings where id in ($ids);") $(grep -c ERR /tmp/grace_can)" "^8 0$"
  check "[all] 6b no confirmation written after its booking was cancelled; never two" \
    "$(q "select count(*) from booking_confirmations c join zz_cancel_clock k on k.booking_id = c.booking_id where c.booking_id in ($ids) and c.created_at > k.at;") $(q "select coalesce(max(n), 0) from (select count(*) n from notifications where booking_id in ($ids) and kind = 'booking_confirmed' group by booking_id) x;")" "^0 [01]$"
  # 7. several recovery workers on one owed booking
  Wb=$(mk $(U 7) 7 both); [ "$G" != "0 seconds" ] && age $Wb 600
  for r in 1 2 3 4 5 6; do ( printf '%s\n' "begin;" "$(svc) select recover_booking_confirmation(null);" "select pg_sleep(0.3);" "commit;" | $PSQL -d $DB -X -q >/dev/null 2>&1 ) & done; wait
  check "[all] 7 six overlapping recovery workers: one confirmation" "$(nconf $Wb)" "^1$"
  # 8. rapid count polling right after a booking whose confirmation is owed: 60 count reads as the player
  Rb=$(mk $(U 8) 8 both); [ "$G" != "0 seconds" ] && age $Rb 600
  t0=$(date +%s%N); for i in $(seq 1 60); do q "$(as $(U 8)) select notices from unread_notice_counts();" >/dev/null; done; ms=$(( ($(date +%s%N) - t0) / 60000000 ))
  check "[all] 8 sixty rapid count reads: exactly one confirmation (the first read recovered it)" "$(nconf $Rb)" "^1$"
  echo "diff 8 count read with recovery: ${ms} ms each on average (psql start-up included)"
  # 9. repeated recovery after a successful confirmation
  check "[all] 9 ten more recovery calls after success: nothing new" "$(for i in $(seq 1 10); do rec; done | grep . | sort -u | tr '\n' ' ')$(nconf $Rb)" "^none 1$"
  # cost of the recovery query when nothing is owed: 200 calls (the work every count read does)
  drain
  t0=$(date +%s%N); q "$(svc) select count(recover_booking_confirmation(null)) from generate_series(1, 200);" >/dev/null; us=$(( ($(date +%s%N) - t0) / 200000 ))
  echo "diff cost: recover_booking_confirmation with nothing owed: ${us} µs per call (200 calls in one transaction)"
done
[ $status = 0 ] && echo "grace: all [all] checks passed" || echo "grace: FAILURES"
exit $status
