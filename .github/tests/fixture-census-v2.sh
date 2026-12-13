#!/usr/bin/env bash
# WS1 (13 Dec): reproduction of the 0.8.0 fixture-census discrepancy and qualification of fixture census v2, LOCALLY on
# a scratch database built like staging (every migration, the seed, Supabase's auth.uid()). Never touches staging.
#   PGHOST=127.0.0.1 PGPORT=<trust cluster> PGUSER=postgres SRC=<tree whose migrations and staging suites to use>
#   bash .github/tests/fixture-census-v2.sh
# What staging showed: push_events real rows 17 -> 0 and the deletion_worker fingerprint changed between the census
# before retire (run #354, 12 Dec 18:11 UTC) and the census after remove (#359, 22:04 UTC), while the remove itself
# (#358) passed its in-transaction "every real row unchanged" check. The hypothesis reproduced here: the staging verify
# run #350 (11 Dec 18:58-19:07 UTC) left push marks naming its throwaway accounts; they were 23 h old at the first census
# and the deletion-retry schedule's push_maintenance (0135: marks older than 1 day, sender off) pruned them before the
# second; the same schedule's heartbeat changed deletion_worker.
# Groups: S the reproduction (census v1 shows the staging pattern; census v2 explains it) · K deliberate breakage that
# census v2 must catch (a real row lost outside retention, in a retention table and in an ordinary table, the
# heartbeat row, fixture rows left behind) · V the v2 files.
set -u
SRC=${SRC:-$(cd "$(dirname "$0")/../.." && pwd)}
HERE=$(cd "$(dirname "$0")/../.." && pwd)
C2=$HERE/docs/release/device-fixtures/census-v2
V1=${V1:-$HERE/docs/release/device-fixtures/ws6-13dec/fixture_census_080.sql}
B=fxc2_base; S=fxc2; FAILS=0; n=0
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; for d in $S ${S}_snap ${S}_k; do psql -X -q -d postgres -c "drop database if exists $d" >/dev/null 2>&1; done' EXIT
ok() { n=$((n+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1${3:+ [$3]}"; FAILS=$((FAILS+1)); fi; }
q() { psql -X -At -d "${DBN:-$S}" -c "$1" 2>&1; }
census2() { psql -X -q --csv -d "${DBN:-$S}" -f "$C2/fixture_census_v2_080.sql" > "$1" 2>"$TMP/c.err" && ! grep -q ERROR "$TMP/c.err"; }
census1() { psql -X -q --csv -d "${DBN:-$S}" -f "$V1" > "$1"; }
cmp2() { python3 -I "$C2/compare_census_v2.py" "$@" > "$TMP/cmp.out" 2>&1; local r=$?; sed 's/^/        | /' "$TMP/cmp.out"; return $r; }

# ---- build like staging (as .github/tests/staging-device-fixtures.sh does), once; later groups copy it
if ! psql -X -At -d postgres -c "select 1 from pg_database where datname = '$B'" | grep -q 1; then
  psql -X -q -d postgres -c "create database $B" >/dev/null || exit 2
  DBN=$B; psql -X -q -d $B -v ON_ERROR_STOP=1 -f "$SRC/supabase/tests/supabase_shim.sql" >/dev/null || exit 2
  q "alter table auth.users add column email_confirmed_at timestamptz, add column created_at timestamptz default now(), add column encrypted_password text, add column banned_until timestamptz, add column aud text, add column role text" >/dev/null
  q "create schema staging_meta; create table staging_meta.applied (name text primary key, sha text, applied_at timestamptz default now())" >/dev/null
  for f in "$SRC"/supabase/migrations/*.sql; do
    psql -X -q -d $B -v ON_ERROR_STOP=1 -1 -f "$f" >/dev/null 2>"$TMP/b.err" || { echo "SETUP build failed at $(basename "$f"): $(grep -m1 ERROR "$TMP/b.err")"; psql -X -q -d postgres -c "drop database $B"; exit 2; }
    q "insert into staging_meta.applied (name, sha) values ('$(basename "$f")', 'rehearsal')" >/dev/null
    [ "$(basename "$f" | cut -c1-4)" = 0077 ] && { psql -X -q -d $B -v ON_ERROR_STOP=1 -f "$SRC/supabase/seed.sql" >/dev/null || exit 2; }
  done
  q "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$" >/dev/null
  unset DBN
fi
psql -X -q -d postgres -c "drop database if exists $S" -c "create database $S template $B" >/dev/null || exit 2
[ "$(q "select count(*) from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind in ('r','p')")" = 72 ] \
  || { echo "SETUP: not the 72 public tables of staging"; exit 2; }
q "update app_settings set value = 'refused' where key = 'legacy_booking'" >/dev/null   # S1 done, as on staging

# ---- the real world (rows that must survive): two people, a game with a message, a notice; their marks are young
R1=11111111-2222-4333-8444-555555555555; R2=22222222-3333-4444-8555-666666666666; RG=77777777-8888-4999-8aaa-bbbbbbbbbbbb
# ---- the fixtures: one 0.8.0 fixture account with a game at the real club and a message in it (the game's id is not a
# fixture id: rows naming it, such as its marks and its conversation head, are fixture-owned only transitively)
FA=de00000a-0000-4000-8000-0000000000da; FG=de0000ff-1111-4000-8000-000000000001
q "insert into auth.users (id, phone, email, email_confirmed_at, created_at) values ('$R1', '+96170111222', 'r1@example.test', now(), '2020-01-01'), ('$R2', '+96170333444', 'r2@example.test', now(), '2021-01-01'), ('$FA', '+96170999001', 'fx@example.test', now(), now());
   update profiles set name = 'Real ' || left(id::text, 4), rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app';
   insert into matches (id, sport, organizer_id, start_at, players_needed, club_id) select '$RG', 'padel', '$R1', now() + interval '2 days', 3, id from clubs order by name limit 1;
   insert into match_players (match_id, profile_id) values ('$RG', '$R2');
   insert into match_messages (match_id, profile_id, body) values ('$RG', '$R2', 'real message');
   insert into notifications (profile_id, kind, match_id, actor_id, body) values ('$R1', 'match_message', '$RG', '$R2', 'real notice');
   insert into matches (id, sport, organizer_id, start_at, players_needed, club_id) select '$FG', 'padel', '$FA', now() + interval '3 days', 3, id from clubs order by name limit 1;
   insert into match_messages (match_id, profile_id, body) values ('$FG', '$FA', 'fixture message')" > "$TMP/world.out" 2>&1
grep -q ERROR "$TMP/world.out" && { echo "SETUP: world: $(grep -m1 ERROR "$TMP/world.out")"; exit 2; }
REAL_MARKS=$(q "select count(*) from push_events where coalesce(profile_id::text, '') not like 'de0%' and match_id is distinct from '$FG'")
FX_MARKS=$(q "select count(*) from push_events where profile_id = '$FA' or match_id = '$FG'")
TOP=$(q "select coalesce(max(id), 0) from push_events")

# ---- a staging verify run (#350: staging_smoke + staging_cancel; staging_api needs Supabase's API and is not run here)
URL="postgresql://$PGUSER@${PGHOST:-127.0.0.1}:${PGPORT:-5432}/$S?sslmode=disable"
( cd "$SRC" && DB=$URL bash supabase/tests/staging_smoke.sh > "$TMP/smoke.out" 2>&1; DB=$URL bash supabase/tests/staging_cancel.sh > "$TMP/cancel.out" 2>&1 )
SUITE_MARKS=$(q "select count(*) from push_events where id > $TOP")
SUITE_ORPHANS=$(q "select count(*) from push_events e where e.id > $TOP and (e.profile_id is null or not exists (select 1 from profiles p where p.id = e.profile_id)) and (e.match_id is null or not exists (select 1 from matches m where m.id = e.match_id))")
echo "      world: real marks $REAL_MARKS, fixture marks $FX_MARKS; the two staging suites left $SUITE_MARKS marks ($SUITE_ORPHANS name only deleted accounts or games); suites: $(grep -c '^  ok' "$TMP/smoke.out") + $(grep -c '^  ok' "$TMP/cancel.out") ok, $(grep -c '^  FAIL' "$TMP/smoke.out") + $(grep -c '^  FAIL' "$TMP/cancel.out") failed"
ok "S0 the suites left push marks behind that name only their deleted throwaway accounts or games (what #350 left on staging)" \
  "$([ "$SUITE_MARKS" -ge 1 ] && [ "$SUITE_MARKS" = "$SUITE_ORPHANS" ] && echo 0 || echo 1)" "marks $SUITE_MARKS, orphans $SUITE_ORPHANS"
# the run was 23 h 14 min before the first census on staging; here: 23 h 59 min 40 s, so retention runs out 20 s later
q "update push_events set at = now() - interval '23 hours 59 minutes 40 seconds' where id > $TOP" >/dev/null
q "select record_deletion_worker_run('{\"run\": \"before\"}'::jsonb)" >/dev/null

# ---- census BEFORE (v1 as staging ran it, and v2); a snapshot copy for the breakage group
census1 "$TMP/v1_before.csv"; census2 "$TMP/v2_before.csv"; ok "V1 census v2 runs as one read-only SELECT on the staging-like database" $? "$(head -c 300 "$TMP/c.err")"
psql -X -q -d postgres -c "create database ${S}_snap template $S" >/dev/null 2>&1 || { sleep 1; psql -X -q -d postgres -c "create database ${S}_snap template $S" >/dev/null || exit 2; }
sleep 22
# what happens between the two censuses on staging, in order: the deletion-retry schedule (push_maintenance, then the
# heartbeat), retire (fixture sessions only), remove (fixture rows and the account, one transaction)
between() {
  q "select record_deletion_worker_run(jsonb_build_object('pushRetention', push_maintenance()))" > "$TMP/pm.out"
  q "begin; delete from conversation_heads where match_id = '$FG'; delete from match_messages where match_id = '$FG'; delete from matches where id = '$FG'; delete from push_events where profile_id = '$FA' or match_id = '$FG'; delete from auth.users where id = '$FA'; commit" > "$TMP/rm.out"
}
between
census1 "$TMP/v1_after.csv"; census2 "$TMP/v2_after.csv"
PRUNED=$(q "select count(*) from push_events where id > $TOP")
ok "S1 push_maintenance pruned every mark the suites left (older than 1 day), and nothing younger" \
  "$([ "$PRUNED" = 0 ] && [ "$(q "select count(*) from push_events where id <= $TOP and coalesce(profile_id::text,'') not like 'de0%' and match_id is distinct from '$FG'")" = "$REAL_MARKS" ] && echo 0 || echo 1)" "$(cat "$TMP/pm.out")"
v1pe() { awk -F, '$1=="push_events"{print $2" "$3}' "$1"; }; v1dw() { awk -F, '$1=="deletion_worker"{print $4}' "$1"; }
ok "S2 census v1 shows the staging pattern: push_events real rows $(v1pe "$TMP/v1_before.csv" | cut -d' ' -f2) -> $(v1pe "$TMP/v1_after.csv" | cut -d' ' -f2), deletion_worker fingerprint changed" \
  "$([ "$(v1pe "$TMP/v1_after.csv" | cut -d' ' -f2)" -lt "$(v1pe "$TMP/v1_before.csv" | cut -d' ' -f2)" ] && [ "$(v1dw "$TMP/v1_before.csv")" != "$(v1dw "$TMP/v1_after.csv")" ] && echo 0 || echo 1)"
V1CHANGED=$(join -t, <(tail -n +2 "$TMP/v1_before.csv" | cut -d, -f1,3,4 | sort) <(tail -n +2 "$TMP/v1_after.csv" | cut -d, -f1,3,4 | sort) | awk -F, '$2!=$4||$3!=$5{print $1}' | tr '\n' ' ')
ok "S3 ...and only those two tables differ in real rows under v1 (as on staging: 70 of 72 unchanged)" "$([ "$V1CHANGED" = "deletion_worker push_events " ] && echo 0 || echo 1)" "$V1CHANGED"
cmp2 "$TMP/v2_before.csv" "$TMP/v2_after.csv" --expect-no-fixtures; r=$?
ok "S4 census v2 explains every difference: PASS, the suites' marks reported as expired by retention, deletion_worker equal" \
  "$([ $r = 0 ] && grep -q "^INFO  push_events: $SUITE_MARKS real row(s) expired by retention" "$TMP/cmp.out" && echo 0 || echo 1)"
ok "S5 v2 finds the fixture game's marks and conversation head transitively (they name the game, not a fixture id)" \
  "$([ "$(awk -F, '$1=="T"&&$2=="conversation_heads"{print $4}' "$TMP/v2_before.csv")" = 1 ] && [ "$(awk -F, '$1=="T"&&$2=="push_events"{print $4}' "$TMP/v2_before.csv")" -ge 1 ] && echo 0 || echo 1)"

# ---- K: deliberate breakage, each on a fresh copy of the BEFORE state, after the same 22 s; v2 must FAIL, naming it
kcase() { # name, extra SQL run with the normal "between" steps, expected FAIL text
  psql -X -q -d postgres -c "drop database if exists ${S}_k" -c "create database ${S}_k template ${S}_snap" >/dev/null || exit 2
  DBN=${S}_k; between; [ -n "$2" ] && q "$2" > "$TMP/k.out"; census2 "$TMP/k.csv"; unset DBN
  cmp2 "$TMP/v2_before.csv" "$TMP/k.csv" --expect-no-fixtures; local r=$?
  ok "$1" "$([ $r = 1 ] && grep -q -- "$3" "$TMP/cmp.out" && echo 0 || echo 1)"
}
kcase "K1 one young real push mark deleted (a real row of a retention table, retention not run out): caught" \
  "delete from push_events where id = (select min(id) from push_events where profile_id = '$R1')" "push_events: 1 real row(s) gone before their retention ran out"
kcase "K2 one real notification deleted: caught" "delete from notifications where profile_id = '$R1'" "notifications: real rows changed"
kcase "K3 one real chat message deleted: caught" "delete from match_messages where match_id = '$RG'" "match_messages: real rows changed"
kcase "K4 the heartbeat row deleted: caught (only its schedule columns are ignored)" "delete from deletion_worker" "deletion_worker: real rows changed"
kcase "K5 a real game edited (not deleted): caught" "update matches set players_needed = 2 where id = '$RG'" "matches: real rows changed"
kcase "K6 a real player removed from a real game: caught" "delete from match_players where match_id = '$RG' and profile_id = '$R2'" "match_players: real rows changed"
# K7: the remove leaves a fixture row behind
psql -X -q -d postgres -c "drop database if exists ${S}_k" -c "create database ${S}_k template ${S}_snap" >/dev/null
DBN=${S}_k; q "select record_deletion_worker_run(jsonb_build_object('pushRetention', push_maintenance()))" >/dev/null; census2 "$TMP/k.csv"; unset DBN
cmp2 "$TMP/v2_before.csv" "$TMP/k.csv" --expect-no-fixtures; r=$?
ok "K7 fixture rows left behind (remove not done): caught with --expect-no-fixtures" "$([ $r = 1 ] && grep -q "fixture rows remain after" "$TMP/cmp.out" && echo 0 || echo 1)"
# K8: time is not trusted backwards: an AFTER census taken before the BEFORE one is refused
cmp2 "$TMP/v2_after.csv" "$TMP/v2_before.csv"; r=$?
ok "K8 censuses given in the wrong order: refused" "$([ $r = 1 ] && grep -q "not later than" "$TMP/cmp.out" && echo 0 || echo 1)"
# K9: the 1-day rule is applied at the AFTER census time: a mark 23 h old at a census 30 min later may not vanish
psql -X -q -d postgres -c "drop database if exists ${S}_k" -c "create database ${S}_k template ${S}_snap" >/dev/null
DBN=${S}_k; q "update push_events set at = now() - interval '23 hours' where profile_id = '$R1'" >/dev/null; census2 "$TMP/k0.csv"
q "delete from push_events where profile_id = '$R1'" >/dev/null; sleep 1; census2 "$TMP/k.csv"; unset DBN
cmp2 "$TMP/k0.csv" "$TMP/k.csv"; r=$?
ok "K9 marks 23 h old gone 1 s later (retention not run out): caught" "$([ $r = 1 ] && grep -q "gone before their retention ran out" "$TMP/cmp.out" && echo 0 || echo 1)"

# V4: a real person's report of a fixture message names no fixture id (v1 counts it as real); v2 counts it as
# fixture-owned (transitive) and the comparison lists it, so a cross link is visible before anything is removed
psql -X -q -d postgres -c "drop database if exists ${S}_k" -c "create database ${S}_k template ${S}_snap" >/dev/null
DBN=${S}_k; q "insert into reports (reporter_id, target_kind, message_id, target_key, reason) select '$R1', 'message', id, id, 'other' from match_messages where match_id = '$FG'" >/dev/null
census1 "$TMP/k1.csv"; census2 "$TMP/k.csv"; unset DBN
ok "V4 a real report of a fixture message: transitive in v2, counted as a real row in v1" \
  "$([ "$(awk -F, '$1=="T"&&$2=="reports"{print $4}' "$TMP/k.csv")" = 1 ] && [ "$(awk -F, '$1=="reports"{print $3}' "$TMP/k1.csv")" = 1 ] && echo 0 || echo 1)"

# ---- V: the two v2 files share one body
body() { sed -n '/^-- ---- everything below this line is identical/,$p' "$1" | md5sum; }
ok "V2 the 0.8.0 and 0.9.0 census v2 files differ only in their seed (same body)" "$([ "$(body "$C2/fixture_census_v2_080.sql")" = "$(body "$C2/fixture_census_v2_090.sql")" ] && echo 0 || echo 1)"
ok "V3 neither v2 file writes: no insert, update, delete, create, alter, drop, grant, truncate, call or function definition" \
  "$(grep -iEq '\b(insert|update|delete|create|alter|drop|grant|revoke|truncate|call|do)\b' <(grep -v '^ *--' "$C2/fixture_census_v2_080.sql" "$C2/fixture_census_v2_090.sql") && echo 1 || echo 0)"

echo "$((n-FAILS)) of $n passed"; [ $FAILS = 0 ]
