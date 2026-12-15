#!/usr/bin/env bash
# 0121 conversations and read state (docs/notifications/CONTRACT.md "Conversations", "Read state"). On a scratch copy of
# courtbook_test (run.sh builds it with 0121). LOCAL ONLY.
#   PSQL="sudo -u postgres psql" bash supabase/tests/notifications/conversations.sh
#   WITHOUT_DRAFT=1 ...   negative control: 0121 undone first; the conversation and version checks must fail
# Concurrency is made deterministic with gates (advisory locks held by a named session) and waits on pg_stat_activity,
# never on sleeps: a message is held "in flight" (inserted, not committed) exactly while a read-through runs.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_conversations; DOWN=supabase/rollback/0121_down.sql
$PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T template courtbook_test" >/dev/null 2>&1 || { echo "run run.sh first"; exit 2; }
cleanup() { $PSQL -q -d postgres -c "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'courtbook_conversations' and pid <> pg_backend_pid()" >/dev/null 2>&1; $PSQL -q -d postgres -c "drop database if exists courtbook_conversations" >/dev/null 2>&1; }
trap cleanup EXIT
$PSQL -q -d $T -X -At -c "select to_regclass('public.conversation_reads')" | grep -q conversation_reads || { echo "0121 is not in courtbook_test (run run.sh on this branch)"; exit 2; }
[ -z "${WITHOUT_DRAFT:-}" ] || $PSQL -q -d $T -X -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1 || { echo "the undo does not apply"; exit 2; }

P1=11111111-1111-1111-1111-111111111111; P2=22222222-2222-2222-2222-222222222222; P3=55555555-5555-4555-8555-555555555555
ADMIN=33333333-3333-3333-3333-333333333333
q()  { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role authenticated; set request.jwt.claim.sub = '$1'" -c "$2" 2>&1; }
# 0149 (0.9.0, internal helper grants): unread_conversation_count is the server's; players read the number through
# unread_notice_counts (website src/lib/noticeCounts.ts, app mobile/lib/conversations.ts). At that stage the reference
# count is taken as the server for the player's id, which is what unread_notice_counts runs (14 Dec, rc2 numbered CI).
H0149=$(ls supabase/migrations | grep -c "_internal_helper_grants\.sql" || true)
uc() { if [ "$H0149" != 0 ]; then $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -c "set role service_role; set request.jwt.claim.sub = '$1'" -c "select unread_conversation_count()" 2>&1; else as "$1" "select unread_conversation_count()"; fi; }
status=0; n=0
ok() { n=$((n + 1)); echo "ok   $1"; }
bad() { n=$((n + 1)); echo "FAIL $1${2:+: $2}"; status=1; }
expect() { [ "$2" = "$3" ] && ok "$1" || bad "$1" "wanted [$3], got [$2]"; }
has() { echo "$2" | grep -q -- "$3" && ok "$1" || bad "$1" "wanted '$3' in [$2]"; }

# ---- gates: deterministic synchronization ----
gate_close() { $PSQL -d $T -X -q -c "set application_name = 'gate_$1'" -c "select pg_advisory_lock(hashtext('$1'))" -c "select pg_sleep(600)" >/dev/null 2>&1 &
  for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_locks l join pg_stat_activity a on a.pid = l.pid where a.application_name = 'gate_$1' and l.locktype = 'advisory' and l.granted")" = 1 ] && return 0; sleep 0.05; done; echo "gate $1 did not close"; exit 2; }
gate_open() { q "select pg_terminate_backend(pid) from pg_stat_activity where application_name = 'gate_$1'" >/dev/null; }
# wait until a named session is blocked on a lock (the gate, or a row lock)
wait_blocked() { for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_stat_activity where application_name = '$1' and wait_event_type = 'Lock'")" = 1 ] && return 0; sleep 0.05; done; echo "session $1 never blocked"; return 1; }
wait_gone() { for _ in $(seq 1 400); do [ "$(q "select count(*) from pg_stat_activity where application_name = '$1'")" = 0 ] && return 0; sleep 0.05; done; echo "session $1 never finished"; return 1; }
# a message from $2 in game $1, inserted but held uncommitted behind gate $3 (named session msg_$3)
inflight() { $PSQL -d $T -X -q -At -c "set application_name = 'msg_$3'; set role authenticated; set request.jwt.claim.sub = '$2'" -c "begin" -c "insert into match_messages (match_id, profile_id, body) values ('$1', '$2', 'in flight') returning seq" -c "select pg_advisory_lock(hashtext('$3'))" -c "commit" > /tmp/conv_inflight_$3.txt 2>&1 &
  wait_blocked "msg_$3" || exit 2; }
say() { as "$2" "insert into match_messages (match_id, profile_id, body) values ('$1', '$2', '${3:-hello}') returning seq" | tail -1; }
counts() { as "$1" "select notices || '/' || messages from unread_notice_counts()"; }

# ---- fixtures: three adults who accepted the rules; P1 organises games, P2 and P3 accepted ----
q "update profiles set name = coalesce(name, 'Player ' || left(id::text, 4)), rules_accepted_at = coalesce(rules_accepted_at, now()),
     age_confirmed_at = coalesce(age_confirmed_at, now()), age_confirmed_via = coalesce(age_confirmed_via, 'web') where id in ('$P1', '$P2', '$P3')" >/dev/null 2>&1 \
  || q "update profiles set rules_accepted_at = coalesce(rules_accepted_at, now()) where id in ('$P1', '$P2', '$P3')" >/dev/null
q "delete from player_blocks where blocker_id in ('$P1', '$P2', '$P3')" >/dev/null; q "delete from match_hidden where profile_id in ('$P1', '$P2', '$P3')" >/dev/null
q "delete from account_suspensions where profile_id in ('$P1', '$P2', '$P3')" >/dev/null 2>&1
CLUB=$(q "select id from clubs where slug = 'batroun'")
game() { q "insert into matches (club_id, sport, organizer_id, start_at, end_at, players_needed, status, join_mode) values ('$CLUB', 'tennis', '$P1', now() + interval '3 days', now() + interval '3 days 1 hour', 3, 'open', 'open') returning id" | head -1; }
member() { q "insert into match_players (match_id, profile_id, status, joined_at) values ('$1', '$2', 'accepted', now() - interval '1 hour') on conflict (match_id, profile_id) do update set status = 'accepted', joined_at = now() - interval '1 hour'" >/dev/null; }
G=$(game); member $G $P2; member $G $P3
echo "$G" | grep -qE '^[0-9a-f-]{36}$' || { echo "could not make a game: $G"; exit 2; }
q "delete from notifications where profile_id in ('$P1', '$P2', '$P3')" >/dev/null
q "delete from conversation_reads where profile_id in ('$P1', '$P2', '$P3')" >/dev/null 2>&1

echo "== Messages counts conversations, not messages"
for i in 1 2 3 4 5 6 7 8 9 10; do say $G $P2 "m$i" >/dev/null; done
expect "M1 ten messages in one game: Messages = 1 (the Bell counts no chat)" "$(counts $P1)" "0/1"
TEN="'$G'"; for i in 1 2 3 4 5 6 7 8 9; do g=$(game); member $g $P2; say $g $P2 >/dev/null; TEN="$TEN,'$g'"; done
expect "M2 ten games with a new message: Messages = 10" "$(counts $P1)" "0/10"
expect "M3 my own messages never make a conversation unread" "$(say $G $P1 'mine' >/dev/null; as $P1 "select count(*) from my_conversations(100) where match_id = '$G' and unread")" "1"
expect "M3b the sender's own messages: P2 wrote in ten games; only G (where P1 just wrote) is unread for P2 among them" "$(as $P2 "select count(*) from my_conversations(100) c where c.unread and c.match_id in ($TEN)")" "1"

echo "== the atomic read-through"
TOP=$(as $P1 "select max(seq) from conversation_messages('$G')")
r=$(as $P1 "select read_seq || '/' || unread from mark_conversation_read('$G', $TOP)")
expect "R1 read up to what was received: nothing left unread in that game" "$r|$(counts $P1)" "$TOP/false|0/9"
expect "R1b only that game changed (opening one conversation clears only its own state)" "$(as $P1 "select count(*) from my_conversations(100) where unread")" "9"
gate_close g1
inflight $G $P2 g1                               # a message is being written while the reader marks what it received
TOP=$(as $P1 "select max(seq) from conversation_messages('$G')")   # the reader's fetch cannot see it yet
$PSQL -d $T -X -q -At -c "set application_name = 'reader1'; set role authenticated; set request.jwt.claim.sub = '$P1'" -c "select read_seq || '/' || unread from mark_conversation_read('$G', $TOP)" > /tmp/conv_reader1.txt 2>&1 &
wait_blocked reader1 && ok "R2 the read-through waits for the message in flight (head row), it does not race it" || bad "R2"
gate_open g1; wait_gone reader1; wait_gone msg_g1
SEQ=$(grep -E '^[0-9]+$' /tmp/conv_inflight_g1.txt | head -1)
expect "R2b the message in flight got the next number" "$SEQ" "$((TOP + 1))"
expect "R2c the read-through stopped at what the reader received; that message stays unread" "$(cat /tmp/conv_reader1.txt)|$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")" "$TOP/true|t"
S2=$(say $G $P3 after)
expect "R3 a message right after the read-through is unread too" "$(as $P1 "select read_seq || '/' || unread from mark_conversation_read('$G', $SEQ)")" "$SEQ/true"
expect "R4 then read through it: read" "$(as $P1 "select read_seq || '/' || unread from mark_conversation_read('$G', $S2)")" "$S2/false"
expect "R5 repeating, or an older boundary, never moves the cursor back" "$(as $P1 "select read_seq from mark_conversation_read('$G', $S2)")|$(as $P1 "select read_seq from mark_conversation_read('$G', 1)")" "$S2|$S2"
expect "R6 a boundary past the last message is clamped (no marking of messages not yet written)" "$(as $P1 "select read_seq from mark_conversation_read('$G', 999999)")" "$S2"
X=$(say $G $P2 x1); Y=$(say $G $P2 x2)
$PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P1'" -c "select read_seq from mark_conversation_read('$G', $Y)" > /tmp/conv_d1.txt 2>&1 &
$PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P1'" -c "select read_seq from mark_conversation_read('$G', $X)" > /tmp/conv_d2.txt 2>&1 &
wait
expect "R7 two devices marking at once: the furthest wins" "$(as $P1 "select read_seq from mark_conversation_read('$G', 0)")" "$Y"
echo "-- identical timestamps and concurrent senders"
A=$(as $P2 "begin; insert into match_messages (match_id, profile_id, body) values ('$G', '$P2', 'same tx 1'), ('$G', '$P2', 'same tx 2') returning seq; commit;" | grep -E '^[0-9]+$' | paste -sd/)
expect "T1 two messages with the same timestamp get two numbers, in order" "$(q "select count(distinct created_at) || ':' || count(distinct seq) from match_messages where match_id = '$G' and body like 'same tx %'")" "1:2"
expect "T1b reading up to the first leaves the second unread" "$(as $P1 "select unread from mark_conversation_read('$G', ${A%%/*})")" "t"
gate_close g2; gate_close g3
inflight $G $P2 g2
$PSQL -d $T -X -q -At -c "set application_name = 'msg_g3'; set role authenticated; set request.jwt.claim.sub = '$P3'" -c "insert into match_messages (match_id, profile_id, body) values ('$G', '$P3', 'second sender') returning seq" > /tmp/conv_s3.txt 2>&1 &
wait_blocked msg_g3 && ok "T2 a second sender waits for the first (one number at a time per game)" || bad "T2"
gate_open g3; gate_open g2; wait_gone msg_g2; wait_gone msg_g3
s2=$(grep -E '^[0-9]+$' /tmp/conv_inflight_g2.txt | head -1); s3=$(grep -E '^[0-9]+$' /tmp/conv_s3.txt | head -1)
expect "T2b numbers follow commit order (the first sender's is lower)" "$([ -n "$s2" ] && [ -n "$s3" ] && [ "$s2" -lt "$s3" ] && echo ordered || echo "$s2 vs $s3")" "ordered"
expect "T2c no two messages share a number" "$(q "select count(*) = count(distinct seq) from match_messages where match_id = '$G'")" "t"

echo "== access, account switching, lost membership, deleted and blocked messages"
expect "A1 another account's read state is its own (switching accounts)" "$(as $P3 "select unread from my_conversations(100) where match_id = '$G'")|$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")" "t|t"
O=$(q "select id from profiles where id not in ('$P1', '$P2', '$P3', '$ADMIN') limit 1")
has "A2 a non-member cannot mark, read or list the conversation: reading says no_access explicitly (not an empty list)" "$(as $O "select * from mark_conversation_read('$G', 1)" | head -1)|$(as $O "select count(*) from conversation_messages('$G')" | head -1)|$(as $O "select count(*) from my_conversations(100) where match_id = '$G'")" "no_access.*|.*no_access.*|0"
q "update match_players set status = 'removed' where match_id = '$G' and profile_id = '$P3'" >/dev/null 2>&1 || q "delete from match_players where match_id = '$G' and profile_id = '$P3'" >/dev/null
has "A3 lost membership: the conversation leaves the list and the count, marking is refused" "$(as $P3 "select count(*) from my_conversations(100) where match_id = '$G'")|$(as $P3 "select * from mark_conversation_read('$G', 1)")" "^0|.*no_access"
member $G $P3
D=$(say $G $P2 "to delete"); as $P2 "select delete_match_message(id) from match_messages where seq = $D and match_id = '$G'" >/dev/null
as $P1 "select mark_conversation_read('$G', $D - 1)" >/dev/null
expect "A4 a deleted message makes nothing unread" "$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")" "f"
q "insert into player_blocks (blocker_id, blocked_id) values ('$P1', '$P3')" >/dev/null; say $G $P3 "blocked sender" >/dev/null
expect "A5 a message from someone I blocked makes nothing unread" "$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")" "f"
q "delete from player_blocks where blocker_id = '$P1'" >/dev/null
q "insert into match_hidden (profile_id, match_id) values ('$P1', '$G')" >/dev/null
expect "A6 a game I hid is left out of the list and the count" "$(as $P1 "select count(*) from my_conversations(100) where match_id = '$G'")" "0"
q "delete from match_hidden where profile_id = '$P1'" >/dev/null
has "A7 a failed request (no such game) changes nothing; the retry works" "$(as $P1 "select * from mark_conversation_read(gen_random_uuid(), 5)" | head -1)|$(as $P1 "select unread from mark_conversation_read('$G', (select max(seq) from match_messages where match_id = '$G'))")" "no_access.*|f$"
C=$(game); member $C $P2; say $C $P2 "then it was cancelled" >/dev/null
expect "A7b a cancelled game's chat is closed: it leaves the inbox and the count" "$(as $P1 "select count(*) from my_conversations(100) where match_id = '$C'")|$(q "update matches set status = 'cancelled' where id = '$C'" >/dev/null; as $P1 "select count(*) from my_conversations(100) where match_id = '$C'")" "1|0"
N=$(game); say $N $P1 "before you joined" >/dev/null; q "insert into match_players (match_id, profile_id, status, joined_at) values ('$N', '$P2', 'accepted', now() + interval '1 second')" >/dev/null
expect "A8 a player who joins later: earlier messages are history, not unread" "$(as $P2 "select unread from my_conversations(100) where match_id = '$N'")" "f"
has "A9 clients cannot read the cursors or the heads directly" "$(as $P1 "select count(*) from conversation_reads")|$(as $P1 "select count(*) from conversation_heads")" "permission denied.*permission denied"
has "A10 the inbox carries no message text and no sender" "$(q "select string_agg(parameter_name, ',' order by ordinal_position) from information_schema.parameters where specific_name like 'my_conversations%' and parameter_mode = 'OUT'")" "^match_id,sport,sport_name,club_name,club_slug,timezone,start_at,end_at,status,i_organize,last_message_at,activity_at,unread$"

echo "== leaving and rejoining: the acceptance boundary holds even with a kept cursor (review of #285, finding 4)"
J=$(game); member $J $P2; member $J $P3; j1=$(say $J $P2 "before leaving"); as $P3 "select mark_conversation_read('$J', $j1)" >/dev/null
say $J $P2 "unread when leaving" >/dev/null
q "delete from match_players where match_id = '$J' and profile_id = '$P3'" >/dev/null          # leave_match deletes the row
say $J $P2 "while away 1" >/dev/null; say $J $P1 "while away 2" >/dev/null
has "J1 while away: no access, no count" "$(as $P3 "select count(*) from my_conversations(100) where match_id = '$J'")|$(as $P3 "select * from mark_conversation_read('$J', 99)")" "^0|.*no_access"
q "insert into match_players (match_id, profile_id, status) values ('$J', '$P3', 'accepted')" >/dev/null   # rejoined: joined_at = now()
expect "J2 rejoined with the old cursor: what was written before rejoining is history, not unread" "$(as $P3 "select unread from my_conversations(100) where match_id = '$J'")|$(q "select read_seq from conversation_reads where profile_id = '$P3' and match_id = '$J'")|$(uc $P3)" "f|$j1|$(as $P3 "select count(*) from my_conversations(100) where unread")"
j5=$(say $J $P2 "after rejoining")
expect "J3 a message after rejoining is unread; reading it clears it" "$(as $P3 "select unread from my_conversations(100) where match_id = '$J'")|$(as $P3 "select read_seq || '/' || unread from mark_conversation_read('$J', $j5)")" "t|$j5/false"
expect "J4 the history is still readable after rejoining (all five messages)" "$(as $P3 "select count(*) from conversation_messages('$J')")" "5"

echo "== one access rule for list, count, reading and marking, in every state (review of #288, finding 1)"
# for P3 in game K: the four calls must agree. in-list = counted when unread = readable = markable
state() {   # list | messages | mark   (each: yes / no_access / other)
  local l m k
  l=$(as $P3 "select count(*) from my_conversations(100) where match_id = '$K'"); [ "$l" = 1 ] && l=yes || l=no
  m=$(as $P3 "select count(*) from conversation_messages('$K')" 2>&1 | head -1); case "$m" in *no_access*) m=no_access;; [0-9]*) m=yes;; *) m="other:$m";; esac
  k=$(as $P3 "select read_seq from mark_conversation_read('$K', 1)" 2>&1 | head -1); case "$k" in *no_access*) k=no_access;; [0-9]*) k=yes;; *) k="other:$k";; esac
  echo "$l|$m|$k"
}
K=$(game); member $K $P3; say $K $P1 "hello K" >/dev/null
expect "K1 accepted player: listed, readable, markable" "$(state)" "yes|yes|yes"
q "update match_players set status = 'declined' where match_id = '$K' and profile_id = '$P3'" >/dev/null
expect "K2 removed (declined) by the organiser: refused everywhere" "$(state)" "no|no_access|no_access"
member $K $P3; q "insert into match_hidden (profile_id, match_id) values ('$P3', '$K')" >/dev/null
expect "K3 hidden by the player: refused everywhere (as the list)" "$(state)" "no|no_access|no_access"
q "delete from match_hidden where profile_id = '$P3' and match_id = '$K'" >/dev/null
q "delete from match_players where match_id = '$K' and profile_id = '$P3'" >/dev/null
expect "K4 left the game: refused everywhere" "$(state)" "no|no_access|no_access"
member $K $P3; q "update matches set status = 'cancelled' where id = '$K'" >/dev/null
expect "K5 game cancelled: refused everywhere, the organiser too" "$(state)|$(as $P1 "select count(*) from conversation_messages('$K')" 2>&1 | grep -c no_access)|$(as $P1 "select * from mark_conversation_read('$K', 1)" 2>&1 | grep -c no_access)" "no|no_access|no_access|1|1"
q "update matches set status = 'open' where id = '$K'" >/dev/null
expect "K6 back to normal: allowed everywhere again" "$(state)" "yes|yes|yes"
echo "-- a removal or cancellation in flight while the player marks: never interleaved, never waited for"
k2=$(say $K $P1 "second"); gate_close kr
$PSQL -d $T -X -q -c "set application_name = 'remover'" -c "begin" -c "select 1 from matches where id = '$K' for update" -c "delete from match_players where match_id = '$K' and profile_id = '$P3'" -c "select pg_advisory_lock(hashtext('kr'))" -c "commit" >/dev/null 2>&1 &
for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_stat_activity where application_name = 'remover' and wait_event_type = 'Lock'")" = 1 ] && break; sleep 0.05; done
t0=$(date +%s%N); r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P3'; set statement_timeout = '2s'" -c "select read_seq from mark_conversation_read('$K', $k2)" 2>&1); ms=$(( ($(date +%s%N) - t0) / 1000000 ))
expect "K7 the removal holds the game: marking answers 'busy' at once (no wait, no deadlock), and records nothing" "$(echo "$r" | grep -o 'busy' | head -1)|$([ $ms -lt 1500 ] && echo fast || echo "waited ${ms}ms")|$(q "select coalesce(max(read_seq), 0) < $k2 from conversation_reads where profile_id = '$P3' and match_id = '$K'")" "busy|fast|t"
gate_open kr; wait_gone remover
expect "K8 once the removal is committed: no_access" "$(state)" "no|no_access|no_access"
member $K $P3; gate_close kc
$PSQL -d $T -X -q -c "set application_name = 'canceller'" -c "begin" -c "update matches set status = 'cancelled' where id = '$K'" -c "select pg_advisory_lock(hashtext('kc'))" -c "commit" >/dev/null 2>&1 &
for _ in $(seq 1 200); do [ "$(q "select count(*) from pg_stat_activity where application_name = 'canceller' and wait_event_type = 'Lock'")" = 1 ] && break; sleep 0.05; done
r=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P3'; set statement_timeout = '2s'" -c "select read_seq from mark_conversation_read('$K', $k2)" 2>&1)
m=$($PSQL -d $T -X -q -At -c "set role authenticated; set request.jwt.claim.sub = '$P3'; set statement_timeout = '2s'" -c "select count(*) from conversation_messages('$K')" 2>&1)
expect "K9 a cancellation in flight: marking is 'busy'; reading still sees the committed state (open, so readable)" "$(echo "$r" | grep -o busy | head -1)|$m" "busy|2"
gate_open kc; wait_gone canceller
expect "K10 once the cancellation is committed: no_access everywhere" "$(state)" "no|no_access|no_access"
q "update matches set status = 'open' where id = '$K'" >/dev/null

echo "== pagination: deterministic, complete, independent of the count"
q "delete from conversation_reads where profile_id = '$P1'" >/dev/null
for i in $(seq 1 25); do g=$(game); q "update matches set created_at = now() - interval '1 day' where id = '$g'" >/dev/null; done   # 25 games with no messages, same age
all=""; at=""; mid=""; pages=0
while :; do
  rows=$(as $P1 "select match_id || ' ' || activity_at from my_conversations(7${at:+, '$at'::timestamptz, '$mid'::uuid})")
  [ -z "$rows" ] && break; pages=$((pages + 1)); all="$all"$'\n'"$rows"
  last=$(echo "$rows" | tail -1); mid=${last%% *}; at=${last#* }; [ $pages -gt 20 ] && break
done
total=$(as $P1 "select count(*) from matches m where m.organizer_id = '$P1' and m.status <> 'cancelled' and not exists (select 1 from match_hidden h where h.match_id = m.id and h.profile_id = '$P1')")
got=$(echo "$all" | grep -cE '^[0-9a-f-]{36} ')
expect "P1 pages of 7 reach every conversation exactly once" "$got|$(echo "$all" | grep -E '^[0-9a-f-]{36} ' | cut -d' ' -f1 | sort -u | wc -l)" "$total|$total"
expect "P2 the same order twice (ties broken by game id)" "$(as $P1 "select string_agg(match_id::text, ',') from my_conversations(100)")" "$(as $P1 "select string_agg(match_id::text, ',') from my_conversations(100)")"
expect "P3 the unread count does not depend on the page loaded" "$(as $P1 "select messages from unread_notice_counts()")" "$(as $P1 "select count(*) from my_conversations(100) where unread")"

echo "== the legacy chat notice (old clients) follows the cursor"
q "delete from notifications where profile_id = '$P1'" >/dev/null
as $P1 "select mark_conversation_read('$G', (select max(seq) from match_messages where match_id = '$G'))" >/dev/null
L1=$(say $G $P2 legacy1); L2=$(say $G $P2 legacy2)
expect "L0 the old protocol still writes one unread chat notice per game" "$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$G' and kind = 'match_message' and read_at is null")" "1"
expect "L1 read-through to the first of two: the legacy notice stays unread (the second is unseen)" "$(as $P1 "select unread from mark_conversation_read('$G', $L1)")|$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$G' and kind = 'match_message' and read_at is null")" "t|1"
expect "L2 read-through to the last: the legacy notice is read too" "$(as $P1 "select unread from mark_conversation_read('$G', $L2)")|$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$G' and kind = 'match_message' and read_at is null")" "f|0"
L3=$(say $G $P2 legacy3); L4=$(say $G $P2 legacy4)
as $P1 "select mark_notices_read_for('$G', null)" >/dev/null
expect "L3 the OLD protocol (mark by game) loses the unseen message: its notice is read while a message is unread; the cursor still knows (old clients cannot guarantee this)" "$(q "select count(*) from notifications where profile_id = '$P1' and match_id = '$G' and kind = 'match_message' and read_at is null")|$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")" "0|t"

echo "== opening a game does not clear its chat; opening a chat does not clear the game's notices"
as $P1 "select mark_conversation_read('$G', (select max(seq) from match_messages where match_id = '$G'))" >/dev/null
say $G $P2 "unread chat" >/dev/null
q "insert into notifications (profile_id, kind, match_id, body) values ('$P1', 'join_request', '$G', 'someone asked to join')" >/dev/null
JR=$(q "select id || ',' || rev from notifications where profile_id = '$P1' and kind = 'join_request' and match_id = '$G'")
gstate() { echo "$(as $P1 "select count(*) from notifications where profile_id = '$P1' and read_at is null and kind <> 'match_message'")/$(as $P1 "select unread from my_conversations(100) where match_id = '$G'")"; }
expect "O1 before: the game's notice unread (Bell 1), its chat unread" "$(gstate)" "1/t"
as $P1 "select mark_notices_read_v('[{\"id\": \"${JR%,*}\", \"rev\": ${JR#*,}}]')" >/dev/null
expect "O2 opening the game marks its notices (with their versions): the chat stays unread" "$(gstate)" "0/t"
q "update notifications set read_at = null where id = '${JR%,*}'" >/dev/null
as $P1 "select mark_conversation_read('$G', (select max(seq) from match_messages where match_id = '$G'))" >/dev/null
expect "O3 opening the chat clears its conversation only; the Bell keeps the game's notice" "$(gstate)" "1/f"
q "update notifications set read_at = now() where id = '${JR%,*}'" >/dev/null

echo "== version-aware marking of general notices"
q "insert into notifications (profile_id, kind, booking_id, body) select '$P1', 'booking_changed', id, 'v1' from bookings where player_id = '$P1' limit 1" >/dev/null 2>&1 \
  || q "insert into notifications (profile_id, kind, body) values ('$P1', 'booking_changed', 'v1')" >/dev/null
V=$(q "select id || ',' || rev from notifications where profile_id = '$P1' and body = 'v1'"); VID=${V%,*}; VR=${V#*,}
q "update notifications set body = 'v2', rev = rev + 1, created_at = now() where id = '$VID'" >/dev/null   # refreshed in place (as put_booking_notice does)
r=$(as $P1 "select mark_notices_read_v('[{\"id\": \"$VID\", \"rev\": $VR}]')")
expect "N1 marking the version displayed (v1) after a refresh: not marked, reported stale" "$(echo "$r" | tr -d ' ')|$(q "select read_at is null from notifications where id = '$VID'")" "{\"stale\":[\"$VID\"],\"marked\":0,\"unknown\":[]}|t"
expect "N2 marking the current version: marked; again: no change, no error" "$(as $P1 "select (mark_notices_read_v('[{\"id\": \"$VID\", \"rev\": $((VR + 1))}]')->>'marked')")|$(as $P1 "select (mark_notices_read_v('[{\"id\": \"$VID\", \"rev\": $((VR + 1))}]')->>'marked')")" "1|0"
expect "N3 someone else's notice: neither marked nor revealed (unknown)" "$(as $P2 "select mark_notices_read_v('[{\"id\": \"$VID\", \"rev\": $((VR + 1))}]')->'unknown'" | tr -d ' ')" "[\"$VID\"]"
has "N4 malformed input is refused as a whole" "$(as $P1 "select mark_notices_read_v('[{\"id\": \"nope\", \"rev\": 1}]')")" "bad_items"
BP=$(q "select id || ' ' || player_id from bookings where status = 'confirmed' and player_id is not null limit 1")
if [ -n "$BP" ]; then
  B=${BP% *}; BPL=${BP#* }
  q "delete from notifications where booking_id = '$B'" >/dev/null
  q "select put_booking_notice('$BPL', 'booking_changed', '$B', null, 'first')" >/dev/null
  R1=$(q "select rev from notifications where booking_id = '$B'")
  q "select put_booking_notice('$BPL', 'booking_changed', '$B', null, 'second')" >/dev/null
  expect "N5 the booking notice writer bumps the version when it refreshes in place" "$R1|$(q "select rev || ':' || body from notifications where booking_id = '$B'")" "1|2:second"
else bad "N5 needs a confirmed booking in the test database"; fi

echo "== closing accounts leave the notice queue at once"
q "insert into notice_outbox (source, profile_id, kind, match_id, body, actor_id) values ('notice', '$P2', 'player_joined', '$G', 'Player x joined', '$P3'), ('notice', '$P3', 'player_left', '$G', 'y left', '$P2')" >/dev/null
q "insert into account_deletions (subject_id, requested_via) values ('$P3', 'web')" >/dev/null
expect "Q1 queued notices to or naming a closing account: dropped and their text cleared" "$(q "select string_agg(status || ':' || (body is null), ',' order by id) from notice_outbox where match_id = '$G' and kind in ('player_joined', 'player_left')")" "dropped:true,dropped:true"
q "delete from account_deletions where subject_id = '$P3'" >/dev/null

echo "== audited admin recovery"
q "insert into notice_outbox (source, profile_id, kind, match_id, body, attempts, escalated_at, next_attempt_at) values ('notice', '$P2', 'player_joined', '$G', 'z', 10, now(), now() + interval '1 hour')" >/dev/null
EID=$(q "select max(id) from notice_outbox")
as $ADMIN "select retry_notice_now($EID)" >/dev/null; as $ADMIN "select resolve_notice($EID, 'not_needed')" >/dev/null
expect "U1 Retry now and Resolve are recorded: who, what, which, why" "$(q "select string_agg(action || ':' || (admin_id = '$ADMIN') || ':' || coalesce(outbox_id::text, '-') || ':' || affected || ':' || coalesce(reason, '-'), ',' order by id) from notice_admin_actions where outbox_id = $EID")" "retry_now:true:$EID:1:-,resolve:true:$EID:1:not_needed"
has "U2 no client reads the audit" "$(as $ADMIN "select count(*) from notice_admin_actions")" "permission denied"

echo "== undo keeps every row; re-apply numbers what came meanwhile and seeds cursors from the legacy notices"
# two conversations with a kept cursor behind an unread message: R is read through the legacy notices WHILE undone,
# S is left alone (review of #285, finding 6)
R=$(game); member $R $P2; r1=$(say $R $P2 "r1"); as $P1 "select mark_conversation_read('$R', $r1)" >/dev/null; say $R $P2 "r2" >/dev/null
S=$(game); member $S $P2; s1=$(say $S $P2 "s1"); as $P1 "select mark_conversation_read('$S', $s1)" >/dev/null; say $S $P2 "s2" >/dev/null
for g in $R $S; do   # each has its legacy unread chat notice (as the message trigger leaves it), dated with the unread message
  q "insert into notifications (profile_id, kind, match_id, body) select '$P1', 'match_message', '$g', 'New message' where not exists (select 1 from notifications where profile_id = '$P1' and match_id = '$g' and kind = 'match_message' and read_at is null)" >/dev/null
  q "update notifications set created_at = (select max(created_at) from match_messages where match_id = '$g') where profile_id = '$P1' and match_id = '$g' and kind = 'match_message' and read_at is null" >/dev/null
done
before=$(q "select (select count(*) from conversation_reads) || '/' || (select count(*) from notice_admin_actions) || '/' || (select count(*) from match_messages)")
expect "Z1 the undo applies and destroys no row (cursors, audit, messages)" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1; echo $?)|$(q "select (select count(*) from conversation_reads) || '/' || (select count(*) from notice_admin_actions) || '/' || (select count(*) from match_messages)")" "0|$before"
H=$(game); member $H $P2
q "insert into match_messages (match_id, profile_id, body) values ('$H', '$P2', 'old 1'), ('$H', '$P2', 'old 2'), ('$H', '$P2', 'new 3')" >/dev/null
for m in "old 1:3" "old 2:2" "new 3:1"; do q "update match_messages set created_at = now() - interval '${m#*:} minutes' where match_id = '$H' and body = '${m%:*}'" >/dev/null; done   # the guard stamps now(); age them
q "insert into notifications (profile_id, kind, match_id, body, created_at) values ('$P1', 'match_message', '$H', 'New message', now() - interval '90 seconds')" >/dev/null
expect "Z2 while undone, messages are written without a number" "$(q "select count(*) from match_messages where match_id = '$H' and seq is null")" "3"
expect "Z3 re-apply: all numbered in time order" "$($PSQL -d $T -X -q -v ON_ERROR_STOP=1 -f supabase/migrations/0121_conversations_read_state.sql >/dev/null 2>&1; echo $?)|$(q "select string_agg(body, ',' order by seq) from match_messages where match_id = '$H'")" "0|old 1,old 2,new 3"
expect "Z4 cursors seeded: P1 (unread notice since after 'old 2') read up to 'old 2'; P2 (no notice) read everything" "$(q "select (select x.body from match_messages x where x.match_id = '$H' and x.seq = r.read_seq) from conversation_reads r where r.match_id = '$H' and r.profile_id = '$P1'")|$(q "select read_seq from conversation_reads where match_id = '$H' and profile_id = '$P2'")" "old 2|3"
expect "Z5 so P1 sees that game unread, exactly as the legacy notice said" "$(as $P1 "select unread from my_conversations(100) where match_id = '$H'")" "t"

echo "-- read state that changed while undone (re-run the undo, change it through the legacy notices only, re-apply)"
$PSQL -d $T -X -q -v ON_ERROR_STOP=1 -1 -f $DOWN >/dev/null 2>&1 || bad "Z6 the second undo applies"
q "insert into match_messages (match_id, profile_id, body) values ('$R', '$P2', 'r3 while undone')" >/dev/null
q "update notifications set read_at = now() where profile_id = '$P1' and match_id = '$R' and kind = 'match_message' and read_at is null" >/dev/null   # an old client read it all
rs_before=$(q "select read_seq from conversation_reads where profile_id = '$P1' and match_id = '$R'")
$PSQL -d $T -X -q -v ON_ERROR_STOP=1 -f supabase/migrations/0121_conversations_read_state.sql >/dev/null 2>&1 || bad "Z6 the re-apply applies"
expect "Z6 read while undone: the kept cursor is moved forward to the head; the game is not unread" "$rs_before|$(q "select read_seq = (select last_seq from conversation_heads where match_id = '$R') from conversation_reads where profile_id = '$P1' and match_id = '$R'")|$(as $P1 "select unread from my_conversations(100) where match_id = '$R'")" "$r1|t|f"
expect "Z7 left alone while undone: still unread, its cursor not moved" "$(as $P1 "select unread from my_conversations(100) where match_id = '$S'")|$(q "select read_seq from conversation_reads where profile_id = '$P1' and match_id = '$S'")" "t|$s1"
after=$(q "select string_agg(profile_id || match_id || read_seq, ',' order by profile_id, match_id) from conversation_reads")
$PSQL -d $T -X -q -v ON_ERROR_STOP=1 -f supabase/migrations/0121_conversations_read_state.sql >/dev/null 2>&1
expect "Z8 the marker is gone; a plain re-run moves no cursor" "$(q "select coalesce(to_regclass('public.conversation_undo_marks')::text, 'none')")|$([ "$after" = "$(q "select string_agg(profile_id || match_id || read_seq, ',' order by profile_id, match_id) from conversation_reads")" ] && echo same || echo moved)" "none|same"

[ $status -eq 0 ] && echo "PASSED $n of $n" || echo "FAILED (see above)"
exit $status
