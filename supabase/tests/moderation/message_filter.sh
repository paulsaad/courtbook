#!/usr/bin/env bash
# Draft 0168 message filter (22 Dec) on a copy of club090 (s9) + 0154-0165 + the draft + the 105-term list (loaded in
# this scratch database only), with the demo-093 fixture for a real game and a real lesson. Local only.
#   M1 every case in docs/moderation/filter-cases-097.tsv (column "proposed") and filter-cases.tsv gives its expected result
#      through the database's own message_has_blocked_term
#   M2 game chat: a refused message is not stored and creates no notice; the sender gets message_not_allowed only (the
#      term is not named); an allowed one is stored
#   M3 lesson chat (lesson_chat_send): the same
#   M4 an empty list refuses nothing (the matching change alone blocks no message)
#   M5 the helpers are not callable by a signed-in account
# CONTROL=noshadda the normalisation also strips the shadda   -> M1 must FAIL (خوّل becomes the term خول)
# CONTROL=rawonly  only 0074's raw rule                      -> M1 must FAIL (tatweel, diacritics, repeats, zero-width)
#   PSQL="psql" bash supabase/tests/moderation/message_filter.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=demo093_filter; SRC=${SRC:-club090}; F=supabase/fixtures/demo-093   # the fixture runs only in demo093* databases
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/097-message-filter/0168_message_filter.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/mf.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/mf.err; exit 2; }
done
. supabase/tests/lib/mutate.sh
[ "${CONTROL:-}" = noshadda ] && mutate_fn $T 'message_normalise(text)' '\u064B-\u0650\u0652-\u065F' '\u064B-\u065F'
[ "${CONTROL:-}" = rawonly ] && mutate_fn $T 'message_has_blocked_term(text)' \
  "        or message_normalise(p_body) ~ message_term_pattern(message_normalise(t.term)));" ");"
mutation_required
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
has() { echo "$1" | grep -q -- "$2"; }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
declare -A ID; for k in reviewer manager reception maya karim; do ID[$k]=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'mf-$k@example.test', now()) returning id"); done
V="-v reviewer=${ID[reviewer]} -v manager=${ID[manager]} -v reception=${ID[reception]} -v maya=${ID[maya]} -v karim=${ID[karim]}"
run() { $PSQL -X -q -d $T $V -c "set courtbook.fixture_target = 'local-disposable'" -f $F/$1 2>&1; }
run setup.sql | grep -q "set up" && run refresh.sql | grep -q "refreshed" || { echo "fixture failed"; exit 2; }

# ---- M4 first: with an empty list nothing is refused
E=$(db "select count(*) filter (where message_has_blocked_term(b)) from (values ('kos emmak'), ('fuuuck you'), ('قحـــبة')) v(b)")
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -f supabase/drafts/097-message-filter/blocked_terms_097.sql >/dev/null || { echo "list did not load"; exit 2; }
N=$(db "select count(*) from blocked_terms")

# ---- M1
work=$(mktemp -d); chmod 755 "$work"
grep -v '^#' docs/moderation/filter-cases-097.tsv | tail -n +2 | grep -v '^$' | awk -F'\t' '{print $2 "\t" $4}' > "$work/c.tsv"
grep -v '^#' docs/moderation/filter-cases.tsv | grep -v '^$' | awk -F'\t' '{print $1 "\t" $2}' >> "$work/c.tsv"; chmod 644 "$work/c.tsv"
WRONG=$($PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "create temp table c(expected text, body text)" -c "\copy c from '$work/c.tsv'" \
  -c "select count(*) || ' cases' from c" -c "select 'WRONG ' || expected || ': ' || body from c where (expected = 'blocked') <> message_has_blocked_term(body)" 2>&1)
rm -rf "$work"
ok "M4 with an empty list nothing is refused; the list loads 105 terms" "$( [ "$E" = 0 ] && [ "$N" = 105 ] && echo yes)" "$E | $N"
ok "M1 every case as expected through the database's own function ($(echo "$WRONG" | head -1))" "$(echo "$WRONG" | grep -q WRONG || echo yes)" "$(echo "$WRONG" | grep WRONG | head -5)"

as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(DETAIL|CONTEXT|HINT|LINE|PL/pgSQL|SQL statement)|^ *\^' | tail -1; }
# ---- M2 game chat: Karim's open game, the reviewer is in it
M=$(db "select id from matches where organizer_id = '${ID[karim]}' and status = 'open' order by start_at desc limit 1")
NB=$(db "select count(*) from notifications"); MB=$(db "select count(*) from match_messages where match_id = '$M'")
G1=$(as "${ID[karim]}" "insert into match_messages (match_id, profile_id, body) values ('$M', '${ID[karim]}', 'yalla kos emmak') returning id")
G2=$(as "${ID[karim]}" "insert into match_messages (match_id, profile_id, body) values ('$M', '${ID[karim]}', 'قحـــبة') returning id")
MA=$(db "select count(*) from match_messages where match_id = '$M'"); NA=$(db "select count(*) from notifications")
G3=$(as "${ID[karim]}" "insert into match_messages (match_id, profile_id, body) values ('$M', '${ID[karim]}', 'see you at 8, court 2 — trip to Kos next week') returning id")
MC=$(db "select count(*) from match_messages where match_id = '$M'")
ok "M2 game chat: refused messages not stored, no notice, only message_not_allowed; an allowed one stored" \
   "$(has "$G1" '^message_not_allowed$' && has "$G2" '^message_not_allowed$' && [ "$MA" = "$MB" ] && [ "$NA" = "$NB" ] && [ "$MC" = $((MB+1)) ] && echo yes)" "$G1 | $G2 | $MB->$MA->$MC | notices $NB->$NA"

# ---- M3 lesson chat: the reviewer's group lesson with Maya and Karim
L=$(db "select l.id from lessons l join coaches c on c.id = l.coach_id where c.profile_id = '${ID[reviewer]}' and l.kind = 'group' order by lower(l.during) desc limit 1")
LB=$(db "select count(*) from lesson_messages where lesson_id = '$L'"); NB=$(db "select count(*) from notifications")
L1=$(as "${ID[maya]}" "select lesson_chat_send('$L', 'b2otlak bel padel bokra 😂')")
ZW=$(python3 -c 'print("\u200b", end="")')   # a zero-width space
L2=$(as "${ID[maya]}" "select lesson_chat_send('$L', 'fu${ZW}ck you coach')")
LA=$(db "select count(*) from lesson_messages where lesson_id = '$L'"); NA=$(db "select count(*) from notifications")
L3=$(as "${ID[maya]}" "select lesson_chat_send('$L', 'المدير خوّل المدرب يغيّر الملعب')")
LC=$(db "select count(*) from lesson_messages where lesson_id = '$L'")
ok "M3 lesson chat: refused messages not stored, no notice, only message_not_allowed; خوّل allowed and stored" \
   "$(has "$L1" '^message_not_allowed$' && has "$L2" '^message_not_allowed$' && [ "$LA" = "$LB" ] && [ "$NA" = "$NB" ] && [ "$LC" = $((LB+1)) ] && echo yes)" "$L1 | $L2 | $L3 | $LB->$LA->$LC | notices $NB->$NA"

# ---- M5
x=$(as "${ID[maya]}" "select message_normalise('x')"; as "${ID[maya]}" "select message_has_blocked_term('x')"; as "${ID[maya]}" "select count(*) from blocked_terms")
ok "M5 the helpers and the list are closed to a signed-in account" "$( [ "$(echo "$x" | grep -c 'permission denied')" = 3 ] && echo yes)" "$x"
echo "message filter: $pass passed, $fail failed"; [ $fail = 0 ]
