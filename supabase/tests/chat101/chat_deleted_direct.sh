#!/usr/bin/env bash
# Draft 0174 (with 0171): a deleted game-chat message names its author to nobody but the author, by ANY client path:
# conversation_messages (0171), match_messages_list, and a direct table read through the database API (RLS).
#   D0 CONTROL (0171 only): the old read and the table still name the author of another person's deleted message
#   D1 match_messages_list: no id, no name for others' deleted messages; the author keeps theirs; live ones unchanged
#   D2 direct table read: a member no longer sees others' deleted rows; still sees live rows and their own deleted row
#   D3 the website's send (insert ... returning) still returns the sender's own row; blocked authors stay hidden
#   D4 conversation_messages answers exactly as with 0171 alone (same rows, same columns)
# LOCAL ONLY:  PSQL="sudo -u postgres psql" bash supabase/tests/chat101/chat_deleted_direct.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=chat101d; SRC=${SRC:-club090}
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
as() { $PSQL -X -At -q -d $T -c "set role authenticated" -c "select set_config('request.jwt.claim.sub', '$1', false)" -c "$2" 2>&1 | sed -n '2,$p' | sed 's/^ERROR: *//' | grep -vE '^(CONTEXT|PL/pgSQL)'; }
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/101-chat/0171_chat_deleted_author.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/chat101d.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/chat101d.err; exit 2; }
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
old() { as "$1" "select coalesce(profile_id::text, '∅') || '|' || coalesce(name, '∅') from match_messages_list('$G', null) where id = '$2'" | tail -1; }
tbl() { as "$1" "select count(*) || '|' || coalesce(max(profile_id::text), '∅') from match_messages where id = '$2'" | tail -1; }
CM="select md5(string_agg(id::text || coalesce(profile_id::text,'-') || coalesce(name,'-') || body || deleted::text, ',' order by seq)) from conversation_messages('$G', null, null, 50)"
D0a=$(old "$N" "$MD"); D0b=$(tbl "$N" "$MD"); CM0=$(as "$N" "$CM" | tail -1)
ok "D0 CONTROL (0171 alone): the old read and the table still name the author of a deleted message" \
  "$( [ "$D0a" = "$A|Alice" ] && [ "$D0b" = "1|$A" ] && echo yes)" "$D0a / $D0b"
$PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f supabase/drafts/101-chat/0174_chat_deleted_direct_reads.sql >/dev/null 2>/tmp/chat101d.err || { echo "0174 did not apply"; grep -m3 ERROR /tmp/chat101d.err; exit 2; }
D1a=$(old "$N" "$MD"); D1b=$(old "$O" "$MD"); D1c=$(old "$A" "$MD"); D1d=$(old "$N" "$MA")
ok "D1 match_messages_list: deleted is anonymous to a later member and the organiser; the author keeps theirs; live unchanged" \
  "$( [ "$D1a" = "∅|∅" ] && [ "$D1b" = "∅|∅" ] && [ "$D1c" = "$A|Alice" ] && [ "$D1d" = "$A|Alice" ] && echo yes)" "$D1a / $D1b / $D1c / $D1d"
D2a=$(tbl "$N" "$MD"); D2b=$(tbl "$N" "$MA"); D2c=$(tbl "$A" "$MD")
ok "D2 direct table read: others' deleted row gone; live row visible; the author still reads their own deleted row" \
  "$( [ "$D2a" = "0|∅" ] && [ "$D2b" = "1|$A" ] && [ "$D2c" = "1|$A" ] && echo yes)" "$D2a / $D2b / $D2c"
D3a=$(as "$N" "insert into match_messages (match_id, profile_id, body) values ('$G', '$N', 'newbie says hi') returning profile_id" | tail -1)
D3b=$(tbl "$N" "$MK")
ok "D3 the sender's insert ... returning still works; a blocked author's row stays hidden" "$( [ "$D3a" = "$N" ] && [ "$D3b" = "0|∅" ] && echo yes)" "$D3a / $D3b"
CM1=$(as "$N" "$(echo "$CM" | sed "s/50)/50) where body <> 'newbie says hi'/")" | tail -1)
ok "D4 conversation_messages answers exactly as with 0171 alone" "$( [ -n "$CM0" ] && [ "$CM0" = "$CM1" ] && echo yes)" "$CM0 / $CM1"
echo "chat deleted direct reads 0174 (draft): $pass passed, $fail failed"
[ $fail = 0 ]
