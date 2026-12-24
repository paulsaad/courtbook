#!/usr/bin/env bash
# Draft 0171 (23 Dec) on a copy of club090 (s9) with s10-s14 (0154-0165) and the draft applied. Local only.
#   C1 a live message: every member reads the author's name (unchanged)
#   C2 a deleted message: a member who joins later reads NO name and no text; the author still reads their own name
#   C3 a player who left the game: their deleted message carries no name for the members; their live message keeps it
#      (the documented product decision)
#   C4 same result shape, grants and access rule as 0121: a non-member is refused (no_access); anonymous refused
#   C5 nothing else changed: mark_conversation_read and conversation_access are byte for byte as before
#   C6 (24 Dec, Aux's review) a deleted message carries no author id for others either (so no photo or grouping can
#      name the author); the author still gets their own id
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat101/chat_deleted_author.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=chat101; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)'; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/chat101.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/chat101.err; exit 2; }
done
FN="select md5(string_agg(pg_get_functiondef(oid)::text, '' order by proname)) from pg_proc where proname in ('mark_conversation_read', 'conversation_access')"
BEFORE=$(db "$FN"); SIG0=$(db "select pg_get_function_result('conversation_messages(uuid,bigint,bigint,int)'::regprocedure)")
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/101-chat/0171_chat_deleted_author.sql >/dev/null 2>/tmp/chat101.err || { echo "0171 did not apply"; grep -m3 ERROR /tmp/chat101.err; exit 2; }
AFTER=$(db "$FN"); SIG1=$(db "select pg_get_function_result('conversation_messages(uuid,bigint,bigint,int)'::regprocedure)")
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
mk() { local u; u=$(db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@example.test') returning id"); db "update profiles set name = '$2' where id = '$u'" >/dev/null
  as "$u" "select confirm_age(true, 'web'); select accept_community_rules(); select set_player_level('padel', 4);" >/dev/null; echo "$u"; }
CLUB=$(db "select id from clubs where active and fixture_retired_at is null order by is_demo, name limit 1")
O=$(mk org Organiser); A=$(mk alice Alice); B=$(mk bob Bob); N=$(mk newbie Newbie); X=$(mk outsider Outsider)
as "$O" "select post_match('$CLUB', 'padel', now() + interval '2 days', now() + interval '2 days 90 minutes', 2, 6, 3, 'g', null, 'open')" >/dev/null
G=$(db "select id from matches where organizer_id = '$O' order by created_at desc limit 1")
as "$A" "select join_match('$G')" >/dev/null; as "$B" "select join_match('$G')" >/dev/null
db "update match_players set status = 'accepted' where match_id = '$G'" >/dev/null
MA=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$A', 'from alice, kept') returning id")
MA2=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$A', 'from alice, taken back') returning id")
MB=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$B', 'from bob, kept') returning id")
MB2=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$B', 'from bob, taken back') returning id")
as "$A" "select delete_match_message('$MA2')" >/dev/null; as "$B" "select delete_match_message('$MB2')" >/dev/null
as "$B" "select leave_match('$G')" >/dev/null
as "$N" "select join_match('$G')" >/dev/null; db "update match_players set status = 'accepted' where match_id = '$G' and profile_id = '$N'" >/dev/null
view() { as "$1" "select coalesce(name, '∅') || '|' || deleted || '|' || body from conversation_messages('$G', null, null, 50) where id = '$2'" | tail -1; }
C1=$(view "$N" "$MA")
ok "C1 a live message keeps its author's name for a later member" "$( [ "$C1" = "Alice|false|from alice, kept" ] && echo yes)" "$C1"
C2a=$(view "$N" "$MA2"); C2b=$(view "$A" "$MA2"); C2c=$(view "$O" "$MA2")
ok "C2 deleted: no name, no text for a later member and the organiser; the author still sees their own name" \
  "$( [ "$C2a" = "∅|true|" ] && [ "$C2c" = "∅|true|" ] && [ "$C2b" = "Alice|true|" ] && echo yes)" "$C2a / $C2c / $C2b"
C3a=$(view "$N" "$MB2"); C3b=$(view "$N" "$MB")
ok "C3 a player who left: deleted message nameless; live message keeps the name (product decision, documented)" \
  "$( [ "$C3a" = "∅|true|" ] && [ "$C3b" = "Bob|false|from bob, kept" ] && echo yes)" "$C3a / $C3b"
pid() { as "$1" "select coalesce(profile_id::text, '∅') from conversation_messages('$G', null, null, 50) where id = '$2'" | tail -1; }
C6a=$(pid "$N" "$MA2"); C6b=$(pid "$O" "$MA2"); C6c=$(pid "$A" "$MA2"); C6d=$(pid "$N" "$MA")
ok "C6 deleted: no author id for a later member or the organiser; the author keeps theirs; live messages unchanged" \
  "$( [ "$C6a" = "∅" ] && [ "$C6b" = "∅" ] && [ "$C6c" = "$A" ] && [ "$C6d" = "$A" ] && echo yes)" "$C6a / $C6b / $C6c / $C6d"
C4a=$(as "$X" "select count(*) from conversation_messages('$G', null, null, 50)" | tail -1)
C4b=$($PSQL -X -At -q -d $T -c "set role anon" -c "select count(*) from conversation_messages('$G', null, null, 50)" 2>&1 | tail -1)
ok "C4 same shape; outsider no_access; anonymous refused" "$( [ "$SIG0" = "$SIG1" ] && echo "$C4a" | grep -q no_access && echo "$C4b" | grep -q 'permission denied' && echo yes)" "$SIG0 | $C4a | $C4b"
ok "C5 mark_conversation_read and conversation_access unchanged" "$( [ -n "$BEFORE" ] && [ "$BEFORE" = "$AFTER" ] && echo yes)" "$BEFORE $AFTER"
# K (24 Dec, the Koura message): what happens when the author leaves the game BEFORE deleting. Read only on staging
# was impossible; reproduced here. K1: after leaving, the author can no longer open the game's chat (so the app shows no
# message to long-press); K2: the message stays live for the members and for anyone who joins later; K3: the server
# itself would still delete it if asked by its author (delete_match_message checks authorship only, 0042).
MK=$(db "insert into match_messages (match_id, profile_id, body) values ('$G', '$A', 'from alice, before leaving') returning id")
as "$A" "select leave_match('$G')" >/dev/null
K1=$(as "$A" "select count(*) from conversation_messages('$G', null, null, 50)" | tail -1)
K2=$(as "$N" "select count(*) from conversation_messages('$G', null, null, 50) where id = '$MK' and body <> ''" | tail -1)
K3=$(as "$A" "select delete_match_message('$MK')" ; db "select (deleted_at is not null)::text from match_messages where id = '$MK'")
ok "K the author left first: chat closed to them (K1), message still live for members (K2), the server still deletes on the author's own call (K3)" \
  "$(echo "$K1" | grep -qiE 'no_access|not_member|not_found|forbidden|denied|^0$' && [ "$K2" = 1 ] && echo "$K3" | grep -q true && echo yes)" "K1=$K1 | K2=$K2 | K3=$K3"
echo "chat deleted author 0171 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
