#!/usr/bin/env bash
# Campaign IV, WS14: the 93-club-day money window (D-M1, club_money_day_visible) at exact instants. A disposable LOCAL
# PostgreSQL cluster (port 5434, own socket directory) runs under libfaketime, so now() is the chosen instant; it holds
# a copy of club090 (pg_dump / pg_restore). For each instant the expected club "today" is computed here by Python's
# zoneinfo (not by PostgreSQL), and a manager, a receptionist and the owner read:
#   the rule itself for today, T−91, T−92, T−93, T−94 (and T−400 for the owner);
#   club_money_day for T−92 (answers) and T−93 (refused: outside_money_window);
#   a customer's booking played on T−93 with a payment: price shown, paid / owed / owed back NULL (hidden, never 0) and
#   money_hidden true; the same booking for the owner: paid shown.
# Instants (UTC → Beirut): an ordinary morning; Beirut midnight either side (31 Jan → 1 Feb); new year; 1 March (after
# February); the spring change (27→28 Mar 2027, 23:59:30 EET and 01:00:30 EEST); the autumn change (30→31 Oct 2027:
# 23:59:30 EEST, 23:30 EET in the repeated hour, 00:00:30 EET).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/money_window_time.sh      (needs club090: build.sh)
#   CONTROL=utc  the rule computes the club's today in UTC instead of the club's zone → the instants just after Beirut
#                midnight (and the DST nights) must FAIL
set -u
cd "$(dirname "$0")/../../.."
LIB=${FAKETIME_LIB:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}
[ -r "$LIB" ] || { echo "SKIP money_window_time: libfaketime not found ($LIB)"; exit 3; }
PGBIN=${PGBIN:-$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)}
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}
D=/tmp/club090_window_ft; DB=club090_window
FT="sudo -u postgres psql -h $D -p 5434 -X -q -At -d $DB"
start() { sudo -u postgres env LD_PRELOAD="$LIB" FAKETIME="@$1" TZ=UTC "$PGBIN/pg_ctl" -D $D/data -o "-p 5434 -k $D -c listen_addresses=''" -l $D/log -w start >/dev/null; }
stop()  { sudo -u postgres "$PGBIN/pg_ctl" -D $D/data -m fast -w stop >/dev/null 2>&1 || true; }
trap 'stop; sudo rm -rf $D' EXIT
stop; sudo rm -rf $D; sudo mkdir -p $D; sudo chown postgres $D
sudo -u postgres "$PGBIN/initdb" -D $D/data -A trust -U postgres >/dev/null || exit 1
start "2026-12-12 08:00:00"
sudo -u postgres pg_dumpall --roles-only 2>/dev/null | grep -vE '^(CREATE|ALTER) ROLE postgres' | sudo -u postgres psql -h $D -p 5434 -X -q -d postgres >/dev/null 2>&1
sudo -u postgres psql -h $D -p 5434 -X -q -d postgres -c "create database $DB" >/dev/null
sudo -u postgres pg_dump -Fc -d $SRC -f $D/src.dump || { echo "FAIL dump"; exit 1; }
sudo -u postgres pg_restore -h $D -p 5434 -d $DB --no-owner --role=postgres -j 2 $D/src.dump >/dev/null 2>$D/restore.err || true
[ "$($FT -c "select to_regproc('club_money_day_visible') is not null")" = t ] || { echo "FAIL restore"; tail -5 $D/restore.err; exit 1; }
if [ "${CONTROL:-}" = utc ]; then
  $FT -c "do \$\$ declare d text := pg_get_functiondef('club_money_day_visible'::regproc); begin
    if position('now() at time zone (select timezone from clubs where id = p_club)' in d) = 0 then raise exception 'control text not found'; end if;
    execute replace(d, 'now() at time zone (select timezone from clubs where id = p_club)', 'now() at time zone ''UTC'''); end \$\$" || exit 2
  echo "CONTROL utc: the rule's today in UTC"
fi
CED=c9000000-0000-4000-8000-0000000c0001; OWN=c9000000-0000-4000-8000-00000000a001; MAN=c9000000-0000-4000-8000-00000000a002
REC=c9000000-0000-4000-8000-00000000a003; SQ=c9000000-0000-4000-8000-00000000d107
stop
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
# the rule itself is internal (no client grant): evaluated for a signed-in subject by the database owner
rule() { $FT -c "set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^SET' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-60; }
as() { $FT -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL |^DETAIL|^HINT' | head -1 | sed 's/^.*ERROR:  /ERR /' | cut -c1-60; }
for I in "2026-12-12 08:00:00|an ordinary morning" "2027-01-31 21:59:30|23:59:30 on 31 Jan (Beirut)" "2027-01-31 22:00:30|00:00:30 on 1 Feb (Beirut)" \
         "2026-12-31 22:00:30|00:00:30 on 1 Jan 2027 (new year)" "2027-02-28 22:00:30|00:00:30 on 1 Mar 2027 (after February)" \
         "2027-03-27 21:59:30|23:59:30 EET, 27 Mar (before the spring change)" "2027-03-27 22:00:30|01:00:30 EEST, 28 Mar (after the spring change)" \
         "2027-10-30 20:59:30|23:59:30 EEST, 30 Oct (before the autumn change)" "2027-10-30 21:30:00|23:30 EET, 30 Oct (the repeated hour)" \
         "2027-10-30 22:00:30|00:00:30 EET, 31 Oct (after the autumn change)"; do
  AT=${I%%|*}; WHAT=${I#*|}
  TODAY=$(python3 -c "from zoneinfo import ZoneInfo; from datetime import datetime, timezone; print(datetime.fromisoformat('$AT').replace(tzinfo=timezone.utc).astimezone(ZoneInfo('Asia/Beirut')).date())")
  dd() { python3 -c "from datetime import date, timedelta; print(date.fromisoformat('$TODAY') - timedelta(days=$1))"; }
  start "$AT"
  echo "== $WHAT: club today $TODAY (zoneinfo); database today $($FT -c "select (now() at time zone 'Asia/Beirut')::date")"
  # a walk-in played on T−93 with a card payment, written as the desk would have (database owner)
  B=$($FT -c "set session_replication_role = replica; insert into bookings (club_id, court_id, guest_name, guest_phone, start_at, end_at, status, source, price_usd, created_by)
       values ('$CED', '$SQ', 'Window Guest', '03 999 093', (date '$(dd 93)' + time '05:00') at time zone 'Asia/Beirut', (date '$(dd 93)' + time '05:30') at time zone 'Asia/Beirut', 'confirmed', 'staff', 24, '$REC') returning id" | head -1)
  $FT -c "insert into club_ledger (club_id, booking_id, kind, method, amount_cents, recorded_by, recorded_at, request_id) values ('$CED', '$B', 'payment', 'card', 1000, '$REC', (date '$(dd 93)' + time '05:45') at time zone 'Asia/Beirut', gen_random_uuid())" >/dev/null
  K=$(as $MAN "select customer_key from club_customers('$CED', 'Window Guest', 5, 0) limit 1")
  V() { rule $1 "select string_agg(club_money_day_visible('$CED', d)::text, ' ' order by o) from (values (0, date '$TODAY'), (1, date '$(dd 91)'), (2, date '$(dd 92)'), (3, date '$(dd 93)'), (4, date '$(dd 94)')) v(o, d)"; }
  chk "[$WHAT] manager: today, T−91, T−92 visible; T−93, T−94 not" "$(V $MAN)" "true true true false false"
  chk "[$WHAT] receptionist: the same window" "$(V $REC)" "true true true false false"
  chk "[$WHAT] owner: every day (T−400 included)" "$(V $OWN) $(rule $OWN "select club_money_day_visible('$CED', date '$(dd 400)')")" "true true true true true t"
  chk "[$WHAT] manager: the day's money for T−92 answers; for T−93 refused (outside_money_window)" \
    "$(as $MAN "select count(*) >= 0 from club_money_day('$CED', '$(dd 92)')") $(as $MAN "select count(*) from club_money_day('$CED', '$(dd 93)')")" "t ERR outside_money_window"
  chk "[$WHAT] manager: the T−93 booking shows its price; paid, owed and owed back hidden (NULL, never 0); money_hidden" \
    "$(as $MAN "select (price_cents is not null and paid_cents is null and outstanding_cents is null and refund_due_cents is null and money_hidden)::text from club_customer_bookings('$CED', '$K', 50) where booking_id = '$B'")" "true"
  chk "[$WHAT] owner: the same booking's paid amount shown (1000)" "$(as $OWN "select paid_cents from club_customer_bookings('$CED', '$K', 50) where booking_id = '$B'")" "1000"
  $FT -c "set session_replication_role = replica; delete from club_ledger where booking_id = '$B'; delete from bookings where id = '$B'" >/dev/null
  stop
done
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "MONEY WINDOW AT EXACT INSTANTS: PASS" || echo "MONEY WINDOW AT EXACT INSTANTS: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
