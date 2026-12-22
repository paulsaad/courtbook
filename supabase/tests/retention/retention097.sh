#!/usr/bin/env bash
# Draft 0166 retention (22 Dec, DECISIONS-097 R2-R12) on a copy of club090 (s9) with s10-s14 (0154-0165) and the draft
# applied; data from the demo-093 fixture plus one aged example of every other kind, all aged past 400 days, then fresh
# items added by the fixture's refresh. Local only: no staging or production database.
#   T1 every rule ships with days NULL: the dry run shows nothing enforced, the purge changes nothing
#   T2 the dry run at 365 days equals, rule by rule, what the purge then does at 365 days (one shared candidate function)
#   T3 what must stay stays: a reported game message; a report under legal hold; fresh lessons, chat and notices;
#      the walk-in booking row (only its name and phone change); an approved club keeps its public phone in the
#      application; decision rows of coach and club applications; past lessons of an archived client keep their rows
#   T4 one rule failing is recorded under "errors" and rolled back alone; the other rules still run
#   T5 a second run changes nothing; the worker's function records the counts
#   T6 a signed-in client can neither preview, purge, set a period nor read the rules
#   T7 stop switch: every period back to NULL, and the next run deletes nothing
#   T8 recovery: the backup taken before the first enforced run restores every purged row (pg_dump / pg_restore)
#   PSQL="sudo -u postgres psql" bash supabase/tests/retention/retention097.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=demo093_ret097; SRC=${SRC:-club090}; F=supabase/fixtures/demo-093   # the fixture runs only in a database named demo093*
$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "cannot copy $SRC"; exit 2; }
[ -n "${KEEP:-}" ] || trap '$PSQL -X -q -d postgres -c "drop database if exists $T with (force)" >/dev/null 2>&1' EXIT
db() { $PSQL -X -At -q -d $T -v ON_ERROR_STOP=1 -c "$1" 2>&1; }
db "create schema if not exists extensions; alter extension pgcrypto set schema extensions" >/dev/null
for f in supabase/migrations/015[4-9]_*.sql supabase/migrations/016[0-5]_*.sql supabase/drafts/097-retention/0166_retention_rules.sql; do
  $PSQL -X -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>/tmp/ret097.err || { echo "$f did not apply"; grep -m3 ERROR /tmp/ret097.err; exit 2; }
done
pass=0; fail=0; ok() { echo "PASS $1"; pass=$((pass+1)); }; no() { echo "FAIL $1"; fail=$((fail+1)); }
db "alter table auth.users add column if not exists email_confirmed_at timestamptz" >/dev/null
declare -A ID; for k in reviewer manager reception maya karim; do ID[$k]=$(db "insert into auth.users (id, email, email_confirmed_at) values (gen_random_uuid(), 'ret-$k@example.test', now()) returning id"); done
V="-v reviewer=${ID[reviewer]} -v manager=${ID[manager]} -v reception=${ID[reception]} -v maya=${ID[maya]} -v karim=${ID[karim]}"
run() { $PSQL -X -q -d $T $V -c "set courtbook.fixture_target = 'local-disposable'" -f $F/$1 2>&1; }
run setup.sql | grep -q "set up" && run refresh.sql | grep -q "refreshed" || { echo "fixture failed"; exit 2; }
COACH=$(db "select id from coaches order by id limit 1")
CL=$(db "insert into coach_clients (coach_id, name, phone) values ('$COACH', 'Old client', '+96170123123') returning id")   # not one of the fixture's linked clients
# one aged example of each kind the fixture lacks, then everything aged by 400 days
db "insert into lesson_requests (coach_id, player_id, sport, minutes, price_usd, during, token, expires_at, status, decided_at)
      values ('$COACH', '${ID[maya]}', 'padel', 60, 20, tstzrange(now() - interval '500 days', now() - interval '500 days' + interval '1 hour'), gen_random_uuid(), now() - interval '501 days', 'declined', now() - interval '501 days'),
             ('$COACH', '${ID[karim]}', 'padel', 60, 20, tstzrange(now() - interval '480 days', now() - interval '480 days' + interval '1 hour'), gen_random_uuid(), now() - interval '481 days', 'pending', null);
    update coach_clients set archived_at = now() - interval '400 days' where id = '$CL';
    insert into club_applications (applicant, kind, status, club_id, club_name, phone, applicant_name, applicant_phone, email, decided_at, decided_by, decision_reason, verified_by_method)
      values ('${ID[karim]}', 'new_club', 'approved', (select id from clubs order by id limit 1), 'Aged Club', '+96170111222', 'Karim A', '+96171000111', 'karim@example.test', now() - interval '400 days', '${ID[reviewer]}', 'test', 'other'),
             ('${ID[maya]}', 'new_club', 'rejected', null, 'Other Club', '+96170111333', 'Maya B', '+96171000222', 'maya@example.test', now() - interval '400 days', '${ID[reviewer]}', 'test', 'other');
    insert into admin_support_access (admin_id, action, at) values ('${ID[reviewer]}', 'desk_bookings', now() - interval '400 days'), ('${ID[reviewer]}', 'desk_bookings', now());
    alter table lessons disable trigger user; alter table matches disable trigger user; alter table match_messages disable trigger user;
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
    update lesson_participants set lesson_id = lesson_id;   -- CR-3 (0163): recompute each player's occupied time from the aged lesson
    update coach_applications set decided_at = now() - interval '400 days'" >/tmp/seed.out 2>&1 || { echo "seeding failed"; grep -m3 ERROR /tmp/seed.out; exit 2; }
MSGS=$(db "select string_agg(id::text, ' ') from (select id from match_messages order by created_at limit 2) x"); M1=${MSGS% *}; M2=${MSGS#* }
db "insert into reports (reporter_id, target_kind, message_id, target_key, reason) values ('${ID[reviewer]}', 'message', '$M1', '$M1', 'spam');
    insert into reports (reporter_id, target_kind, target_key, profile_id, reason, status, closed_at, legal_hold) values
      ('${ID[reviewer]}', 'player', '${ID[karim]}', '${ID[karim]}', 'abuse', 'dismissed', now() - interval '400 days', true),
      ('${ID[reviewer]}', 'player', '${ID[maya]}', '${ID[maya]}', 'abuse', 'dismissed', now() - interval '400 days', false)" >/dev/null || { echo "report seeding failed"; exit 2; }
RF=$(run refresh.sql); echo "$RF" | grep -q refreshed || { echo "refresh after ageing failed: $(echo "$RF" | grep -m2 ERROR)"; exit 2; }
total() { db "select (select count(*) from match_messages)||'/'||(select count(*) from lesson_messages)||'/'||(select count(*) from notifications)||'/'||(select count(*) from lessons)
  ||'/'||(select count(*) from lesson_requests)||'/'||(select count(*) from coach_clients)||'/'||(select count(*) from reports)||'/'||(select count(*) from admin_support_access)
  ||'/'||(select count(*) from bookings where guest_name = 'Former customer')||'/'||(select count(*) from club_applications where erased_at is not null)||'/'||(select count(*) from coach_applications where data = '{}')"; }

# ---- T1
S0=$(total); P0=$(db "select count(*) filter (where enforced or eligible is not null) from retention_preview()"); R0=$(db "select retention_purge()")
[ "$P0" = 0 ] && [ "$R0" = "{}" ] && [ "$(total)" = "$S0" ] && ok "T1 all rules NULL: nothing enforced, nothing previewed, nothing changed ($S0)" || no "T1 $P0 | $R0 | $(total)"

# T8 (recovery, 22 Dec): the backup taken before the first enforced run (as the procedure requires) restores every
# row the purge then removes; restored into a scratch database here, as db-backup's restore check does
sudo -u postgres pg_dump -Fc -d $T -f /tmp/ret097_before.dump 2>/dev/null || { echo "backup before the purge failed"; exit 2; }
# ---- T2 (lessons last: deleting lessons also removes their chat, so lesson_chat is run before it as the purge's order does)
ALL='{"walk_in_details":365,"game_chat":365,"read_notices":365,"unread_notices":365,"lesson_requests":365,"lessons":365,"lesson_chat":365,"archived_clients":365,"coach_applications":365,"club_applications":365,"report_rows":365,"admin_access":365}'
PREV=$(db "select string_agg(item || '=' || eligible, ' ' order by item) from retention_preview('$ALL')")
for i in walk_in_details game_chat read_notices unread_notices lesson_requests lesson_chat archived_clients coach_applications club_applications report_rows admin_access; do db "select set_retention_days('$i', 365, 'test')" >/dev/null; done
RES=$(db "select retention_purge(100000)")
db "select set_retention_days('lessons', 365, 'test')" >/dev/null
RES2=$(db "select retention_purge(100000)")
GOT=$(db "select string_agg(k || '=' || v, ' ' order by k) from (select key k, value::text v from jsonb_each_text('$RES'::jsonb) union all select 'lessons', ('$RES2'::jsonb ->> 'lessons')) x")
NONZERO=$(echo "$PREV" | tr ' ' '\n' | grep -vc '=0$')
[ "$PREV" = "$GOT" ] && [ "$NONZERO" -ge 10 ] && ok "T2 the dry run equals the purge, rule by rule ($GOT)" || no "T2 preview: $PREV | purge: $GOT"

# ---- T3
K=$(db "select (select count(*) from match_messages where id = '$M1')||'/'||(select count(*) from match_messages where id = '$M2')
  ||'/'||(select count(*) from reports where legal_hold)||'/'||(select count(*) from reports where not legal_hold and status <> 'open')
  ||'/'||(select count(*) from lessons where upper(during) > now() - interval '30 days')||'/'||(select count(*) from notifications where created_at > now() - interval '30 days')
  ||'/'||(select count(*) from bookings where player_id is null and guest_name = 'Former customer' and guest_phone is null)||'/'||(select count(*) from bookings where player_id is null and end_at > now() - interval '30 days' and guest_name <> 'Former customer')
  ||'/'||(select coalesce(phone, '-') || ',' || coalesce(applicant_phone, '-') from club_applications where club_name = 'Aged Club')||'/'||(select count(*) from club_applications)
  ||'/'||(select count(*) from coach_applications)||'/'||(select count(*) from coach_clients where id = '$CL')||'/'||(select count(*) from admin_support_access)")
IFS=/ read -r k1 k2 k3 k4 k5 k6 k7 k8 k9 k10 k11 k12 k13 <<< "$K"
[ "$k1$k2$k3$k4" = "1010" ] && [ "$k5" -gt 0 ] && [ "$k6" -gt 0 ] && [ "$k7" -gt 0 ] && [ "$k8" -gt 0 ] && [ "$k9" = "+96170111222,-" ] && [ "$k10" = 2 ] \
  && [ "$k11" -ge 1 ] && [ "$k12" = 0 ] && [ "$k13" = 1 ] \
  && ok "T3 kept: reported message, legal-hold report, fresh items, walk-in rows (name/phone replaced), approved club phone, decision rows; gone: archived client, old records" \
  || no "T3 $K"

# ---- T4
db "create function ret_fail() returns trigger language plpgsql as \$\$ begin raise exception 'blocked for the test'; end \$\$;
    create trigger ret_fail before delete on admin_support_access for each row execute function ret_fail();
    update admin_support_access set at = now() - interval '400 days';
    alter table notifications disable trigger user; update notifications set read_at = now() - interval '400 days' where id = (select id from notifications where read_at is null order by id limit 1); alter table notifications enable trigger user" >/dev/null
R4=$(db "select retention_purge()"); LEFT=$(db "select count(*) from admin_support_access")
echo "$R4" | grep -q '"errors": {"admin_access": "P0001"}' && echo "$R4" | grep -q '"read_notices": 1' && [ "$LEFT" = 1 ] \
  && ok "T4 a failing rule is recorded and rolled back alone; the others ran ($R4)" || no "T4 $R4 | left $LEFT"
db "drop trigger ret_fail on admin_support_access; drop function ret_fail()" >/dev/null

# ---- T5
R5=$(db "select club_retention_maintenance()"); H=$(db "select last_counts->'retention' from club_retention_runs")
echo "$H" | grep -q '"admin_access": 1' && [ "$(echo "$H" | tr ',' '\n' | grep -v '"admin_access"' | grep -c ': [1-9]')" = 0 ] \
  && ok "T5 the next run (through the worker's function) changes nothing more and is recorded ($H)" || no "T5 $R5 | $H"

# ---- T6
as() { db "begin; set local role authenticated; select set_config('request.jwt.claim.sub', '${ID[reviewer]}', true); $1; commit" 2>&1; }
x=$(as "select * from retention_preview()"; as "select retention_purge()"; as "select set_retention_days('lessons', 365, 'me')"; as "select count(*) from retention_rules"; as "select retention_game_chat(now(), 1)")
[ "$(echo "$x" | grep -c 'permission denied')" = 5 ] && ok "T6 a signed-in client: no preview, purge, set, read or candidate call" || no "T6 $x"
# ---- T7 (stop switch, 22 Dec): every period set back to NULL stops the very next run, with old items waiting
for i in walk_in_details game_chat read_notices unread_notices lesson_requests lessons lesson_chat archived_clients coach_applications club_applications report_rows admin_access; do db "select set_retention_days('$i', null, 'test')" >/dev/null; done
db "insert into admin_support_access (admin_id, action, at) values ('${ID[reviewer]}', 'desk_bookings', now() - interval '900 days')" >/dev/null
S7=$(total); R7=$(db "select retention_purge()")
[ "$R7" = "{}" ] && [ "$(total)" = "$S7" ] && ok "T7 all periods back to NULL: the next run deletes nothing, though an old item waits" || no "T7 $R7 | $S7 | $(total)"
# ---- T8
R=${T}_restore
$PSQL -X -q -d postgres -c "drop database if exists $R with (force)" -c "create database $R" >/dev/null 2>&1
sudo -u postgres pg_restore -d $R --no-owner /tmp/ret097_before.dump >/dev/null 2>&1
RB=$($PSQL -X -At -q -d $R -c "select (select count(*) from match_messages)||'/'||(select count(*) from lesson_messages)||'/'||(select count(*) from notifications)||'/'||(select count(*) from lessons)
  ||'/'||(select count(*) from lesson_requests)||'/'||(select count(*) from coach_clients)||'/'||(select count(*) from reports)||'/'||(select count(*) from admin_support_access)
  ||'/'||(select count(*) from bookings where guest_name = 'Former customer')||'/'||(select count(*) from club_applications where erased_at is not null)||'/'||(select count(*) from coach_applications where data = '{}')" 2>&1)
$PSQL -X -q -d postgres -c "drop database if exists $R with (force)" >/dev/null 2>&1; rm -f /tmp/ret097_before.dump
[ "$RB" = "$S0" ] && ok "T8 the backup taken before the first enforced run restores what the purge removed ($RB = before; after purge $S7)" || no "T8 restored $RB | before $S0"
echo "retention 097: $pass passed, $fail failed"; [ $fail = 0 ]
