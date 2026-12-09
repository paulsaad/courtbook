#!/usr/bin/env bash
# 0102 chat notices without text (H4, Paul's decision of 26 Nov). LOCAL ONLY (scratch databases, never staging/live).
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat_privacy/notice.sh
# 1. scratch database 0001..0101 + seed + the legacy state (fixtures.sql, made with 0074's trigger: notices hold text)
# 2. the preflight passes; the postcheck run BEFORE 0102 must STOP (control)
# 3. 0102; the postcheck passes; tests.sql (rolled back); 0102 again (idempotent); the preflight now STOPs (no second apply)
# 4. 0102's in-transaction guard: a variant that also changes another notice, or a report, is refused and changes nothing
# 5. concurrency (K1-K4, two sessions); names chosen to look safe (A0-A2); a later name change (N1-N3)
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
# the postcheck as run() judges it: in mutation runs (BEHAVIOUR_ONLY=1) P1/P2 (exact function fingerprints) are dropped,
# so a mutant is caught only by behaviour or by another check, never because its fingerprint differs
postcheck() { local o; o=$(check $POST); if [ "${BEHAVIOUR_ONLY:-0}" = 1 ]; then echo "$o" | grep -v '^P[12] '; else echo "$o"; fi; }
# a real STOP: the check ran (no error) and at least one row says STOP; an erroring check never counts as a STOP
stops() { [ -n "$1" ] && ! echo "$1" | grep -qiE 'error|psql:' && echo "$1" | grep -q '|STOP$'; }
build() {
  $PSQL -q -d postgres -c "drop database if exists $T" -c "create database $T" >/dev/null 2>&1 || exit 2
  $PSQL -q -d $T -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
  # 0001..0101 as the header says (8 Dec): it built every migration except 0102 and then applied 0102 out of order, on
  # top of 0115/0121/0124 (notices, read state, read provenance), which is no state any database was ever in
  for f in $(ls supabase/migrations/*.sql | sort | awk -F/ '$NF < "0102"'); do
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
  post=$(postcheck); echo "$post" | sed 's/^/  post /'
  allok "$post" || { echo "  postcheck after 0102 STOPPED"; ok=1; }
  out=$(cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At -f tests.sql 2>&1); echo "$out" | grep -v '^$' | sed 's/^/  /'
  echo "$out" | grep -qE "^(FAIL|psql)|ERROR" && ok=1
  echo "$out" | grep -q "checks: 10, failures: 0" || ok=1
  q -v ON_ERROR_STOP=1 -1 -f "$mig" >/dev/null || { echo "  second run failed"; ok=1; }
  if allok "$(postcheck)"; then echo "  idempotent: 0102 again, the postcheck still passes"; else echo "  second run: the postcheck STOPS"; ok=1; fi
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
import sys; s=open(sys.argv[1]).read(); a="-- 5 nothing else changed"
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
# NOLOCK = the same without its locks and without its ALTER (whose exclusive lock alone would serialise writers; the
# column is added first, in its own transaction): the control, which must reproduce the leak or the test proves nothing
variant() {  # <out file> <hold seconds> <nolock 0|1>
  python3 - "$MIG" "$1" "$2" "$3" <<'PY2'
import sys; s=open(sys.argv[1]).read(); hold=int(sys.argv[3]); nolock=sys.argv[4]=="1"
locks="set local lock_timeout = '10s';\nlock table match_messages in share row exclusive mode;\nlock table notifications in access exclusive mode;\n"
assert s.count(locks)==1
if nolock:
    s=s.replace(locks, "")
    alter="alter table notifications add column if not exists text_free boolean not null default false;\n"
    assert s.count(alter)==1; s=s.replace(alter, "")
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
prep; q -c "alter table notifications add column text_free boolean not null default false" >/dev/null; variant "$V" 4 1
( q -v ON_ERROR_STOP=1 -1 -f "$V" >/dev/null ) & mp=$!
sleep 1.5; t0=$(date +%s.%N); w_post "race one gate code 5555" 0; t1=$(date +%s.%N)
wait $mp; mrc=$?
k1="mig=$mrc posted=$(posted 'race one gate code 5555') excerpt=$(excerpts 'gate code 5555')"
if [ $mrc = 0 ] && [ "$(posted 'race one gate code 5555')" = 1 ] && [ "$(excerpts 'gate code 5555')" -ge 1 ]; then
  echo "  K1 control reproduced: without 0102's locks (column added first), an old-trigger excerpt survives 0102's COMMIT ($k1)"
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

echo "== a name chosen to look like a safe notice (review of #140, case 1)"
G3="(select id from matches where note = 'zz-chatpriv-3')"
NADIA="'f6000000-0000-4000-8000-000000000006'"
build
a0=$(q -c "select n.body || '|' || (n.body = 'New message from ' || (select name from profiles where id = n.actor_id))::text from notifications n where n.profile_id = $NADIA and n.match_id = $G3 and n.kind = 'match_message'")
if [ "$a0" = "New message from Sam: door code 1234|true" ]; then
  echo "  A0 control: Nadia's old notice \"New message from Sam: door code 1234\" equals \"New message from \" + Sam's current name (0ff4338's rule would have skipped it)"
else echo "  A0 FAIL (setup): $a0"; status=FAIL; fi
q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null || { echo "  0102 failed"; status=FAIL; }
a1=$(q -c "select count(*) filter (where not text_free) || '/' || count(*) from notifications where match_id = $G3 and kind = 'match_message'")
if [ "$a1" = "0/2" ] && allok "$(check $POST)"; then
  echo "  A1 0102 rewrote both of game 3's old notices regardless of their wording (0 of 2 without the mark); postcheck passes"
  echo "     (their text is now built from Sam's current name, which he chose; the message itself is no longer the source)"
else echo "  A1 FAIL: $a1"; status=FAIL; fi
build
q -c "update profiles set name = 'Sam' where id = 'f6000000-0000-4000-8000-000000000007'" >/dev/null
q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null
a2=$(q -c "select string_agg(distinct body, ' | ') from notifications where match_id = $G3 and kind = 'match_message'")
if [ "$a2" = "New message from Sam" ] && [ "$(excerpts 'door code')" = 0 ]; then echo "  A2 with Sam renamed to \"Sam\" before 0102: \"$a2\"; \"door code\" is gone from every notice"
else echo "  A2 FAIL: '$a2' excerpts=$(excerpts 'door code')"; status=FAIL; fi

echo "== a later name change (0102 applied)"
build; q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null
q -c "update profiles set name = 'Karim H.' where id = 'f6000000-0000-4000-8000-000000000001'" >/dev/null
if allok "$(check $POST)"; then echo "  N1 the sender renames: notices written as \"New message from Karim Haddad\" still pass P3"
else echo "  N1 FAIL: a name change fails the postcheck"; status=FAIL; fi
# review case 2: a notice made for "Ali: Coach" stays valid after Ali renames to "Ali"
q -c "update notifications set read_at = now() where match_id = $G3" >/dev/null
(cd supabase/tests/chat_privacy && $PSQL -d $T -X -q -At -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<SQL
begin;
\ir helpers.sql
select pg_temp.say(8, $G3, 'see you on court 2');
commit;
SQL
)
q -c "update profiles set name = 'Ali' where id = 'f6000000-0000-4000-8000-000000000008'" >/dev/null
n1b=$(q -c "select string_agg(body || '|' || text_free::text || '|' || (body = 'New message from ' || (select name from profiles where id = actor_id) or (body like 'New message from %' and strpos(body, ': ') = 0))::text, ',') from notifications where match_id = $G3 and kind = 'match_message' and actor_id = 'f6000000-0000-4000-8000-000000000008'")
if allok "$(check $POST)" && [ -n "$n1b" ] && [ "$(echo "$n1b" | tr ',' '\n' | sort -u)" = "New message from Ali: Coach|true|false" ]; then
  echo "  N1b \"New message from Ali: Coach\", then Ali renames to \"Ali\": the postcheck still passes (0ff4338's rule would have STOPPED: $n1b)"
else echo "  N1b FAIL: $n1b"; status=FAIL; fi
for planted in "Karim Haddad: gate code 4321" "New message from Karim H.: 70 123 456" "A player: see you at six" "New message from Karim H."; do
  q -c "insert into notifications (profile_id, kind, match_id, actor_id, body) select 'f6000000-0000-4000-8000-000000000002', 'match_message', match_id, actor_id, '$planted' from notifications where kind = 'match_message' limit 1" >/dev/null
  if stops "$(check $POST)"; then echo "  N2 P3 stops on an unmarked \"$planted\" (wording does not matter)"; else echo "  N2 FAIL: P3 does not STOP with \"$planted\""; status=FAIL; fi
  q -c "delete from notifications where body = '$planted'" >/dev/null
done
q -v ON_ERROR_STOP=1 -1 -f "$MIG" >/dev/null && [ "$(q -c "select count(*) from notifications where kind = 'match_message' and body = 'New message from Karim Haddad'")" -ge 1 ] \
  && echo "  N3 0102 again after the rename leaves marked notices as they are (it rewrites only notices without the mark)" || { echo "  N3 FAIL"; status=FAIL; }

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
mut "X1 new notices still copy the text (and are marked)" "'New message from ' || who, true);" "who || ': ' || left(new.body, 80), true);"
mut "X2 existing notices not rewritten (the guard must refuse it)" " where n.kind = 'match_message'
   and not n.text_free;" " where false;"
mut "X2b existing notices not rewritten, guard removed too (the postcheck must stop it)" " where n.kind = 'match_message'
   and not n.text_free;" " where false;" "if unmarked <> 0 then" "if false then"
mut "X3 the email claim returns stored chat text" "case when n.kind = 'match_message'   -- a chat notice's stored text is never emailed (H4)" "case when false"
mut "X4 the trigger loses the block rule" "       and not exists (select 1 from player_blocks pb where pb.blocker_id = r.pid and pb.blocked_id = new.profile_id)
" ""
mut "X5 the trigger loses grouping (one unread notice per game)" "and n.kind = 'match_message' and n.read_at is null" "and n.kind = 'match_message' and false"
mut "X6 the email claim becomes callable by players" "grant execute on function claim_notifications_to_email(int) to service_role;" "grant execute on function claim_notifications_to_email(int) to service_role, authenticated;"
mut "X8 the rewrite skips notices whose wording looks safe (the guard must refuse it)" "   and not n.text_free;" "   and not n.text_free
   and n.body is distinct from 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player');"
mut "X8b the same, guard removed too (the postcheck must stop it)" "   and not n.text_free;" "   and not n.text_free
   and n.body is distinct from 'New message from ' || coalesce((select a.name from profiles a where a.id = n.actor_id), 'A player');" "if unmarked <> 0 then" "if false then"
mut "X9 the trigger does not set the mark" "'New message from ' || who, true);" "'New message from ' || who, false);"
mut "X7 the trigger notifies the sender too" "    if r.pid <> new.profile_id
" "    if true
"
echo "mutants caught: $caught/$total"
# X9 once more, verbose: the reason must be behaviour (C10 fails, and only C10), with the fingerprints dropped. (P3
# cannot see C10's notices: tests.sql runs in a transaction that is rolled back.)
tmp=$(mktemp /tmp/chatnotice.XXXXXX.sql); chmod 644 "$tmp"
python3 - "$MIG" "$tmp" <<'PY2'
import sys; s=open(sys.argv[1]).read(); f="'New message from ' || who, true);"
assert s.count(f)==1; open(sys.argv[2],'w').write(s.replace(f, "'New message from ' || who, false);"))
PY2
x9=$(BEHAVIOUR_ONLY=1 run "$tmp" 2>&1); rm -f "$tmp"
if echo "$x9" | grep -q "FAIL C10" && [ "$(echo "$x9" | grep -cE '^  FAIL C')" = 1 ] && ! echo "$x9" | grep -qE "post P[12] " \
   && echo "$x9" | grep -q "checks: 10, failures: 1"; then
  echo "  X9 reason: C10 fails (new chat notices are not marked), and only C10; P1/P2 were not consulted"
  echo "$x9" | grep "FAIL C10" | sed 's/^/    /'
else echo "  X9 reason FAIL: not caught by behaviour"; echo "$x9" | grep -E "C10|post P" | sed 's/^/    /'; status=FAIL; fi
echo "0102 chat notices without text: $status"
[ "$status" = PASS ]
