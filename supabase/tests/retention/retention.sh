#!/usr/bin/env bash
# Draft 0163 retention (19 Dec, D5) on a copy of club090 (s9) with s10–s12 (0154–0161) and the draft applied. Data from
# the demo-093 fixture (local mode), then aged by 400 days, then the fixture's refresh adds fresh items next to it.
#   T1 every rule ships with days NULL: the purge changes nothing
#   T2 days = 365 everywhere: old lesson chat, game chat, read notices and lessons go; fresh ones stay; unread notices stay;
#      a game message under an open report stays; decided coach applications lose data and reason (row kept);
#      photo decisions are untouched (append-only, out of scope)
#   T3 a second run changes nothing (idempotent); club_retention_maintenance runs it and records the counts
#   T4 a rule set back to NULL stops; days outside 30..3650 are refused; an unknown item is refused
#   T5 a signed-in client can call neither set_retention_days nor retention_purge, and cannot read retention_rules
#   PSQL="sudo -u postgres psql" bash supabase/tests/retention/retention.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=demo093_ret; SRC=${SRC:-club090}; F=supabase/fixtures/demo-093
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-2]_*.sql supabase/drafts/093-retention/0163_retention_rules.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ret.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ret.err; exit 2; }
done
pass=0; fail=0; ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
declare -A ID; for k in reviewer manager reception maya karim; do ID[$k]=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'ret-$k@example.test', now()) returning id"); done
V="-v reviewer=${ID[reviewer]} -v manager=${ID[manager]} -v reception=${ID[reception]} -v maya=${ID[maya]} -v karim=${ID[karim]}"
run() { $PSQL -X -q -d $T $V -c "set courtbook.fixture_target = 'local-disposable'" -f $F/$1 2>&1; }
run setup.sql | grep -q "set up" && run refresh.sql | grep -q "refreshed" || { echo "fixture failed"; exit 2; }
# age everything by 400 days (as time passing would), then add fresh items next to it
db "alter table lessons disable trigger user; alter table matches disable trigger user; alter table match_messages disable trigger user;
    alter table lesson_messages disable trigger user; alter table notifications disable trigger user; alter table bookings disable trigger user;
    update bookings set start_at = start_at - interval '400 days', end_at = end_at - interval '400 days';
    update lessons set during = tstzrange(lower(during) - interval '400 days', upper(during) - interval '400 days', '[)');
    update matches set start_at = start_at - interval '400 days', end_at = end_at - interval '400 days';
    update match_messages set created_at = created_at - interval '400 days';
    update lesson_messages set created_at = created_at - interval '400 days';
    update notifications set created_at = created_at - interval '400 days', read_at = now() - interval '399 days'
     where id in (select id from notifications order by id limit (select count(*) / 2 from notifications));
    update notifications set created_at = created_at - interval '400 days' where read_at is null;
    alter table lessons enable trigger user; alter table matches enable trigger user; alter table match_messages enable trigger user;
    alter table lesson_messages enable trigger user; alter table notifications enable trigger user; alter table bookings enable trigger user;
    update coach_applications set decided_at = now() - interval '400 days';
    insert into photo_decisions (profile_id, version, decision, reason_code, moderator_id, decided_at)
    values ('${ID[maya]}', 1, 'approved', null, '${ID[manager]}', now() - interval '400 days'), ('${ID[karim]}', 1, 'approved', null, '${ID[manager]}', now() - interval '10 days')" >/dev/null || { echo "ageing failed"; exit 2; }
OLDMSG=$(db "select id from match_messages order by created_at limit 1")
db "insert into reports (reporter_id, target_kind, message_id, target_key, reason) values ('${ID[reviewer]}', 'message', '$OLDMSG', '$OLDMSG', 'spam')" >/dev/null \
  || { echo "report insert failed: $(db "insert into reports (reporter_id, target_kind, message_id, target_key, reason) values ('${ID[reviewer]}', 'message', '$OLDMSG', '$OLDMSG', 'spam')")"; exit 2; }
run refresh.sql >/dev/null
snap() { db "select (select count(*) from lesson_messages) || '/' || (select count(*) from match_messages) || '/' || (select count(*) from notifications where read_at is not null)
  || '/' || (select count(*) from notifications where read_at is null) || '/' || (select count(*) from lessons) || '/' || (select count(*) from coach_applications where data <> '{}')
  || '/' || (select count(*) from photo_decisions where moderator_id <> '00000000-0000-0000-0000-000000000000')"; }
S0=$(snap)
r=$(db "select retention_purge()"); [ "$r" = "{}" ] && [ "$(snap)" = "$S0" ] && ok "T1 all rules NULL: nothing changes ($S0)" || no "T1 $r $(snap)"
for i in lesson_chat game_chat read_notices coach_applications lessons; do db "select set_retention_days('$i', 365, 'test')" >/dev/null; done
r=$(db "select retention_purge()")
c=$(db "select (select count(*) from lesson_messages m join lessons l on l.id = m.lesson_id where upper(l.during) < now() - interval '365 days')
  || '/' || (select count(*) from match_messages x join matches m on m.id = x.match_id where coalesce(m.end_at, m.start_at) < now() - interval '365 days')
  || '/' || (select count(*) from notifications where read_at is not null and created_at < now() - interval '365 days')
  || '/' || (select count(*) from lessons where upper(during) < now() - interval '365 days')
  || '/' || (select count(*) from coach_applications where data <> '{}')
  || '/' || (select count(*) from photo_decisions where moderator_id <> '00000000-0000-0000-0000-000000000000')
  || '/' || (select count(*) from match_messages where id = '$OLDMSG')
  || '/' || (select count(*) from notifications where read_at is null and created_at < now() - interval '365 days')
  || '/' || (select count(*) from lessons where upper(during) > now() - interval '30 days')
  || '/' || (select count(*) from match_messages x join matches m on m.id = x.match_id where m.start_at > now() - interval '30 days')
  || '/' || (select count(*) from coach_applications)")
# expected: no old lesson chat (0), only the reported message among old game chat (1), no old read notices (0), no old
# lessons (0), no coach application with data (0), one photo decision with a moderator (the recent one: 1), the reported
# message kept (1), unread old notices kept (>0), fresh lessons kept (>0), fresh game chat kept (>0), the application row kept (1)
IFS=/ read -r a b cc d e f g h i j k <<< "$c"
[ "$a$b$cc$d$e$f$g" = "0100021" ] && [ "$h" -gt 0 ] && [ "$i" -gt 0 ] && [ "$j" -gt 0 ] && [ "$k" = 1 ] \
  && ok "T2 365 days: old items purged, fresh, unread and reported kept, decision rows kept ($r)" || no "T2 $c | $r"
r2=$(db "select club_retention_maintenance()"); h=$(db "select last_counts->'retention' from club_retention_runs")
echo "$r2" | grep -q '"retention": {' && [ "$h" = '{"lessons": 0, "game_chat": 0, "lesson_chat": 0, "read_notices": 0, "coach_applications": 0}' ] \
  && ok "T3 second run (through the worker's function) changes nothing and is recorded" || no "T3 $r2 | $h"
db "select set_retention_days('lessons', null, 'test')" >/dev/null
db "alter table lessons disable trigger user; update lessons set during = tstzrange(lower(during) - interval '800 days', upper(during) - interval '800 days', '[)'); alter table lessons enable trigger user" >/dev/null
before=$(db "select count(*) from lessons"); db "select retention_purge()" >/dev/null; after=$(db "select count(*) from lessons")
e1=$(db "select set_retention_days('lessons', 10, 'test')"); e2=$(db "select set_retention_days('nothing', 365, 'test')")
[ "$before" = "$after" ] && echo "$e1" | grep -q retention_rules_days_check && echo "$e2" | grep -q unknown_item \
  && ok "T4 NULL stops a rule ($before lessons kept); 10 days and an unknown item refused" || no "T4 $before/$after | $e1 | $e2"
as() { db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '${ID[reviewer]}', true); $1; commit" 2>&1; }
x1=$(as "select set_retention_days('lessons', 365, 'me')"); x2=$(as "select retention_purge()"); x3=$(as "select count(*) from retention_rules")
echo "$x1$x2$x3" | grep -c "permission denied" | grep -q 3 && ok "T5 a signed-in client: no set, no purge, no read" || no "T5 $x1 | $x2 | $x3"
echo "retention: $pass passed, $fail failed"; [ $fail = 0 ]
