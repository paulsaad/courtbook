#!/usr/bin/env bash
# Game chat access after REMOVAL and after BLOCKING, tested separately and together, through the same routes the app and
# the website use: the match_messages_list function, the match_messages table (PostgREST/realtime read it under RLS),
# inserts into it, and notifications. On a scratch copy of the local test database (run.sh builds it). LOCAL ONLY / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat_access/removed_blocked.sh
# Product rules tested (no migration; #185, #186 review):
#   - a game's chat is for its organiser and its ACCEPTED players, decided by the server on every read and write;
#   - remove_player ends that at once; an old notice about the game gives nothing back;
#   - blocking hides the blocked player's text from the blocker only, and changes no game membership;
#   - unblocking shows the text again, but only to someone who is still in the game;
#   - deleted or blocked text is not available through any other route a player can call.
# CONTROL=member       is_match_member also counts removed (declined) players: R2/R3 must fail.
# CONTROL=blockpolicy  the table's read policy forgets blocks: B3 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_chataccess
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
case "${CONTROL:-}" in
  "") ;;
  member) $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "create or replace function is_match_member(p_match uuid) returns boolean language sql stable security definer set search_path = public as \$\$
            select exists (select 1 from matches m where m.id = p_match and m.organizer_id = auth.uid())
                or exists (select 1 from match_players mp where mp.match_id = p_match and mp.profile_id = auth.uid()) \$\$;" >/dev/null || exit 2
          echo "CONTROL: is_match_member counts removed players" ;;
  blockpolicy) $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "alter policy \"match_messages: members read\" on match_messages using (is_match_member(match_id));" >/dev/null || exit 2
          echo "CONTROL: the table's read policy forgets blocks" ;;
  *) echo "unknown CONTROL=$CONTROL"; exit 2 ;;
esac
status=0
q() { printf '%s\n' "\\set VERBOSITY terse" "begin;" "$1" "commit;" | $PSQL -d $DB -X -q -At -v ON_ERROR_STOP=0 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -v '^$'; }
check() { if echo "$2" | tr "\n" " " | sed "s/ $//" | grep -Eq "$3"; then echo "ok   $1"; else echo "FAIL $1"; echo "     got: $(echo "$2" | tr '\n' ' ')"; status=1; fi; }
as() { echo "set local role authenticated; set local request.jwt.claim.sub = '$1'; set local request.jwt.claims = '{\"sub\":\"$1\",\"role\":\"authenticated\"}';"; }
U() { printf '7c000000-0000-4000-8000-%012d' "$1"; }
O=$(U 1); A=$(U 2); B=$(U 3); C=$(U 4); D=$(U 5); S=$(U 6); G1=7c000000-0000-4000-8000-0000000000a1; G2=7c000000-0000-4000-8000-0000000000a2
$PSQL -q -d $DB -v ON_ERROR_STOP=1 >/dev/null <<SQL || exit 2
insert into auth.users (id, phone) values ('$O','+96170990001'), ('$A','+96170990002'), ('$B','+96170990003'), ('$C','+96170990004'), ('$D','+96170990005'), ('$S','+96170990006');
update profiles set name = 'zz chat ' || right(id::text, 1), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app'
 where id in ('$O','$A','$B','$C','$D','$S');
insert into matches (id, club_id, sport, organizer_id, start_at, players_needed, status, join_mode)
  select g, id, 'padel', '$O', now() + interval '3 day', 5, 'open', 'open' from clubs, unnest(array['$G1','$G2']::uuid[]) g where slug = 'batroun';
insert into match_players (match_id, profile_id, status) values ('$G1','$A','accepted'), ('$G1','$B','accepted'), ('$G2','$C','accepted'), ('$G2','$D','accepted');
SQL
say() { q "$(as $1) insert into match_messages (match_id, profile_id, body) values ('$2', '$1', '$3') returning 'sent';"; }
listn() { q "$(as $1) select count(*) || ' list' from match_messages_list('$2', null);"; }
tablen() { q "$(as $1) select count(*) || ' table' from match_messages where match_id = '$2';"; }
say $O $G1 "o-first-zq" >/dev/null; say $A $G1 "a-secret-zq" >/dev/null; say $B $G1 "b-hello-zq" >/dev/null

echo "--- removal (game 1: organiser O, accepted A and B)"
check "R1 an accepted player reads the chat: function and table (positive control)" "$(listn $A $G1) $(tablen $A $G1)" "^3 list 3 table$"
check "R1b … and can write" "$(say $A $G1 "a-second-zq")" "^sent$"
check "R1c the organiser removes A" "$(q "$(as $O) select 'removed' from (select remove_player('$G1', '$A')) x;")" "^removed$"
check "R2 removed: A reads 0 through the function and 0 rows from the table, at once" "$(listn $A $G1) $(tablen $A $G1)" "^0 list 0 table$"
check "R3 removed: A cannot write (refused by the table's policy)" "$(say $A $G1 "a-after-zq")" "ERR .*(row-level security|policy)"
check "R3b … and nothing was stored" "$(q "select count(*) from match_messages where body = 'a-after-zq';")" "^0$"
check "R4 A still holds old notices about this game, and they give nothing back" \
  "$(q "$(as $A) select count(*) > 0 from notifications where match_id = '$G1';") $(listn $A $G1) $(tablen $A $G1)" "^t 0 list 0 table$"
check "R4b no notice anyone can read carries chat text" "$(q "select count(*) from notifications where body ~ '(o-first|a-secret|b-hello|a-second)-zq';")" "^0$"
check "R5 A cannot come back by joining again (join_declined), so still reads 0" "$(q "$(as $A) select join_match('$G1');") $(listn $A $G1)" "ERR join_declined 0 list"
check "R6 the players still in the game keep reading, A's earlier messages included" "$(listn $B $G1) $(tablen $O $G1)" "^4 list 4 table$"
check "R7 an outsider reads 0 either way (negative control)" "$(listn $S $G1) $(tablen $S $G1)" "^0 list 0 table$"

echo "--- blocking (game 2: organiser O, accepted C and D)"
say $C $G2 "c-hi-zq" >/dev/null; say $D $G2 "d-text-zq" >/dev/null
check "B0 before: C reads D's text (positive control)" "$(q "$(as $C) select string_agg(body, ',' order by body) from match_messages_list('$G2', null);")" "c-hi-zq,d-text-zq"
q "$(as $C) select block_player('$D') is null;" >/dev/null
check "B1 blocking changes no membership: C and D are both still accepted" \
  "$(q "select string_agg(status, ',' order by profile_id) from match_players where match_id = '$G2';")" "^accepted,accepted$"
check "B2 the blocker's chat: D's message is there, empty and marked blocked" \
  "$(q "$(as $C) select body || '|' || blocked from match_messages_list('$G2', null) where profile_id = '$D';")" "^\|true$"
check "B3 the table gives the blocker none of D's rows (no route round the function)" "$(q "$(as $C) select count(*) from match_messages where match_id = '$G2' and profile_id = '$D';")" "^0$"
check "B4 the blocked player is not cut off: D still reads and writes the chat" "$(listn $D $G2) $(say $D $G2 "d-more-zq")" "^2 list sent$"
check "B5 the blocked player's new text is hidden from the blocker too" "$(q "$(as $C) select count(*) from match_messages_list('$G2', null) where body like 'd-%';")" "^0$"
check "B6 the other members see everything (blocking is the blocker's view only)" "$(q "$(as $O) select count(*) from match_messages_list('$G2', null) where body like 'd-%';")" "^2$"
q "$(as $C) select unblock_player('$D') is null;" >/dev/null
check "B7 unblocked: C reads D's text again, function and table" \
  "$(q "$(as $C) select count(*) from match_messages_list('$G2', null) where body like 'd-%';") $(q "$(as $C) select count(*) from match_messages where match_id = '$G2' and profile_id = '$D';")" "^2 2$"

echo "--- removal and blocking together (independent)"
q "$(as $C) select block_player('$D') is null;" >/dev/null
check "X1 O removes D while C has D blocked" "$(q "$(as $O) select 'removed' from (select remove_player('$G2', '$D')) x;")" "^removed$"
q "$(as $C) select unblock_player('$D') is null;" >/dev/null
check "X2 unblocking gives D nothing back: D is out of the game, so reads 0" "$(listn $D $G2) $(tablen $D $G2)" "^0 list 0 table$"
check "X3 … while C, still in the game, sees D's earlier text again" "$(q "$(as $C) select count(*) from match_messages_list('$G2', null) where body like 'd-%';")" "^2$"

echo "--- deleted text"
DM=$(q "select id from match_messages where body = 'b-hello-zq';")
q "$(as $B) select delete_match_message('$DM') is null;" >/dev/null
# by the message's id: from stage s15 (0167) a deleted message carries no author for others, so it can't be found by author
D1WANT="^\|true\|$B$"; [ -e supabase/migrations/0167_chat_deleted_direct_reads.sql ] && D1WANT="^\|true\|-$"
check "D1 a deleted message is empty for everyone through the function (from s15 also without its author)" "$(q "$(as $O) select body || '|' || deleted || '|' || coalesce(profile_id::text, '-') from match_messages_list('$G1', null) where id = '$DM';")" "$D1WANT"
check "D2 … and the text is gone from the table itself (not merely hidden)" "$(q "select count(*) from match_messages where body = 'b-hello-zq';")" "^0$"
check "D3 players cannot read reports or their copies of reported text (admin only)" \
  "$(q "$(as $O) select count(*) from reports;") $(q "$(as $O) select admin_report_messages(gen_random_uuid());")" "^ERR permission denied for table reports ERR forbidden$"
exit $status
