#!/usr/bin/env bash
# 0102 chat notices without text (H4, Paul's decision of 26 Nov). LOCAL ONLY (scratch databases, never staging/live).
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat_privacy/notice.sh
# 1. scratch database 0001..0101 + seed + the legacy state (fixtures.sql, made with 0074's trigger: notices hold text)
# 2. the preflight passes; the postcheck run BEFORE 0102 must STOP (control)
# 3. 0102; the postcheck passes; tests.sql (rolled back); 0102 again (idempotent); the preflight now STOPs (no second apply)
# 4. 0102's in-transaction guard: a variant that also changes another notice, or a report, is refused and changes nothing
# 5. concurrency (K1-K4, two sessions) and a later name change (N1-N3)
# 6. recovery (supabase/rollback/0102_recovery.sql): chat still works, no notice or row gets text, nothing else changes;
#    0102 applied again returns to normal
# 7. mutants of 0102: each must make the run fail, with the postcheck's exact fingerprints (P1, P2) ignored
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
export PGOPTIONS='-c client_min_messages=warning'
MIG=supabase/migrations/0102_chat_notices_without_text.sql
REC=supabase/rollback/0102_recovery.sql
PRE=supabase/live/chat_0102_preflight.sql
POST=supabase/live/chat_0102_postcheck.sql
T=courtbook_chatnotice
trap '$PSQL -q -d postgres -c "drop database if exists courtbook_chatnotice" >/dev/null 2>&1' EXIT
q() { $PSQL -d $T -X -q -At "$@" 2>&1; }
check() { q -F'|' -f "$1"; }                       # status rows: item|detail|OK or STOP
allok() { [ -n "$1" ] && ! echo "$1" | grep -qv '|OK$'; }
# a real STOP: the check ran (no error) and at least one row says STOP; an erroring check never counts as a STOP
stops() { [ -n "$1" ] && ! echo "$1" | grep -qiE 'error|psql:' && echo "$1" | grep -q '|STOP$'; }
build() {
  $PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T" >/dev/null 2>&1 || exit 2
  $PSQL -q -d $T -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
  for f in $(ls supabase/migrations/*.sql | sort | grep -v '/0102_'); do
    $PSQL -q -d $T -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>&1 || { echo "cannot build: $f"; exit 2; }
  done
  $PSQL -q -d $T -f supabase/seed.sql >/dev/null 2>&1 || true
  (cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 -f fixtures.sql >/dev/null 2>&1) || { echo "fixtures failed"; exit 2; }
}
# a fingerprint of every non-chat notification, every report, and every chat notice
rows() { q -c "select md5(coalesce(string_agg(id::text||kind||coalesce(body,'')||coalesce(read_at::text,'')||coalesce(emailed_at::text,''), ',' order by id), '')) from notifications where kind <> 'match_message'" \
           -c "select md5(coalesce(string_agg(id::text||coalesce(snapshot,''), ',' order by id), '')) from reports" \
           -c "select md5(coalesce(string_agg(id::text||coalesce(body,''), ',' order by id), '')) from notifications where kind = 'match_message'" | tr '\n' ' '; }
# full run against a given migration file; prints results; returns 0 only if everything passed
run() {
  local mig=$1 ok=0
  build
  pre=$(check $PRE); echo "$pre" | sed 's/^/  pre  /'
  allok "$pre" || { echo "  preflight STOPPED"; ok=1; }
  ctl=$(check $POST)
  if stops "$ctl"; then echo "  control: the postcheck before 0102 STOPS (as it must)"; else echo "  control FAILED: the postcheck did not STOP before 0102"; ok=1; fi
  q -v ON_ERROR_STOP=1 -1 -f "$mig" >/dev/null || { echo "  0102 failed to apply"; return 1; }
  post=$(check $POST); echo "$post" | sed 's/^/  post /'
  # mutants run with P1/P2 (exact function fingerprints) ignored: each must be caught by behaviour or another check
  [ "${BEHAVIOUR_ONLY:-0}" = 1 ] && post=$(echo "$post" | grep -v '^P[12] ')
  allok "$post" || ok=1
  out=$(cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At -f tests.sql 2>&1); echo "$out" | grep -v '^$' | sed 's/^/  /'
  echo "$out" | grep -qE "^(FAIL|psql)|ERROR" && ok=1
  echo "$out" | grep -q "checks: 9, failures: 0" || ok=1
  q -v ON_ERROR_STOP=1 -1 -f "$mig" >/dev/null || { echo "  second run failed"; ok=1; }
  if allok "$(check $POST)"; then echo "  idempotent: 0102 again, the postcheck still passes"; else echo "  second run: the postcheck STOPS"; ok=1; fi
  if stops "$(check $PRE)"; then echo "  the preflight STOPS once 0102 is in (a second apply is refused)"; else echo "  FAIL: the preflight does not STOP after 0102 (a second apply would not be refused)"; ok=1; fi
  return $ok
}
status=PASS
echo "== 0102"
run "$MIG" || status=FAIL

echo "== 0102's in-transaction guard (each variant must be refused and change nothing)"
guard() {
  build
  local before; before=$(rows)
  tmp=$(mktemp /tmp/chatnotice.XXXXXX.sql); chmod 644 "$tmp"
  python3 - "$MIG" "$tmp" "$2" <<'PY'
import sys; s=open(sys.argv[1]).read(); a="-- 4 nothing else changed"
assert s.count(a)==1; open(sys.argv[2],'w').write(s.replace(a, sys.argv[3] + "\n" + a))
PY
  if q -v ON_ERROR_STOP=1 -1 -f "$tmp" >/dev/null 2>&1; then echo "  FAIL  $1: applied"; status=FAIL
  elif [ "$(rows)" = "$before" ] && stops "$(check $POST)"; then echo "  ok    $1: refused, nothing changed"
  else echo "  FAIL  $1: refused but something changed"; status=FAIL; fi
  rm -f "$tmp"
}
guard "G1 another kind's notice changes" "update notifications set body = body || '!' where id = (select id from notifications where kind <> 'match_message' order by id limit 1);"
guard "G2 a report's evidence changes" "update reports set snapshot = 'x' where id = (select id from reports where snapshot is not null order by id limit 1);"
guard "G3 a chat notice disappears" "delete from notifications where id = (select id from notifications where kind = 'match_message' order by id limit 1);"

echo "== concurrency: a chat message written while 0102 runs (two sessions)"
# variants of 0102 (scratch copies): HOLD = held open N seconds after its rewrite and validation, before COMMIT;
# NOLOCK = the same without its locks (the control: must reproduce the leak, or the test proves nothing)
variant() {  # <out file> <hold seconds> <nolock 0|1>
  python3 - "$MIG" "$1" "$2" "$3" <<'PY2'
import sys; s=open(sys.argv[1]).read(); hold=int(sys.argv[3]); nolock=sys.argv[4]=="1"
locks="set local lock_timeout = '10s';\nlock table match_messages in share row exclusive mode;\nlock table notifications in share row exclusive mode;\n"
assert s.count(locks)==1
if nolock: s=s.replace(locks, "")
if hold: s += "\nselect pg_sleep(%d);  -- test only: hold 0102 open before COMMIT\n" % hold
open(sys.argv[2],'w').write(s)
PY2
  chmod 644 "$1"
}
# session W: Karim posts in game 2 (Rana is told), holds its transaction N seconds, commits
w_post() {  # <text> <hold seconds>
  (cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<SQL
begin;
\ir helpers.sql
select pg_temp.say(1, pg_temp.game(2), '$1');
select pg_sleep($2);
commit;
SQL
  )
}
excerpts() { q -c "select count(*) from notifications where kind = 'match_message' and body ilike '%$1%'"; }
posted() { q -c "select count(*) from match_messages where body = '$1'"; }
prep() { build; q -c "update notifications set read_at = now() where profile_id = 'f6000000-0000-4000-8000-000000000002'" >/dev/null; }
V=$(mktemp /tmp/h4var.XXXXXX.sql)

# K1 the control: without the locks, a writer during the held-open 0102 leaves its excerpt behind after COMMIT
prep; variant "$V" 4 1
( q -v ON_ERROR_STOP=1 -1 -f "$V" >/dev/null ) & mp=$!
sleep 1.5; t0=$(date +%s.%N); w_post "race one gate code 5555" 0; t1=$(date +%s.%N)
wait $mp; mrc=$?
k1="mig=$mrc posted=$(posted 'race one gate code 5555') excerpt=$(excerpts 'gate code 5555')"
if [ $mrc = 0 ] && [ "$(posted 'race one gate code 5555')" = 1 ] && [ "$(excerpts 'gate code 5555')" -ge 1 ]; then
  echo "  K1 control reproduced: without locks, an old-trigger excerpt survives 0102's COMMIT ($k1)"
else echo "  K1 FAIL: the control did not reproduce the race ($k1); the concurrency test proves nothing"; status=FAIL; fi

# K2 with the locks: the same writer waits for 0102 to commit, then gets the new trigger; no excerpt anywhere
prep; variant "$V" 4 0
( q -v ON_ERROR_STOP=1 -1 -f "$V" >/dev/null ) & mp=$!
sleep 1.5; t0=$(date +%s); w_post "race two gate code 6666" 0; t1=$(date +%s)
wait $mp; mrc=$?
waited=$((t1 - t0)); post=$(check $POST)
nb=$(q -c "select body from notifications where profile_id = 'f6000000-0000-4000-8000-000000000002' and kind = 'match_message' and read_at is null")
if [ $mrc = 0 ] && [ "$(posted 'race two gate code 6666')" = 1 ] && [ "$(excerpts 'gate code 6666')" = 0 ] && [ "$waited" -ge 2 ] \
   && [ "$nb" = "New message from Karim Haddad" ] && allok "$post"; then
  echo "  K2 a writer during 0102 waits (${waited}s) and is told \"$nb\"; no excerpt; postcheck passes"
else echo "  K2 FAIL: mig=$mrc waited=${waited}s posted=$(posted 'race two gate code 6666') excerpt=$(excerpts 'gate code 6666') notice='$nb'"; status=FAIL; fi

# K3 an in-flight writer (old trigger, not yet committed) when 0102 starts: 0102 waits for it, then rewrites its notice
prep
( w_post "race three gate code 7777" 3 ) & wp=$!
sleep 1; t0=$(date +%s); q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null; mrc=$?; t1=$(date +%s); wait $wp
waited=$((t1 - t0)); post=$(check $POST)
if [ $mrc = 0 ] && [ "$(posted 'race three gate code 7777')" = 1 ] && [ "$(excerpts 'gate code 7777')" = 0 ] && [ "$waited" -ge 1 ] && allok "$post"; then
  echo "  K3 0102 waits for an in-flight writer (${waited}s), then rewrites its old-trigger notice; no excerpt; postcheck passes"
else echo "  K3 FAIL: mig=$mrc waited=${waited}s posted=$(posted 'race three gate code 7777') excerpt=$(excerpts 'gate code 7777')"; status=FAIL; fi

# K4 the wait is bounded: a writer holding its transaction past the 10 s lock timeout makes 0102 fail, applying nothing
prep
( w_post "race four gate code 8888" 14 ) & wp=$!
sleep 1; out=$(q -v ON_ERROR_STOP=1 -1 -f "$MIG" 2>&1); mrc=$?; pre=$(check $PRE); wait $wp
if [ $mrc != 0 ] && echo "$out" | grep -q "lock timeout" && allok "$pre"; then
  echo "  K4 a writer holding past 10 s: 0102 stops on its lock timeout and applies nothing (preflight still passes)"
else echo "  K4 FAIL: mig=$mrc $(echo "$out" | tail -1)"; status=FAIL; fi
rm -f "$V"

echo "== a later name change (0102 applied)"
build; q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null
q -c "update profiles set name = 'Karim H.' where id = 'f6000000-0000-4000-8000-000000000001'" >/dev/null
if allok "$(check $POST)"; then echo "  N1 the sender renames: notices written as \"New message from Karim Haddad\" still pass P3"
else echo "  N1 FAIL: a name change fails the postcheck"; status=FAIL; fi
for planted in "Karim Haddad: gate code 4321" "New message from Karim H.: 70 123 456" "A player: see you at six"; do
  q -c "insert into notifications (profile_id, kind, match_id, actor_id, body) select 'f6000000-0000-4000-8000-000000000002', 'match_message', match_id, actor_id, '$planted' from notifications where kind = 'match_message' limit 1" >/dev/null
  if stops "$(check $POST)"; then echo "  N2 P3 stops on \"$planted\""; else echo "  N2 FAIL: P3 does not STOP with \"$planted\""; status=FAIL; fi
  q -c "delete from notifications where body = '$planted'" >/dev/null
done
q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null && [ "$(q -c "select count(*) from notifications where kind = 'match_message' and body = 'New message from Karim Haddad'")" -ge 1 ] \
  && echo "  N3 0102 again after the rename leaves the safe notices as they are (it rewrites only notices holding text)" || { echo "  N3 FAIL"; status=FAIL; }

echo "== recovery (on the migrated database; never 0074's trigger)"
build; q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null || { echo "  0102 failed"; status=FAIL; }
before=$(rows)
q -v ON_ERROR_STOP=1 -1 -f "$REC" >/dev/null || { echo "  recovery failed to load"; status=FAIL; }
if [ "$(rows)" = "$before" ]; then echo "  R1 no notification row and no report changed"; else echo "  R1 FAIL: rows changed"; status=FAIL; fi
src=$(q -c "select prosrc from pg_proc where proname in ('match_message_notify', 'claim_notifications_to_email')")
if echo "$src" | grep -q "new.body"; then echo "  R2 FAIL: a function reads the message text"; status=FAIL; else echo "  R2 neither function reads the message text"; fi
r3=$(cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At 2>&1 <<'SQL'
begin;
\ir helpers.sql
update notifications set read_at = now() where profile_id = pg_temp.u(2);
select pg_temp.say(1, pg_temp.game(2), 'after recovery: gate code 9999');
insert into notifications (profile_id, kind, match_id, actor_id, body) values (pg_temp.u(2), 'match_message', pg_temp.game(2), pg_temp.u(1), 'Karim Haddad: gate code 9999');
select (select count(*) from match_messages where body = 'after recovery: gate code 9999') || '/' ||
       (select count(*) from notifications where profile_id = pg_temp.u(2) and kind = 'match_message' and read_at is null
          and body = 'New message from Karim Haddad') || '/' ||
       (select count(*) from notifications where kind = 'match_message' and body ilike '%gate code 9999%' and body <> 'Karim Haddad: gate code 9999') || '/' ||
       pg_temp.svc('select coalesce(string_agg(kind, '',''), ''none'') from claim_notifications_to_email(50) where kind = ''match_message''');
rollback;
SQL
)
r3=$(echo "$r3" | tail -1)
if [ "$r3" = "1/0/0/none" ]; then echo "  R3 chat still posts; no new chat notice; the email claim returns no chat notice, even one holding text"
else echo "  R3 FAIL: $r3"; status=FAIL; fi
if stops "$(check $POST)"; then echo "  R4 the postcheck STOPS while recovery is in place (it is not the normal state)"; else echo "  R4 FAIL: the postcheck does not STOP during recovery"; status=FAIL; fi
if q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null && allok "$(check $POST)" && [ "$(rows)" = "$before" ]; then
  echo "  R5 0102 applied again: back to normal, postcheck passes, nothing else changed"
else echo "  R5 FAIL"; status=FAIL; fi

echo "== mutants (each must make the run fail)"
caught=0; total=0
mut() {
  total=$((total+1)); tmp=$(mktemp /tmp/chatnotice.XXXXXX.sql); chmod 644 "$tmp"
  local name=$1; shift
  python3 - "$MIG" "$tmp" "$@" <<'PY' || { echo "  NOT APPLIED $name"; status=FAIL; rm -f "$tmp"; return; }
import sys; s=open(sys.argv[1]).read(); pairs=sys.argv[3:]
for f, t in zip(pairs[0::2], pairs[1::2]):
    assert s.count(f)==1, (f, s.count(f)); s=s.replace(f,t)
open(sys.argv[2],'w').write(s)
PY
  if BEHAVIOUR_ONLY=1 run "$tmp" >/dev/null 2>&1; then echo "  MISSED  $name"; status=FAIL; else caught=$((caught+1)); echo "  caught  $name"; fi
  rm -f "$tmp"
}
mut "X1 new notices still copy the text" "'New message from ' || who);" "who || ': ' || left(new.body, 80));"
mut "X2 existing notices not rewritten (the guard must refuse it)" " where n.kind = 'match_message'
   and not coalesce(" " where false and n.kind = 'match_message'
   and not coalesce("
mut "X2b existing notices not rewritten, guard removed too (the postcheck must stop it)" " where n.kind = 'match_message'
   and not coalesce(" " where false and n.kind = 'match_message'
   and not coalesce(" "if left_text <> 0 then" "if false then"
mut "X3 the email claim returns stored chat text" "case when n.kind = 'match_message'   -- a chat notice's stored text is never emailed (H4)" "case when false"
mut "X4 the trigger loses the block rule" "       and not exists (select 1 from player_blocks pb where pb.blocker_id = r.pid and pb.blocked_id = new.profile_id)
" ""
mut "X5 the trigger loses grouping (one unread notice per game)" "and n.kind = 'match_message' and n.read_at is null" "and n.kind = 'match_message' and false"
mut "X6 the email claim becomes callable by players" "grant execute on function claim_notifications_to_email(int) to service_role;" "grant execute on function claim_notifications_to_email(int) to service_role, authenticated;"
mut "X7 the trigger notifies the sender too" "    if r.pid <> new.profile_id
" "    if true
"
echo "mutants caught: $caught/$total"
echo "0102 chat notices without text: $status"
[ "$status" = PASS ]
