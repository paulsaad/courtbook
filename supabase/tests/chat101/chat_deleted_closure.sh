#!/usr/bin/env bash
# M6 (26 Dec): closing the deleted-message privacy work (drafts 0171 + 0174 applied). The paths not covered by
# chat_deleted_author.sh (C1–C6, K) and chat_deleted_direct.sh (D0–D4):
#   E0 CONTROL: a member does read the live message through every path below (so a 0 elsewhere is a refusal, not a
#      broken query)
#   E1 no sign-in (anon): the table, conversation_messages and match_messages_list give nothing
#   E2 a signed-in stranger (not in the game): nothing by any path, deleted or live
#   E3 a player who has LEFT the game: nothing by the table or the old list
#   E4 unread: a deleted message no longer counts: read the live one and the game is read (Messages count, the
#      conversation's unread flag, the push count), though the deleted one is newer
#   E5 inbox: my_conversations' last activity skips the deleted message, and the inbox returns no author or text
#   E6 the stored row: text emptied on delete, so not even the author's own row keeps the words
#   E7 (draft 0176) the recipient's chat notice and a notice e-mail not yet sent no longer name the deleted message's
#      author (direct read of notifications; claim_notifications_to_email); CONTROL=no0176 shows they did
#   E9 (0168's one-time update, CONTROL=no0176 only) the message was deleted BEFORE 0168: applying 0168 then
#      anonymises the notice already written (and leaves another author's notice alone)
#   E10 (same run) nothing else changes: chat messages, every other notice, and the targeted notices' read state,
#      revision and e-mail state are byte-identical before and after
#   E8 moderation intact: the row keeps its author for server-side processes; a member can still report the deleted
#      message and the report records the author for admins (snapshot empty: the text was erased at deletion)
# LOCAL ONLY:  PSQL="sudo -u postgres psql" bash supabase/tests/chat101/chat_deleted_closure.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=chat101e; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL|LINE|HINT|DETAIL|\s*\^)'; }
anon() { $PSQL -X -At -q -d $T -c "set role anon" -c "$1" 2>&1 | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL|LINE|HINT|DETAIL|\s*\^)'; }
D176=supabase/migrations/0168_chat_deleted_notices.sql; [ "${CONTROL:-}" = no0168 ] && CONTROL=no0176; [ "${CONTROL:-}" = no0176 ] && D176=""
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/migrations/0166_chat_deleted_author.sql supabase/migrations/0167_chat_deleted_direct_reads.sql $D176; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/chat101e.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/chat101e.err; exit 2; }
done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "PASS $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
mk() { local u; u=$(db "insert into auth.users (id, email) values (gen_random_uuid(), '$1@example.test') returning id"); db "update profiles set name = '$2' where id = '$u'" >/dev/null
  as "$u" "select confirm_age(true, 'web'); select accept_community_rules(); select set_player_level('padel', 4);" >/dev/null; echo "$u"; }
CLUB=$(db "select id from clubs where active and fixture_retired_at is null order by is_demo, name limit 1")
O=$(mk org Organiser); A=$(mk alice Alice); N=$(mk nadim Nadim); L=$(mk leaver Leaver); S=$(mk stranger Stranger)
as "$O" "select post_match('$CLUB', 'padel', (current_date + 5) + time '18:00', (current_date + 5) + time '19:30', null, null, 3, null, null, 'open', gen_random_uuid())" >/dev/null
G=$(db "select id from matches where organizer_id = '$O' order by created_at desc limit 1")
for p in "$A" "$N" "$L"; do as "$p" "select join_match('$G')" >/dev/null; done
db "update match_players set status = 'accepted', decided_at = now() - interval '1 hour' where match_id = '$G'" >/dev/null
# Alice writes one live message and one she takes back (N has read nothing of the game's chat yet)
MA=$(db "insert into match_messages (match_id, profile_id, body, created_at) values ('$G', '$A', 'alice live', now() - interval '2 minutes') returning id")
MD=$(db "insert into match_messages (match_id, profile_id, body, created_at) values ('$G', '$A', 'alice taken back', now() - interval '1 minute') returning id")
LIVE_AT=$(db "select created_at from match_messages where id = '$MA'")
as "$L" "select leave_match('$G')" >/dev/null

tbl() { as "$1" "select count(*) from match_messages where id = '$2'" | tail -1; }
cm() { as "$1" "select count(*) from conversation_messages('$G', null, null, 50) where id = '$2' and body <> ''" | tail -1; }
old() { as "$1" "select count(*) from match_messages_list('$G', null) where id = '$2' and profile_id is not null" | tail -1; }

E0="$(tbl "$N" "$MA")/$(cm "$N" "$MA")/$(old "$N" "$MA")"
ok "E0 CONTROL: a member reads the live message by the table, conversation_messages and the old list" "$( [ "$E0" = "1/1/1" ] && echo yes)" "$E0"

E1a=$(anon "select count(*) from match_messages where match_id = '$G'" | tail -1)
E1b=$(anon "select count(*) from conversation_messages('$G', null, null, 50)" | tail -1)
E1c=$(anon "select count(*) from match_messages_list('$G', null)" | tail -1)
ok "E1 no sign-in: the table gives nothing; both read functions refuse" \
  "$( { [ "$E1a" = 0 ] || echo "$E1a" | grep -q 'permission denied'; } && echo "$E1b" | grep -q 'permission denied' && echo "$E1c" | grep -q 'permission denied' && echo yes)" "$E1a / $E1b / $E1c"

E2a="$(tbl "$S" "$MA")/$(tbl "$S" "$MD")"
E2b=$(as "$S" "select count(*) from conversation_messages('$G', null, null, 50)" | tail -1)
E2c=$(as "$S" "select count(*) from match_messages_list('$G', null)" | tail -1)
ok "E2 a signed-in stranger: no row by the table; conversation_messages refuses; the old list is empty" \
  "$( [ "$E2a" = "0/0" ] && echo "$E2b" | grep -qE 'no_access|not_member|forbidden' && { [ "$E2c" = 0 ] || echo "$E2c" | grep -qE 'no_access|not_member|forbidden'; } && echo yes)" "$E2a / $E2b / $E2c"

E3="$(tbl "$L" "$MA")/$(tbl "$L" "$MD")/$(as "$L" "select count(*) from match_messages_list('$G', null) where id = '$MD' and profile_id is not null" | tail -1)"
ok "E3 a player who left: neither message by the table; the deleted one never named by the old list" \
  "$( echo "$E3" | grep -qE '^0/0/(0|.*(no_access|not_member|forbidden).*)$' && echo yes)" "$E3"

# E4: before the delete N has two unread; after it, one (the live one); after reading it, none
U0=$(as "$N" "select unread from my_conversations(30) where match_id = '$G'" | tail -1)
P0=$(db "select n from push_chat_unread('$G', '$N')")
as "$A" "select delete_match_message('$MD')" >/dev/null
P1=$(db "select n from push_chat_unread('$G', '$N')")
C1=$(as "$N" "select messages from unread_notice_counts()" | tail -1)
as "$N" "select * from mark_conversation_read('$G', (select seq from match_messages where id = '$MA'))" >/dev/null
U2=$(as "$N" "select unread from my_conversations(30) where match_id = '$G'" | tail -1)
C2=$(as "$N" "select messages from unread_notice_counts()" | tail -1)
P2=$(db "select coalesce(n, 0) from push_chat_unread('$G', '$N')")
ok "E4 unread: the deleted message stops counting (push 2→1); read the live one and the game is not unread (count drops)" \
  "$( [ "$U0" = t ] && [ "$P0" = 2 ] && [ "$P1" = 1 ] && [ "$U2" = f ] && [ "$P2" = 0 ] && [ "$C2" -lt "$C1" ] && echo yes)" "U $U0→$U2, push $P0→$P1→$P2, count $C1→$C2"

E5a=$(as "$N" "select last_message_at = '$LIVE_AT'::timestamptz from my_conversations(30) where match_id = '$G'" | tail -1)
E5b=$(db "select pg_get_function_result('my_conversations(int, timestamptz, uuid)'::regprocedure)")
ok "E5 inbox: last activity is the live message, not the deleted one; the inbox carries no author or text column" \
  "$( [ "$E5a" = t ] && ! echo "$E5b" | grep -qE '(^|[ (,])(body|name|profile_id|author[a-z_]*|last_body|last_name) ' && echo yes)" "$E5a / $E5b"

E6="$(db "select body = '' and deleted_at is not null from match_messages where id = '$MD'")/$(as "$A" "select count(*) from match_messages where id = '$MD' and body <> ''" | tail -1)"
ok "E6 the stored row's text is emptied on delete; the author's own row keeps no words" "$( [ "$E6" = "t/0" ] && echo yes)" "$E6"
db "update profiles set email_notifications = true where id = '$N'" >/dev/null
db "update notifications set emailed_at = now() where emailed_at is null and match_id is distinct from '$G'" >/dev/null   # only this game's notices left to claim
E7a=$(as "$N" "select coalesce(actor_id::text, '-') || '|' || body from notifications where profile_id = '$N' and match_id = '$G' and kind = 'match_message'" | tail -1)
E7b=$(db "select string_agg(body, ' / ') from claim_notifications_to_email(50) where match_id = '$G' and kind = 'match_message'")
if [ "${CONTROL:-}" = no0176 ]; then
  ok "E7 CONTROL no0176: the notice and the pending e-mail still name the author" "$(echo "$E7a $E7b" | grep -q Alice && echo yes)" "$E7a / $E7b"
else
  ok "E7 the recipient's chat notice and a pending notice e-mail no longer name the deleted message's author" \
    "$( [ "$E7a" = "-|New message in your game" ] && ! echo "$E7b" | grep -q Alice && [ -n "$E7b" ] && echo yes)" "$E7a / $E7b"
fi
if [ "${CONTROL:-}" = no0176 ]; then
  # E9: another author's live message to N, so a notice that must stay named exists in the same game
  db "insert into match_messages (match_id, profile_id, body) values ('$G', '$O', 'organiser live')" >/dev/null
  E9o=$(db "select count(*) from notifications where profile_id = '$N' and match_id = '$G' and kind = 'match_message' and actor_id = '$O'")
  # E10 snapshot: every chat message, every notice 0168 must not touch, and the read/rev/e-mail state of those it does
  TGT="n.kind = 'match_message' and n.actor_id is not null and exists (select 1 from match_messages m where m.match_id = n.match_id and m.profile_id = n.actor_id and m.deleted_at is not null)"
  MSGS0=$(db "select md5(coalesce(string_agg(m::text, '|' order by m.id), '')) from match_messages m")
  OTHER0=$(db "select md5(coalesce(string_agg(n::text, '|' order by n.id), '')) from notifications n where not ($TGT)")
  STATE0=$(db "select md5(coalesce(string_agg(n.id || ':' || coalesce(n.read_at::text, '-') || ':' || n.rev || ':' || coalesce(n.emailed_at::text, '-') || ':' || n.text_free, '|' order by n.id), '')) from notifications n where $TGT")
  NT0=$(db "select count(*) from notifications n where $TGT")
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0168_chat_deleted_notices.sql >/dev/null 2>/tmp/chat101e.err || { echo "0168 did not apply"; grep -m3 ERROR /tmp/chat101e.err; exit 2; }
  MSGS1=$(db "select md5(coalesce(string_agg(m::text, '|' order by m.id), '')) from match_messages m")
  OTHER1=$(db "select md5(coalesce(string_agg(n::text, '|' order by n.id), '')) from notifications n where not (n.kind = 'match_message' and n.actor_id is null and n.body = 'New message in your game')")
  OTHER0b=$OTHER0
  E9a=$(as "$N" "select coalesce(actor_id::text, '-') || '|' || body from notifications where profile_id = '$N' and match_id = '$G' and kind = 'match_message' and actor_id is null" | tail -1)
  E9b=$(db "select count(*) from notifications where match_id = '$G' and kind = 'match_message' and actor_id = '$A'")
  E9c=$(db "select count(*) from notifications where profile_id = '$N' and match_id = '$G' and kind = 'match_message' and actor_id = '$O'")
  ok "E9 0168 applied after the deletion: the notice already written stops naming the author; another author's notice keeps its name" \
    "$( [ "$E9a" = "-|New message in your game" ] && [ "$E9b" = 0 ] && [ "$E9c" = "$E9o" ] && [ "$E9o" -ge 1 ] && echo yes)" "$E9a | Alice notices left $E9b | organiser $E9o -> $E9c"
  # E10: the one-time update changes only the author and wording of the targeted notices: no chat message changes, no
  # other notice changes, and the targeted ones keep their read state, revision (no new push alert) and e-mail state
  STATE1=$(db "select md5(coalesce(string_agg(n.id || ':' || coalesce(n.read_at::text, '-') || ':' || n.rev || ':' || coalesce(n.emailed_at::text, '-') || ':' || n.text_free, '|' order by n.id), '')) from notifications n where n.id in (select id from notifications where kind = 'match_message' and actor_id is null and body = 'New message in your game')")
  NT1=$(db "select count(*) from notifications where kind = 'match_message' and actor_id is null and body = 'New message in your game'")
  ok "E10 0168's one-time update: chat messages unchanged, other notices unchanged, targeted notices keep read/rev/e-mail state" \
    "$( [ "$MSGS0" = "$MSGS1" ] && [ "$OTHER0b" = "$OTHER1" ] && [ "$STATE0" = "$STATE1" ] && [ "$NT0" = "$NT1" ] && [ "$NT0" -ge 1 ] && echo yes)" "msgs $MSGS0/$MSGS1 other $OTHER0b/$OTHER1 state $STATE0/$STATE1 n $NT0/$NT1"
fi
E8a=$(db "select profile_id = '$A' and deleted_at is not null from match_messages where id = '$MD'")
E8b=$(as "$N" "select report_content('message', '$MD', 'abuse', null)" | tail -1)
E8c=$(db "select (profile_id = '$A') || '|' || coalesce(snapshot, '') from reports where message_id = '$MD'")
ok "E8 moderation intact: the row keeps its author server-side; a report on the deleted message records the author for admins" \
  "$( [ "$E8a" = t ] && [ "$E8c" = "true|" ] && echo yes)" "$E8a | $E8b | $E8c"
echo "chat deleted closure (0166+0167+0168${CONTROL:+, CONTROL=$CONTROL}): $pass passed, $fail failed"
[ $fail = 0 ]
