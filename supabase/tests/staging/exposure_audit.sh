#!/usr/bin/env bash
# The staging exposure audit (supabase/staging/exposure_audit.sql) on a copy of club090 (s9) with s10 and later:
#   E1 test accounts only (a plus-address of the contact mailbox organises an open game): X1–X8 all ok
#   E2 a REAL account organises an upcoming open game: X4 and X5 FAIL and name only its id prefix (no name, no email)
#   E3 a REAL account is a listed coach: X8 FAILS
#   E4 the audit writes nothing (read-only transaction), so the database is unchanged by running it
#   PSQL="sudo -u postgres psql" bash supabase/tests/staging/exposure_audit.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=exposure_t; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-9]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ex.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ex.err; exit 2; }
done
pass=0; fail=0; ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
audit() { $PSQL -X -At -F '|' -d $T -c "set default_transaction_read_only = on" -f supabase/staging/exposure_audit.sql 2>&1 | grep '|'; }
row() { echo "$1" | awk -F'|' -v k="$2" 'index($1, k) == 1 { print $2 "|" $3 }'; }
snap() { db "select (select count(*) from matches) || '/' || (select count(*) from bookings) || '/' || (select count(*) from profiles) || '/' || (select count(*) from coaches)"; }
# the club090 template holds earlier test games and coaches; only data reachable now counts. Make the template's own
# accounts' upcoming open games and listed coaches unreachable first, so E1 measures the fixture alone.
db "update matches set status = 'cancelled' where status = 'open' and start_at > now();
    update coaches set active = false" >/dev/null
CLUB=$(db "select id from clubs where active and fixture_retired_at is null order by is_demo, name limit 1")
TST=$(db "insert into auth.users (id, email) values (gen_random_uuid(), 'matchslot.contact+ex-test@gmail.com') returning id")
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$TST', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4);
    select post_match('$CLUB', 'padel', now() + interval '2 days', now() + interval '2 days 90 minutes', 2, 6, 3, 'a test game', null, 'open'); commit" >/dev/null
[ "$(db "select count(*) from matches where organizer_id = '$TST' and status = 'open'")" = 1 ] || { echo "the test game could not be posted"; exit 2; }
S0=$(snap); A=$(audit)
bad=$(echo "$A" | awk -F'|' '$2 != "t" { print $1 }')
[ -z "$bad" ] && [ "$(row "$A" X3 | cut -d'|' -f1)" = t ] && ok "E1 test accounts only: every row ok ($(row "$A" X3 | cut -d'|' -f2 | cut -c1-60)…)" || no "E1 $bad"
R=$(db "insert into auth.users (id, email) values ('aaaaaaaa-0000-4000-8000-0000000000e1', 'someone.real@example.org') returning id")
db "update profiles set name = 'Real Person' where id = '$R'" >/dev/null
db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '$R', true); select confirm_age(true, 'web'); select accept_community_rules();
    select set_player_level('padel', 4);
    select post_match('$CLUB', 'padel', now() + interval '3 days', now() + interval '3 days 90 minutes', 2, 6, 3, 'a real game', null, 'open'); commit" >/dev/null
A=$(audit)
x4=$(row "$A" X4); x5=$(row "$A" X5)
[ "${x4%%|*}" = f ] && [ "${x5%%|*}" = f ] && echo "$x5" | grep -q aaaaaaaa && ! echo "$A" | grep -q -e "Real Person" -e "someone.real" \
  && ok "E2 a real organiser: X4 and X5 fail, by id prefix only (no name, no email)" || no "E2 $x4 | $x5"
db "insert into coaches (profile_id, sports, levels, price_usd, active, independent_at, whatsapp) values ('$R', '{padel}', '{beginner}', 10, true, now(), '+96170000000')" >/dev/null
A=$(audit); x8=$(row "$A" X8)
[ "${x8%%|*}" = f ] && echo "$x8" | grep -q "account aaaaaaaa, WhatsApp" && ! echo "$A" | grep -q "96170000000" && ok "E3 a real listed coach: X8 fails, no number printed" || no "E3 $x8"
S1=$(snap); audit >/dev/null; [ "$(snap)" = "$S1" ] && ok "E4 the audit changes nothing" || no "E4 $S1 / $(snap)"
echo "exposure audit: $pass passed, $fail failed"; [ $fail = 0 ]
