#!/usr/bin/env bash
# Aux independent review of drafts 0171 + 0174 (25 Dec): direct database access paths Main's C/K/D tests do not cover.
# LOCAL ONLY:  PSQL="sudo -u postgres psql" bash supabase/tests/chat101/aux_review.sh   (template SRC=club090 at 0153)
#   R1 anonymous (database API without sign-in): no rows from the table, no execute on either read
#   R2 a signed-in outsider (not in the game): no rows from the table or from match_messages_list
#   R3 the c6.1 app's own send (insert WITHOUT returning) and delete (delete_match_message) still work under both drafts,
#      and the result is anonymous to other members
#   R4 the inbox (my_conversations) and the unread count are unchanged by the drafts for a member
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=chat101r; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)'; }
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/101-chat/0171_chat_deleted_author.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/chat101r.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/chat101r.err; exit 2; }
done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
mk() { local u; u=$(db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@example.test') returning id"); db "update profiles set name = '$2' where id = '$u'" >/dev/null
  as "$u" "select confirm_age(true, 'web'); select accept_community_rules(); select set_player_level('padel', 4);" >/dev/null; echo "$u"; }
CLUB=$(db "select id from clubs where active and fixture_retired_at is null order by is_demo, name limit 1")
O=$(mk org Organiser); A=$(mk alice Alice); N=$(mk newbie Newbie); K=$(mk blocked Blocked)
as "$O" "select post_match('$CLUB', 'padel', (current_date + 5) + time '18:00', (current_date + 5) + time '19:30', null, null, 3, null, null, 'open', gen_random_uuid())" >/dev/null
G=$(db "select id from matches where organizer_id = '$O' order by created_at desc limit 1")
for p in "$A" "$K"; do as "$p" "select join_match('$G')" >/dev/null; done
db "update match_players set status = 'accepted' where match_id = '$G'" >/dev/null
MA=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$A', 'alice live') returning id")
MD=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$A', 'alice taken back') returning id")
MK=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$K', 'from someone blocked') returning id")
as "$A" "select delete_match_message('$MD')" >/dev/null
as "$N" "select join_match('$G')" >/dev/null; db "update match_players set status = 'accepted' where match_id = '$G' and profile_id = '$N'" >/dev/null
as "$N" "select block_player('$K')" >/dev/null 2>&1 || db "insert into player_blocks (blocker_id, blocked_id) values ('$N', '$K')" >/dev/null
X=$(mk outsider Outsider)
INBOX="select string_agg(id::text || ':' || unread::text, ',' order by id) from my_conversations(30, null, null)"
UNREAD="select unread_conversation_count()"
I0=$(as "$N" "$INBOX" | tail -1); U0=$(as "$N" "$UNREAD" | tail -1)
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/101-chat/0174_chat_deleted_direct_reads.sql >/dev/null 2>/tmp/chat101r.err || { echo "0174 did not apply"; grep -m3 ERROR /tmp/chat101r.err; exit 2; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | sed 's/^ERROR: *//' | head -1; }
R1a=$(anon "select count(*) from match_messages where match_id = '$G'")
R1b=$(anon "select count(*) from conversation_messages('$G', null, null, 50)")
R1c=$(anon "select count(*) from match_messages_list('$G', null)")
ok "R1 anonymous: no rows, no execute" \
  "$( { [ "$R1a" = 0 ] || echo "$R1a" | grep -q 'permission denied'; } && echo "$R1b" | grep -q 'permission denied' && echo "$R1c" | grep -q 'permission denied' && echo yes)" "$R1a / $R1b / $R1c"
R2a=$(as "$X" "select count(*) from match_messages where match_id = '$G'" | tail -1)
R2b=$(as "$X" "select count(*) from match_messages_list('$G', null)" | tail -1)
ok "R2 signed-in outsider: no rows from the table or the old read" "$( [ "$R2a" = 0 ] && [ "$R2b" = 0 ] && echo yes)" "$R2a / $R2b"
NEW=$(db "select gen_random_uuid()")
R3a=$(as "$A" "insert into match_messages (id, match_id, profile_id, body) values ('$NEW', '$G', '$A', 'sent like c6.1')" | tail -1)
R3b=$(as "$A" "select delete_match_message('$NEW')" | tail -1)
R3c=$(as "$N" "select coalesce(profile_id::text, '∅') || '|' || coalesce(name, '∅') || '|' || deleted::text from conversation_messages('$G', null, null, 50) where id = '$NEW'" | tail -1)
R3d=$(as "$A" "select coalesce(profile_id::text, '∅') || '|' || deleted::text from conversation_messages('$G', null, null, 50) where id = '$NEW'" | tail -1)
ok "R3 c6.1's send (no returning) and delete still work; anonymous to others, the author keeps theirs" \
  "$( ! echo "$R3a$R3b" | grep -qi 'error\|denied\|violat' && [ "$R3c" = "∅|∅|true" ] && [ "$R3d" = "$A|true" ] && echo yes)" "$R3a / $R3b / $R3c / $R3d"
I1=$(as "$N" "$INBOX" | tail -1); U1=$(as "$N" "$UNREAD" | tail -1)
ok "R4 inbox and unread count unchanged by the drafts" "$( [ -n "$I0" ] && [ "$I0" = "$I1" ] && [ "$U0" = "$U1" ] && echo yes)" "$I0 / $I1 · $U0 / $U1"
echo "chat deleted: Aux review of 0171 + 0174 (drafts): $pass passed, $fail failed"
[ $fail = 0 ]
