#!/usr/bin/env bash
# 0102 chat notices without text (H4, Paul's decision of 26 Nov). LOCAL ONLY (scratch databases, never staging/live).
#   PSQL="sudo -u postgres psql" bash supabase/tests/chat_privacy/notice.sh
# 1. scratch database 0001..0101 + seed + the legacy state (fixtures.sql, made with 0074's trigger: notices hold text)
# 2. the preflight passes; the postcheck run BEFORE 0102 must STOP (control)
# 3. 0102; the postcheck passes; tests.sql (rolled back); 0102 again (idempotent); the preflight now STOPs (no second apply)
# 4. 0102's in-transaction guard: a variant that also changes another notice, or a report, is refused and changes nothing
# 5. recovery (supabase/rollback/0102_recovery.sql): chat still works, no notice or row gets text, nothing else changes;
#    0102 applied again returns to normal
# 6. mutants of 0102: each must make the run fail, with the postcheck's exact fingerprints (P1, P2) ignored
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
  if allok "$ctl"; then echo "  control FAILED: the postcheck passed before 0102"; ok=1; else echo "  control: the postcheck before 0102 STOPS (as it must)"; fi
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
  if allok "$(check $PRE)"; then echo "  FAIL: the preflight passes after 0102 (a second apply would not be refused)"; ok=1; else echo "  the preflight STOPS once 0102 is in (a second apply is refused)"; fi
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
  elif [ "$(rows)" = "$before" ] && ! allok "$(check $POST)"; then echo "  ok    $1: refused, nothing changed"
  else echo "  FAIL  $1: refused but something changed"; status=FAIL; fi
  rm -f "$tmp"
}
guard "G1 another kind's notice changes" "update notifications set body = body || '!' where id = (select id from notifications where kind <> 'match_message' order by id limit 1);"
guard "G2 a report's evidence changes" "update reports set snapshot = 'x' where id = (select id from reports where snapshot is not null order by id limit 1);"
guard "G3 a chat notice disappears" "delete from notifications where id = (select id from notifications where kind = 'match_message' order by id limit 1);"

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
if allok "$(check $POST)"; then echo "  R4 FAIL: the postcheck passes during recovery"; status=FAIL; else echo "  R4 the postcheck STOPS while recovery is in place (it is not the normal state)"; fi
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
   and n.body is distinct from" " where false and n.kind = 'match_message'
   and n.body is distinct from"
mut "X2b existing notices not rewritten, guard removed too (the postcheck must stop it)" " where n.kind = 'match_message'
   and n.body is distinct from" " where false and n.kind = 'match_message'
   and n.body is distinct from" "if left_text <> 0 then" "if false then"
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
