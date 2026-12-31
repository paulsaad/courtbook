#!/usr/bin/env bash
# Adversarial rehearsal of the staging release migrations (0103 → 0114) through staging-db.yml's own apply step.
# LOCAL ONLY; never touches staging or live. Needs cand/3dec- or 4dec-integration (#170, #190, #199, #207, #210, #212).
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-migration-adversarial.sh
# Cases: the registry (no 0094–0098, no 0113 on the branch; nothing above 0114); a migration that fails part-way (rolled
# back, nothing recorded, the next run is clean); a connection lost after a payment migration's commit (IS APPLIED);
# unexpected schema state (part of 0105 already present); unexpected payment activation (a non-demo club taking money
# online, a real provider configured mid-sequence); mixed and bypassing inputs; the live phrase on staging.
set -u
cd "$(dirname "$0")/../.."
S=courtbook_wfadv; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
grep -q 'apply <number> payments on staging' .github/workflows/staging-db.yml && grep -q 'outcome could not be determined' .github/workflows/staging-db.yml \
  || { echo "needs #210 and #212 (run on cand/4dec-integration)"; exit 2; }
TMP=$(mktemp -d); trap 'rm -rf "$TMP"; psql -q -d postgres -c "drop database if exists $S" >/dev/null 2>&1' EXIT
REAL=$(command -v psql)
mkdir -p "$TMP/co" "$TMP/bin"; cp -r .github supabase "$TMP/co/"
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open(sys.argv[2] + '/.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1; print(r[0])" "$1" "$2"; }
APPLY="Apply exactly the migrations named"
run() { (cd "$TMP/co" && env PATH="$TMP/bin:$PATH" MIGRATIONS="$1" AUTHORIZE="${2:-}" bash -e -c "$(step "$APPLY" "$TMP/co")") 2>&1; }
P() { "$REAL" -X -q -d $S -v ON_ERROR_STOP=1 "$@"; }
applied() { "$REAL" -At -d $S -c "select coalesce(string_agg(left(name,4), ' ' order by name), '-') from staging_meta.applied where name >= '0103'"; }
fp() { "$REAL" -At -d $S -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
ph() { echo "apply $1 payments on staging"; }

# 0. the registry on this branch
[ -z "$(ls supabase/migrations | grep -E '^(009[4-8]|0113)_')" ]; ok "no retired 0094–0098 and no unused 0113 file on the branch" $?
# 8 Dec: was "nothing numbered above 0114" (the 4 Dec branch). The intent, kept: no migration above 0114 may reach the
# generic apply path unreviewed. Each one must be in the workflow's reviewed list (case $num in …), with its own step.
reviewed=$(grep -oE 'case \$num in [0-9|]+' .github/workflows/staging-db.yml | head -1)
unrev=$(ls supabase/migrations | awk '{ n = substr($0, 1, 4) } n > "0114" { print n }' | while read -r n; do echo "$reviewed" | grep -q "$n" || echo "$n"; done | tr '\n' ' ')
[ -z "$unrev" ]; ok "every migration above 0114 has a reviewed step (none reaches the generic path)${unrev:+: unreviewed $unrev}" $?
[ "$(ls supabase/migrations | grep -cE '^(0103|0104|0105|0106|0107|0108|0109|0110|0111|0112|0114)_')" = 11 ]; ok "exactly one file for each of the 11 release migrations" $?

"$REAL" -q -d postgres -c "drop database if exists $S" -c "create database $S" >/dev/null
P -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
P -c "alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz" >/dev/null
P -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
for f in $(ls supabase/migrations/*.sql | sort); do
  n=$(basename "$f"); [ "${n:0:4}" \< 0103 ] || continue
  { cat "$f"; echo; echo "insert into staging_meta.applied (name) values ('$n');"; } | "$REAL" -q -d $S -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
done
P -f supabase/seed.sql >/dev/null || exit 2
for m in 0103 0104; do out=$(run $m); ok "setup: apply $m" $?; done
base=$(fp)

# 1. inputs: mixed, bypassing, wrong environment's phrase
out=$(run "0105 0111" "$(ph 0105)"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "0105 together with 0111: refused, nothing applied" $?
out=$(run "0105,0099" "$(ph 0105)"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "0105 with an already-applied number: refused, nothing applied" $?
out=$(run "0105" "apply 0105 payments on live"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "a live-worded phrase on staging: refused" $?
out=$(run "0105" " $(ph 0105)"); [ $? != 0 ] && [ "$(fp)" = "$base" ]; ok "the phrase with a leading space: refused (exact match only)" $?
echo "create table rehearsal_bypass (x int);" > "$TMP/co/supabase/migrations/0113_rehearsal_bypass.sql"
out=$(run "0113"); rc=$?; rm -f "$TMP/co/supabase/migrations/0113_rehearsal_bypass.sql"
[ $rc != 0 ] && echo "$out" | grep -q "has no reviewed step" && [ "$(fp)" = "$base" ]; ok "a planted 0113 (unused number) cannot be applied by the generic path" $?

# 2. unexpected schema state: part of 0105 already present (payments.kind)
P -c "alter table payments add column kind text" >/dev/null
out=$(run 0105 "$(ph 0105)"); rc=$?
P -c "alter table payments drop column kind" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "0105 preflight failed: nothing was applied" && [ "$(applied)" = "0103 0104" ]
ok "unexpected schema (payments.kind already there): 0105's preflight refuses, nothing applied" $?

# 3. unexpected payment activation, first guard: the database itself refuses a non-demo club in simulated mode (0070)
P -c "insert into clubs (name, slug, slot_minutes, cancel_cutoff_hours, open_time, close_time, min_booking_minutes, max_booking_minutes, payment_mode) values ('Real Club', 'real-club-adv', 30, 6, '08:00', '23:00', 60, 120, 'at_desk')" >/dev/null
nd=$("$REAL" -At -d $S -c "select id from clubs where slug = 'real-club-adv'")
out=$("$REAL" -X -d $S -c "update clubs set payment_mode = 'simulated' where id = '$nd'" 2>&1); echo "$out" | grep -q clubs_simulated_only_demo
ok "a non-demo club cannot be put in simulated mode at all (constraint 0070)" $?

# 4. a migration that fails part-way (planted error at the end of 0106): rolled back as a whole, not recorded
out=$(run 0105 "$(ph 0105)"); ok "apply 0105" $?
f106=$(basename "$TMP"/co/supabase/migrations/0106_*.sql); cp "$TMP/co/supabase/migrations/$f106" "$TMP/0106.bak"
echo "select 1/0;  -- rehearsal: planted failure after 0106's own statements" >> "$TMP/co/supabase/migrations/$f106"
s105=$(fp)
out=$(run 0106 "$(ph 0106)"); rc=$?
cp "$TMP/0106.bak" "$TMP/co/supabase/migrations/$f106"
[ $rc != 0 ] && echo "$out" | grep -q "0106_.*rolled back (not recorded" && [ "$(applied)" = "0103 0104 0105" ] && [ "$(fp)" = "$s105" ]
ok "0106 failing at its last statement: rolled back as a whole (schema as after 0105), not recorded" $?
out=$(run 0106 "$(ph 0106)"); ok "  … the next approved run applies 0106 normally" $?

# 5. unexpected payment activation mid-sequence: a real provider configured before 0107
"$REAL" -q -d postgres -c "alter database $S set app.payment_provider = 'rehearsal_real'" >/dev/null
s106=$(fp); out=$(run 0107 "$(ph 0107)"); rc=$?
"$REAL" -q -d postgres -c "alter database $S reset app.payment_provider" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "0107 preflight failed" && [ "$(fp)" = "$s106" ]; ok "a real provider configured before 0107: its preflight refuses, nothing applied" $?

# 6. the connection lost after a payment migration's commit: IS APPLIED, never "rolled back"; a re-run is refused
cat > "$TMP/bin/psql" <<SH
#!/usr/bin/env bash
case " \$* " in *" -1 "*) "$REAL" "\$@"; rc=\$?; [ \$rc = 0 ] && { echo "psql: server closed the connection unexpectedly (rehearsal)" >&2; exit 2; }; exit \$rc ;; esac
exec "$REAL" "\$@"
SH
chmod +x "$TMP/bin/psql"
out=$(run 0107 "$(ph 0107)"); rc=$?; rm -f "$TMP/bin/psql"
[ $rc != 0 ] && echo "$out" | grep -q "0107_.* IS APPLIED" && ! echo "$out" | grep -q "rolled back" && [ "$(applied)" = "0103 0104 0105 0106 0107" ]
ok "connection lost after 0107's commit: reported IS APPLIED (recorded)" $?
out=$(run 0107 "$(ph 0107)"); [ $? != 0 ] && echo "$out" | grep -q "already applied"; ok "  … a re-run is refused as already applied" $?
out=$(bash .github/scripts/run-check.sh "$DB" supabase/live/m12_3_0107_postcheck.sql all 2>&1); ok "  … and 0107's postcheck, run on its own, passes" $?

# 7. unexpected payment activation mid-sequence: a non-demo club switched to fee online before 0108
P -c "update clubs set payment_mode = 'fee_online' where id = '$nd'" >/dev/null
s107=$(fp); out=$(run 0108 "$(ph 0108)"); rc=$?
P -c "update clubs set payment_mode = 'at_desk' where id = '$nd'" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "0108 preflight failed" && [ "$(fp)" = "$s107" ]; ok "a non-demo club taking fees online before 0108: its preflight refuses, nothing applied" $?

# 8. the rest of the sequence still goes through, in order
for m in 0108 0109 0110; do out=$(run $m "$(ph $m)"); ok "apply $m" $?; done
# the agreed rollout order (review of #207/#210, 4 Dec): 0114 only after 0111 and 0112; 0112 only after 0111
s110=$(fp); out=$(run 0114 "$(ph 0114)"); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "needs 0111 0112 first" && [ "$(fp)" = "$s110" ]; ok "0114 before 0111 and 0112: refused by the agreed order, nothing applied" $?
out=$(run 0112 "apply 0112 apple token storage on staging"); rc=$?
[ $rc != 0 ] && echo "$out" | grep -q "needs 0111 first" && [ "$(fp)" = "$s110" ]; ok "0112 before 0111: refused by the agreed order, nothing applied" $?
# a later step recorded on the database (as if applied out of band): the earlier one is refused as out of order
P -c "insert into staging_meta.applied (name) values ('0112_planted_rehearsal.sql')" >/dev/null
out=$(run 0111 "apply 0111 photo pre-approval on staging"); rc=$?
P -c "delete from staging_meta.applied where name = '0112_planted_rehearsal.sql'" >/dev/null
[ $rc != 0 ] && echo "$out" | grep -q "out of order: a later step ( 0112) is already recorded" && [ "$(fp)" = "$s110" ]; ok "a later step already recorded: the earlier one is refused as out of order" $?
P -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
out=$(run 0111 "apply 0111 photo pre-approval on staging"); ok "apply 0111 (held)" $?
out=$(run 0112 "apply 0112 apple token storage on staging"); ok "apply 0112" $?
out=$(run 0114 "$(ph 0114)"); ok "apply 0114, last" $?
[ "$(applied)" = "0103 0104 0105 0106 0107 0108 0109 0110 0111 0112 0114" ]; ok "recorded exactly, in the agreed order: 0103 0104 0105 … 0110 0111 0112 0114" $?

echo; [ $FAILS = 0 ] && echo "STAGING MIGRATION ADVERSARIAL REHEARSAL: PASS" || echo "STAGING MIGRATION ADVERSARIAL REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
