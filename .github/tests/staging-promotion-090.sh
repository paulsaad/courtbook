#!/usr/bin/env bash
# WS1 (13 Dec): rehearses the 0.9.0 promotion on staging through staging-db.yml's OWN apply step (read from the YAML),
# one approved run per file, 0136 → 0149, from a database built like staging today (0135 recorded, seed, S1 doors
# closed, push off, 0.8.0-era data), with interruptions, refusals and partial stops. LOCAL ONLY: a disposable cluster
# (port 5433, trust on 127.0.0.1 only, its own directory) under libfaketime at an ordinary afternoon in Beirut, so the
# 0.8.0 checks that need the club's hours around "now" (staging_smoke.sh S4) run at every stage. Never staging or live.
#   bash .github/tests/staging-promotion-090.sh            (from a checkout of prep/090-readiness or later)
#   FAKETIME_LIB=/path/libfaketime.so.1 AT='2026-12-14 13:00:00' (UTC) to change the instant
#
# What a promoted tree is: a scratch worktree of HEAD where supabase/tools/promotion/promote_090.sh promote has run
# (nothing is committed; the worktree is removed at the end).
#
# Cases (each a numbered line, ok or FAIL):
#   P0  the promoted tree verifies (promote_090.sh verify) and the release-set guard passes on it
#   G1  0136's preflight STOPs while an 0.8.0 device fixture account exists; nothing applied
#   G2  two numbers in one run: refused; G3 a skipped number (0138 before 0137): refused; G4 a wrong phrase: refused
#   G5  a file that is not byte for byte the manifest's: refused before its preflight
#   A<n> apply <n> with its phrase: preflight ok, applied, postcheck ok, recorded; then at that stage the 0.8.0 checks
#       (staging_smoke.sh and staging_cancel.sh, the workflow's own 'smoke' and 'cancel') pass in full, S4 included
#   I1  0139 cut in the middle of its transaction (proxy before-commit): reported rolled back, not recorded, schema
#       unchanged; the re-run applies it
#   I2  0146 answer lost after its COMMIT (proxy after-commit): reported IS APPLIED, recorded; a re-run is refused
#       (already applied) and changes nothing
#   I3  0149 against an unreviewed client function (drift planted on the target): the file refuses as a whole, stage
#       stays 0148, nothing recorded; with the drift removed it applies
#   X1–X12 (WS5, 13 Dec night): wrong start stage, an unreviewed number, a duplicate, a rename, a missing file, an
#       inexact phrase, another environment's phrase, a consistently edited file+manifest (documented limit), the first
#       gate (live / no ref), a replayed phrase, two simultaneous runs; X13 observation: drift the per-step checks miss
#   W0–W8 (15 Dec, review of #492/#493): the WHOLE workflow (both jobs, every step in the YAML's order and conditions;
#       workflow-run.py) with the staging secret in its real form and real verified TLS to this cluster: W1 'check' as
#       before; W2/W3 a wrong endpoint, project or sslmode: 0 connections, nothing written; W4 weaker TLS settings or a
#       host address in the environment: 0 connections; W5 the CA missing or another CA: 0 connections; W6 an
#       untrusted or mismatched server certificate: the handshake fails, nothing written; W7 a missing or invalid 0136
#       backup proof: nothing written (with a control: the order before the review writes); W8 (as A0136) 0136 applied
#       through the whole workflow
#   Z1  the end schema equals a straight build of the promoted tree (read-only fingerprint)
#   Z2  the money already on staging (bookings and payments) is unchanged by the 14 files, apart from the two
#       documented backfills (0137 cancelled_cause, 0141 customer_removed_at), which are checked to be exactly those
set -u
cd "$(dirname "$0")/../.."
ROOT=$PWD; FAILS=0; N=0
LIB=${FAKETIME_LIB:-/usr/lib/x86_64-linux-gnu/faketime/libfaketime.so.1}
AT=${AT:-2026-12-14 13:00:00}
[ -r "$LIB" ] || { echo "SKIP: libfaketime not found ($LIB)"; exit 3; }
PGBIN=$(ls -d /usr/lib/postgresql/*/bin | sort -V | tail -1)
D=$(mktemp -d /tmp/promo090.XXXX); sudo chown postgres "$D"; sudo chmod 777 "$D"; W=$D/tree; PORT=5433
LOGS=${LOGS:-/tmp/promo090-logs}; rm -rf "$LOGS"; mkdir -p "$LOGS"
# the 0.8.0 verification suites run at every stage: the workflow's smoke and cancel AFTER S1 (the doors closed), i.e. as
# #430 makes them (book through booking_quote -> reserve_quoted; the doors checked explicitly). On int (e7209cba) they
# still book through the closed doors (run #349's failure), so they are taken from VERIFY_REF.
VERIFY_REF=${VERIFY_REF:-80d9feb140d1119f97a66bd283d272a8acb43d5b}
ok() { N=$((N+1)); if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
stop() { sudo -u postgres "$PGBIN/pg_ctl" -D $D/data -m fast -w stop >/dev/null 2>&1 || true; }
cleanup() { [ -n "${PROXY:-}" ] && kill $PROXY 2>/dev/null; [ -n "${API:-}" ] && kill $API 2>/dev/null; stop; git -C "$ROOT" worktree remove --force "$W" >/dev/null 2>&1; git -C "$ROOT" worktree remove --force "$D/verify" >/dev/null 2>&1; sudo rm -rf "$D"; }
trap cleanup EXIT

# --- the promoted tree
git worktree add -q --detach "$W" HEAD || exit 2
git worktree add -q --detach "$D/verify" "$VERIFY_REF" || { echo "SETUP: $VERIFY_REF not available (git fetch)"; exit 2; }
cd "$W"; bash supabase/tools/promotion/promote_090.sh promote >/dev/null || { echo "SETUP: promote failed"; exit 2; }
out=$(bash supabase/tools/promotion/promote_090.sh verify 2>&1) && out2=$(bash supabase/tests/candidate/release_set.sh 2>&1)
ok "P0 the promoted tree verifies (14 files byte for byte, 0136–0149, workflow steps, checks) and RELEASE SET passes" $?
# the promotion commit (as the reviewed, frozen promotion PR would be): expected_sha pins every 0.9.0 apply to it
UNPROMOTED=$(git rev-parse HEAD)
git -c user.name=rehearsal -c user.email=rehearsal@example.test commit -qam "rehearsal: promoted 0136-0149" >/dev/null && git add -A && git -c user.name=rehearsal -c user.email=rehearsal@example.test commit -qm "rehearsal: promoted (new files)" >/dev/null 2>&1
REVIEWED=$(git rev-parse HEAD); [ -z "$(git status --porcelain)" ]
ok "P1 the promoted tree is one clean commit ($REVIEWED), the pin for every apply below" $?

# --- the disposable cluster at an ordinary afternoon (faketime: the clock starts at AT and runs)
sudo -u postgres "$PGBIN/initdb" -D $D/data -A trust -U postgres >/dev/null || exit 2
# W cases (15 Dec): the whole workflow's connections are real verified TLS to this cluster. A test CA issues the server a
# certificate for the name "localhost" only (a rogue CA for W6); log_connections counts what reaches the server;
# autovacuum is off so that "no transaction id was assigned" means exactly "nothing was written".
mkdir -p $D/tls; q() { openssl "$@" >/dev/null 2>&1 || { echo "SETUP: openssl $*"; exit 2; }; }
for ca in ca rogue; do q req -x509 -newkey rsa:2048 -nodes -keyout $D/tls/$ca.key -out $D/tls/$ca.crt -days 2 -subj "/CN=rehearsal $ca CA" \
  -addext "basicConstraints=critical,CA:TRUE" -addext "keyUsage=critical,keyCertSign,cRLSign"; done
q req -newkey rsa:2048 -nodes -keyout $D/tls/server.key -out $D/tls/server.csr -subj "/CN=localhost"
printf 'subjectAltName=DNS:localhost\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n' > $D/tls/ext
q x509 -req -in $D/tls/server.csr -CA $D/tls/ca.crt -CAkey $D/tls/ca.key -CAcreateserial -out $D/tls/server.crt -days 1 -extfile $D/tls/ext
sudo chown postgres $D/tls/server.key $D/tls/server.crt; sudo chmod 600 $D/tls/server.key
sudo -u postgres env LD_PRELOAD="$LIB" FAKETIME="@$AT" TZ=UTC "$PGBIN/pg_ctl" -D $D/data \
  -o "-p $PORT -k $D -c listen_addresses=127.0.0.1 -c ssl=on -c ssl_cert_file=$D/tls/server.crt -c ssl_key_file=$D/tls/server.key -c log_connections=on -c autovacuum=off" \
  -l $D/log -w start >/dev/null || { cat $D/log; exit 2; }
S=promo090; R=promo090_ref
export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres PGSSLMODE=disable
export DB="postgresql://postgres@127.0.0.1:$PORT/$S?sslmode=disable" REF=localrehearsal GITHUB_SHA=0000000rehearsal
echo "cluster clock: $(psql -At -d postgres -c "select to_char(now() at time zone 'Asia/Beirut', 'Dy YYYY-MM-DD HH24:MI') || ' Beirut'")"
AUTHCOLS="alter table auth.users add column if not exists email text, add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz, add column if not exists aud text, add column if not exists role text"
build() {  # <db> <record yes|no> [last]: every numbered migration of the promoted tree up to [last] (default 0135)
  psql -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null || exit 2
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null 2>&1 || exit 2
  psql -q -d "$1" -v ON_ERROR_STOP=1 -c "$AUTHCOLS" >/dev/null || exit 2
  psql -q -d "$1" -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
  for f in $(ls supabase/migrations/*.sql | sort); do
    n=$(basename "$f"); [ "${n:0:4}" \> "${3:-0135}" ] && continue
    { cat "$f"; echo; [ "$2" = yes ] && echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d "$1" -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
  done
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
}
build $S yes
# staging as it is today: S1 done (doors closed), the demo club at the desk, push off, 0.8.0-era data: a member with the
# old role 'staff', a player's confirmed and cancelled bookings, a guest booking of a former player, a game.
P1=7a0e0001-0000-4000-8000-000000000001; P2=7a0e0001-0000-4000-8000-000000000002; ST=7a0e0001-0000-4000-8000-0000000000aa
psql -q -d $S -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "SETUP: data"; exit 2; }
update app_settings set value = 'refused' where key = 'legacy_booking';
update clubs set payment_mode = 'at_desk' where slug = 'batroun';
insert into auth.users (id, email, email_confirmed_at) values ('$P1', 'promo.p1@example.test', now()), ('$P2', 'promo.p2@example.test', now()), ('$ST', 'promo.staff@example.test', now());
update profiles set name = 'Promo Player', rules_accepted_at = now(), age_confirmed_at = now(), age_confirmed_via = 'app' where id in ('$P1', '$P2', '$ST');
insert into club_staff (club_id, profile_id, role) select id, '$ST', 'staff' from clubs where slug = 'batroun';
with k as (select id, club_id from courts where club_id = (select id from clubs where slug = 'batroun') order by sort limit 1)
insert into bookings (club_id, court_id, player_id, created_by, status, source, start_at, end_at, price_usd, fee_usd, cancelled_at, guest_name)
select club_id, id, p, p, s::booking_status, 'app', ((((now() at time zone 'Asia/Beirut')::date + d) + time '19:00') at time zone 'Asia/Beirut'),
       ((((now() at time zone 'Asia/Beirut')::date + d) + time '20:00') at time zone 'Asia/Beirut'), 30, 0, case when s = 'cancelled' then now() end, g
  from k, (values ('$P1'::uuid, 'confirmed', 3, null::text), ('$P1'::uuid, 'cancelled', 4, null), (null::uuid, 'confirmed', 5, 'Former player')) v(p, s, d, g);
SQL
psql -q -d $S -c "insert into auth.users (id, email, email_confirmed_at) values ('de00000a-0000-4000-8000-0000000000da', 'device.alpha@courtbook.test', now())" >/dev/null
money() { psql -At -d $S -c "select (select count(*) || ' payments ' || coalesce(md5(string_agg(id || status::text || provider || total_usd, ';' order by id)), '-') from payments)
  || ' | ' || (select count(*) || ' bookings ' || coalesce(md5(string_agg(id || status::text || coalesce(price_usd, 0) || coalesce(fee_usd, 0) || start_at || end_at || court_id || coalesce(player_id::text, '-'), ';' order by id)), '-') from bookings where coalesce(created_by::text, '') !~ '^5a0e')"; }
money0=$(money)
echo "start: 0001–0135 recorded + seed, S1 closed, push off; $money0"

step() { python3 -c "import sys,yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1"; }
APPLY_SRC=$(step "Apply exactly the migrations named")
# The endpoint and TLS gates are the job's first steps, not part of this step: the G cases below run the apply step alone
# against this cluster's plain address; the W cases run the WHOLE workflow (both jobs, every step in order) through
# the staging address form, verified TLS and the real gates.
# The placement job's backup proof (staging-backup-proof.py, tested on its own) is represented by its three outputs:
# a verified backup started just after the last migration, unless BOK/BCREATED say otherwise (case G6).
run_apply() { (env MIGRATIONS="$1" AUTHORIZE="$2" EXPECTED_SHA="${PIN-$REVIEWED}" BACKUP_OK="${BOK-true}" BACKUP_LINE="rehearsal backup" \
  BACKUP_CREATED="${BCREATED-$(bstart)}" BACKUP_STAGE="${BSTAGE-$(bstage)}" bash -e -c "$APPLY_SRC") 2>&1; }
# the stage db-backup.yml records ('<n>|<last file>'), read the same way as the apply step reads staging's
bstage() { psql -At -d $S -c "select count(*) || '|' || coalesce(max(name), 'none') from staging_meta.applied where name ~ '^[0-9]{4}_[a-z0-9_]+[.]sql\$'"; }
# a backup that started just after the last recorded migration (database clock: the cluster runs under libfaketime)
bstart() { psql -At -d $S -c "select to_char((max(applied_at) + interval '1 second') at time zone 'UTC', 'YYYY-MM-DD\"T\"HH24:MI:SS\"Z\"') from staging_meta.applied"; }
phrase() { local f; f=$(ls supabase/migrations/${1}_*.sql); f=$(basename "$f" .sql); echo "apply $1 ${f:5} on staging" | sed 's/_/ /g'; }
recorded() { psql -At -d $S -c "select count(*) from staging_meta.applied where name like '${1}\_%'"; }
fp() { psql -At -d "$1" -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep -m1 '^schema ' | cut -d' ' -f2; }
compat() {  # the 0.8.0 checks at this stage: the workflow's own smoke and cancel suites, in full
  local o1 o2; o1=$(cd "$D/verify" && DB="$DB" bash supabase/tests/staging_smoke.sh 2>&1); o2=$(cd "$D/verify" && DB="$DB" bash supabase/tests/staging_cancel.sh 2>&1)
  echo "$o1" > "$LOGS/smoke-$1.txt"; echo "$o2" > "$LOGS/cancel-$1.txt"
  echo "     smoke $(echo "$o1" | sed -n 's/^checks: \([0-9]*\), failures: \([0-9]*\)/\1 checks, \2 failures/p' | tail -1); cancel $(echo "$o2" | sed -n 's/^checks: \([0-9]*\), failures: \([0-9]*\)/\1 checks, \2 failures/p' | tail -1)"
  echo "$o1" | grep -q "STAGING SMOKE OK" && ! echo "$o1" | grep -q "FAIL" && echo "$o2" | grep -q "STAGING CANCEL OK" && ! echo "$o2" | grep -q "FAIL" && return 0
  echo "$o1" | grep -E "FAIL" | head -5; echo "$o2" | grep -E "FAIL" | head -5; return 1
}
compat 0135; ok "C0135 the 0.8.0 checks (smoke incl. S4, cancel) pass at 0135, before anything" $?

# --- refusals before anything is applied
out=$(run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "no 0.8.0 device fixture account.*STOP\|STOP.*no 0.8.0 device fixture" && [ "$(recorded 0136)" = 0 ]
ok "G1 0136's preflight STOPs while an 0.8.0 device fixture account exists; nothing applied" $?
psql -q -d $S -c "delete from auth.users where id = 'de00000a-0000-4000-8000-0000000000da'" >/dev/null
out=$(run_apply "0136 0137" "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "one at a time" && [ "$(recorded 0136)" = 0 ]
ok "G2 two numbers in one run: refused, nothing applied" $?
out=$(run_apply 0136 "apply 0136 on staging"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(recorded 0136)" = 0 ]
ok "G4 a wrong phrase: refused, nothing applied" $?
cp supabase/migrations/0136_club_roles.sql $D/keep136; echo "-- one extra byte" >> supabase/migrations/0136_club_roles.sql
out=$(run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "differs from the reviewed manifest" && [ "$(recorded 0136)" = 0 ]
ok "G5 a file that is not byte for byte the manifest's: refused before its preflight" $?
cp $D/keep136 supabase/migrations/0136_club_roles.sql
out=$(BOK=false run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "0136 needs a verified staging backup" && [ "$(recorded 0136)" = 0 ]
ok "G6a 0136 without a verified staging backup: refused before its preflight, nothing applied" $?
out=$(BCREATED=2000-01-01T00:00:00Z run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "applied after the backup started" && [ "$(recorded 0136)" = 0 ]
ok "G6b 0136 with a backup older than the last applied migration: refused, nothing applied" $?
out=$(BSTAGE="134|0134_lock_order_fixes.sql" run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "is not staging's stage now" && [ "$(recorded 0136)" = 0 ]
ok "G6c 0136 with a backup recorded at another migration stage: refused, nothing applied" $?
out=$(BSTAGE="" run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "stage (not recorded)" && [ "$(recorded 0136)" = 0 ]
ok "G6d 0136 with a backup that recorded no stage (older backup workflow): refused, nothing applied" $?
# pinned to the reviewed commit (review of #458/#459): no pin, a pin to another commit, and a later commit that changes
# the file AND the manifest together (consistent, so the byte check alone would pass) are all refused
out=$(PIN= run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "needs expected_sha" && [ "$(recorded 0136)" = 0 ]
ok "G6 no expected_sha: refused, nothing applied" $?
out=$(PIN=$UNPROMOTED run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "differ from the reviewed commit" && [ "$(recorded 0136)" = 0 ]
ok "G7 expected_sha = a commit that is not the promotion: refused, nothing applied" $?
echo "-- an unreviewed change" >> supabase/migrations/0136_club_roles.sql
python3 - <<'PYM'
import json, hashlib
p = 'docs/club/090/backend-manifest-090.json'; m = json.load(open(p))
for f in m['files']:
    if f['migration'].endswith('0136_club_roles.sql'): f['sha256'] = hashlib.sha256(open(f['migration'], 'rb').read()).hexdigest()
json.dump(m, open(p, 'w'), indent=2)
PYM
git -c user.name=rehearsal -c user.email=rehearsal@example.test commit -qam "rehearsal: file and manifest changed together" >/dev/null
out=$(run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "differ from the reviewed commit" && [ "$(recorded 0136)" = 0 ]
ok "G8 file and manifest changed together in a later commit (the byte check alone passes): refused by the pin, nothing applied" $?
git reset -q --hard "$REVIEWED"
# --- WS5 (13 Dec night): second adversarial campaign against the mechanism (each: refused, nothing recorded, schema
# unchanged; or, where it is not refused, what does catch it is stated)
fp0=$(fp $S)
unchanged() { [ "$(recorded "$1")" = 0 ] && [ "$(fp $S)" = "$fp0" ]; }
psql -q -d $S -c "delete from staging_meta.applied where name = '0135_push_token_possession.sql'" >/dev/null
out=$(run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0135 applied first" && unchanged 0136
ok "X1 wrong start stage (0135 not recorded): 0136 refused, nothing recorded, schema unchanged" $?
psql -q -d $S -c "insert into staging_meta.applied (name) values ('0135_push_token_possession.sql')" >/dev/null
printf 'create table public.zz_x2 (id int);\n' > supabase/migrations/0150_zz_unreviewed.sql
out=$(run_apply 0150 "apply 0150 zz unreviewed on staging"); [ $? != 0 ] && echo "$out" | grep -q "no reviewed step" && unchanged 0150
ok "X2 a number beyond the reviewed set (0150, planted in the folder): refused, nothing recorded" $?
rm supabase/migrations/0150_zz_unreviewed.sql
cp supabase/migrations/0136_club_roles.sql supabase/migrations/0136_club_roles_copy.sql
out=$(run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "more than one file with this number" && unchanged 0136
ok "X3 two files numbered 0136 (a duplicate): refused, nothing recorded" $?
rm supabase/migrations/0136_club_roles_copy.sql
git mv -q supabase/migrations/0136_club_roles.sql supabase/migrations/0136_club_roles_renamed.sql 2>/dev/null || mv supabase/migrations/0136_club_roles.sql supabase/migrations/0136_club_roles_renamed.sql
out=$(run_apply 0136 "apply 0136 club roles renamed on staging"); [ $? != 0 ] && echo "$out" | grep -q "is not in docs/club/090/backend-manifest-090.json" && unchanged 0136
ok "X4 the right bytes under another name: refused (not the manifest's file), nothing recorded" $?
mv supabase/migrations/0136_club_roles_renamed.sql supabase/migrations/0136_club_roles.sql
mv supabase/migrations/0137_club_money.sql $D/keep137
out=$(run_apply 0137 "apply 0137 club money on staging"); [ $? != 0 ] && echo "$out" | grep -q "no such file" && unchanged 0137
ok "X5 a missing file (0137 absent from the folder): refused, nothing recorded" $?
mv $D/keep137 supabase/migrations/0137_club_money.sql
out=$(run_apply 0136 "$(phrase 0136) "); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && unchanged 0136
ok "X6 the right phrase with a trailing space: refused (exact match only)" $?
out=$(run_apply 0136 "$(phrase 0136 | sed 's/staging/live/')"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && unchanged 0136
ok "X7 the phrase naming another environment ('… on live'): refused" $?
# X8: a consistently edited pair (file AND manifest changed together on a branch): the byte check cannot tell; what
# stops it is the run's commit (the environment approval shows it; only the reviewed final commit may be approved)
# and the environment's branch policy. Demonstrated on a throwaway copy, never on the rehearsal database.
psql -q -d postgres -c "create database ${S}_x8 template $S" >/dev/null 2>&1
cp supabase/migrations/0136_club_roles.sql $D/keep136b; cp docs/club/090/backend-manifest-090.json $D/keepman
printf '\ncreate table public.zz_x8_rogue (id int);\n' >> supabase/migrations/0136_club_roles.sql
python3 - "$(sha256sum supabase/migrations/0136_club_roles.sql | cut -d' ' -f1)" <<'PY'
import json, sys
p = 'docs/club/090/backend-manifest-090.json'; m = json.load(open(p))
for f in m['files']:
    if f['migration'].endswith('/0136_club_roles.sql'): f['sha256'] = sys.argv[1]
json.dump(m, open(p, 'w'), indent=2)
PY
out=$(DB="postgresql://postgres@127.0.0.1:$PORT/${S}_x8?sslmode=disable" run_apply 0136 "$(phrase 0136)"); rc=$?
x8=$(psql -At -d ${S}_x8 -c "select to_regclass('public.zz_x8_rogue') is not null")
# 13 Dec (review of #458/#459): the limit X8 documented is closed by the pin to the reviewed commit (G6–G8): the
# edited pair in the working tree differs from its commit and from the reviewed one, so the apply refuses before its
# preflight and nothing is written. (Before the pin this run applied the rogue table: rc 0 and x8 = t.)
[ $rc != 0 ] && echo "$out" | grep -q "differ from" && [ "$x8" = f ]; ok "X8 file and manifest edited together (the byte check alone passes): refused by the pin to the reviewed commit, nothing written" $?
cp $D/keep136b supabase/migrations/0136_club_roles.sql; cp $D/keepman docs/club/090/backend-manifest-090.json
psql -q -d postgres -c "drop database ${S}_x8" >/dev/null 2>&1
[ "$(fp $S)" = "$fp0" ] && bash supabase/tools/promotion/promote_090.sh verify >/dev/null 2>&1
ok "X9 after X1–X8 the rehearsal database and the promoted tree are exactly as before (fingerprint, verify)" $?
# X10: the workflow's first gate, read from the YAML: a live address, or no project ref, is refused before any query
gate=$(python3 -c "import yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); print([s['run'] for s in w['jobs']['staging']['steps'] if s.get('name')=='Refuse anything but staging'][0])")
o1=$(DB="postgresql://postgres.lgujfbwunokobjxlvpuf:x@aws-0-eu-central-1.pooler.supabase.com:5432/postgres" LIVE_REF=lgujfbwunokobjxlvpuf GITHUB_ENV=/dev/null bash -c "$gate" 2>&1); r1=$?
o2=$(DB="postgresql://postgres:x@db.example.test:5432/postgres" LIVE_REF=lgujfbwunokobjxlvpuf GITHUB_ENV=/dev/null bash -c "$gate" 2>&1); r2=$?
[ $r1 != 0 ] && echo "$o1" | grep -q "LIVE project" && [ $r2 != 0 ] && echo "$o2" | grep -q "Could not read a project ref"
ok "X10 the first gate: the live project's address refused, an address without a project ref refused" $?

# --- W (15 Dec, review of #492/#493, F1 and F2): the WHOLE staging-db.yml run, both jobs, every step in the YAML's order
# and under its own conditions (.github/tests/workflow-run.py), with the staging secret in its real form. Every psql the
# job starts goes through a recording wrapper that sends it to this cluster as localhost over real verified TLS: it
# keeps the job's own PGSSLMODE and substitutes only the address and the trust root (the test CA, which issued the
# server's certificate; the reviewed Supabase CA cannot). The placement job's real proof step reads a local stand-in of
# the GitHub API (fake-backup-api.py). Measured for each run: psql processes started by the job (the wrapper's log),
# TLS connections that reached the server (its connection log), and transaction ids assigned (none = nothing written).
REMOTE="postgresql://postgres.pwznauyioqykdwodwpvx:rehearsal-pw@aws-0-eu-central-1.pooler.supabase.com:5432/postgres"
REALPSQL=$(command -v psql); mkdir -p $D/bin
cat > $D/bin/psql <<PSQ
#!/usr/bin/env bash
# rehearsal wrapper: record how the job asked to connect, then connect to the rehearsal cluster as localhost
seen=no; a=()
for x in "\$@"; do if [ "\$x" = "\$SHIM_REMOTE" ]; then seen=yes; a+=("\$SHIM_LOCAL"); else a+=("\$x"); fi; done
echo "\${PGSSLMODE:-unset}|\${PGSSLROOTCERT:-unset}|\$seen" >> "\$SHIM_LOG"
[ \$seen = yes ] || { echo "rehearsal wrapper: psql without the job's database address" >&2; exit 97; }
PGSSLROOTCERT="\$SHIM_TRUST" exec "$REALPSQL" "\${a[@]}"
PSQ
chmod +x $D/bin/psql
RUN_SHA=4f1c2d3e4b5a69788796a5b4c3d2e1f00112233445566778899aabbccddeeff0
scenario() {  # [field=value]...: the backup run as the GitHub API shows it (a good one unless changed)
  python3 - "$REVIEWED" "$(bstage | sed 's/|/ applied, last /')" "$RUN_SHA" "$@" > $D/scenario.json <<'PYS'
import datetime, json, subprocess, sys
head, stage, sha = sys.argv[1:4]
ch = dict(a.split("=", 1) for a in sys.argv[4:])
now = datetime.datetime.now(datetime.timezone.utc)
name = "courtbook-staging-" + now.strftime("%Y%m%d-%H%M")
tree = [{"path": l.split("\t")[1], "mode": l.split()[0], "type": l.split()[1], "sha": l.split()[2]}
        for l in subprocess.check_output(["git", "ls-tree", "-r", head], text=True).splitlines()]
if "changed" in ch:   # one implementation file differs at the run's commit
    for e in tree:
        if e["path"] == ch["changed"]: e["sha"] = "e" * 40
log = "\n".join([
    "2026-12-15T08:00:00.0000000Z Backing up: staging (project pwznauyioqykdwodwpvx, aws-0-eu-central-1.pooler.supabase.com:5432, certificate and host name verified)",
    "2026-12-15T08:00:01.0000000Z source TLS (verify-full): SSL connection (protocol: TLSv1.3",
    f"2026-12-15T08:00:02.0000000Z source stage: {ch.get('stage', stage)}",
    "2026-12-15T08:00:03.0000000Z RESTORE VERIFIED: every row count, data hash (public tables, accounts, storage records), security setting and schema fingerprint matches",
    "2026-12-15T08:00:04.0000000Z encrypted file opens with the passphrase and holds: backup/ backup/counts.txt backup/data.sql backup/roles.sql backup/schema.sql backup/security.sql ",
    f"2026-12-15T08:00:05.0000000Z Kept: {name}.tar.gpg  sha256 {sha}", ""])
age = float(ch.get("age_h", "1"))
json.dump({"repo": "o/r", "run_id": "4242", "token": "rehearsal-token", "log": log,
           "run": {"id": 4242, "path": ".github/workflows/db-backup.yml", "event": "workflow_dispatch", "head_sha": head,
                   "head_branch": "any/branch", "status": "completed", "conclusion": "success",
                   "created_at": (now - datetime.timedelta(hours=age)).strftime("%Y-%m-%dT%H:%M:%SZ")},
           "artifacts": [{"name": name, "expired": False, "expires_at": "2027-01-14T00:00:00Z"}],
           "tree": {"sha": head, "url": "", "truncated": False, "tree": tree}}, sys.stdout)
PYS
}
scenario
python3 -I .github/tests/fake-backup-api.py $D/scenario.json > $D/api.log 2>&1 & API=$!
for i in $(seq 1 50); do APORT=$(sed -n 's/^port //p' $D/api.log | head -1); [ -n "$APORT" ] && break; sleep 0.1; done
xid() { psql -At -d $S -c "select txid_snapshot_xmax(txid_current_snapshot())"; }
tlsconns() { grep -c "connection authorized: .*SSL enabled" $D/log; }
# wf <label> [workflow file] -- [runner options]: runs the whole workflow; sets WRC, WCONN (psql started), WTLS (TLS
# connections that reached the server), WXID (transaction ids assigned), WOUT (output), WREP (report)
RUNID=49600000000; RUNNO=400; mkdir -p $D/artifacts
wf() {
  local label=$1 file=$2; shift 3
  RUNID=$((RUNID + 7)); RUNNO=$((RUNNO + 1)); WRUNID=$RUNID; WRUNNO=$RUNNO   # an API run ID and a run number never coincide
  : > $D/shim.log; local x0 t0; x0=$(xid); t0=$(tlsconns)
  WOUT=$(env -i HOME=$D LANG=C.UTF-8 python3 "$ROOT/.github/tests/workflow-run.py" "$file" --report $D/wf.json \
    --env PATH="$D/bin:/usr/local/bin:/usr/bin:/bin" --env GITHUB_API_URL="http://127.0.0.1:$APORT" \
    --env SHIM_REMOTE="$REMOTE" --env SHIM_LOCAL="postgresql://postgres@localhost:$PORT/$S" --env SHIM_LOG=$D/shim.log \
    --env SHIM_TRUST="${TRUST-$D/tls/ca.crt}" --github sha="$REVIEWED" --github repository=o/r --github token=rehearsal-token \
    --env-secret "staging-db:STAGING_DB_URL=${URL-$REMOTE}" --env-secret "staging-db:STAGING_SUPABASE_URL=https://pwznauyioqykdwodwpvx.supabase.co" \
    --env-secret staging-db:STAGING_ANON_KEY=rehearsal-anon --env-secret staging-db:STAGING_SERVICE_ROLE_KEY=rehearsal-service \
    --artifacts $D/artifacts --github run_id=$WRUNID --github run_number=$WRUNNO "$@" 2>&1); WRC=$?
  sleep 0.3; WCONN=$(grep -c . $D/shim.log); WTLS=$(( $(tlsconns) - t0 )); WXID=$(( $(xid) - x0 ))
  echo "$WOUT" > "$LOGS/W-$label.txt"; cp $D/wf.json "$LOGS/W-$label.json" 2>/dev/null
}
# the attestation this run kept (empty when it kept none)
att() { local f=$D/artifacts/stage-attestation-$WRUNID-1/stage-attestation.json; [ -f $f ] && echo $f; }
afield() { python3 -c "import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2]))" "$1" "$2"; }
step_ran() { python3 -c "import json,sys; r=json.load(open('$D/wf.json')); print(' '.join('1' if s['ran'] and s['outcome']=='success' else ('F' if s['ran'] else '0') for s in r['jobs']['staging']['steps'] if s['name']==sys.argv[1]))" "$1"; }
failed_at() { python3 -c "import json; r=json.load(open('$D/wf.json')); print([s['name'] for s in r['jobs']['staging']['steps'] if s['outcome']=='failure'][0])"; }
APPLY136=(--input action=apply --input migrations=0136 --input "authorize=$(phrase 0136)" --input expected_sha=$REVIEWED
          --input confirm_ref=pwznauyioqykdwodwpvx --input "evidence=4242 $RUN_SHA")
WF=.github/workflows/staging-db.yml
mutate() {  # <out file> <python expression on w>: a copy of the workflow changed in one place (for controls)
  python3 -c "import yaml,sys; w=yaml.safe_load(open('$WF')); exec(sys.argv[2]); yaml.safe_dump(w, open(sys.argv[1], 'w'), sort_keys=False)" "$1" "$2"
}

# W0 the order, read from the YAML: the first two staging steps are the endpoint and CA gates; every later step that
# starts psql (directly or through a script) can run only after both succeeded; the 0136 backup step comes before the
# first statement that changes the database
python3 - <<'PYO'; ok "W0 order in the YAML: endpoint gate, CA gate, then every step that connects; 0136 backup before the first write" $?
import re, sys, yaml
w = yaml.safe_load(open(".github/workflows/staging-db.yml")); st = w["jobs"]["staging"]["steps"]
names = [s.get("name") for s in st]
t, c = names.index("Refuse anything but staging"), names.index("Reviewed Supabase CA certificate")
b, init = names.index("0136: verified staging backup before anything is written"), names.index("Refuse a database that is not ours to initialise")
assert (t, c) == (1, 2), (t, c)
assert b < init, (b, init)
assert w["jobs"]["staging"]["env"]["PGSSLMODE"] == "verify-full"
for i, s in enumerate(st):
    r = s.get("run") or ""
    if i > c and ("psql" in r or ".sh" in r or ".mjs" in r):
        cond = str(s.get("if") or "")
        if "always()" in cond or "failure()" in cond:
            assert "steps.target.outputs.ok == 'true'" in cond and "steps.ca.outputs.ok == 'true'" in cond, s.get("name")
    if i <= c and i > 0:
        assert "psql" not in r, s.get("name")
writes = [i for i, s in enumerate(st) if re.search(r"create schema|create table|revoke|insert into|-f supabase/migrations|run-migration", s.get("run") or "", re.I)]
assert writes and min(writes) == init, (writes, init)
PYO
x0=$(xid)
wf W1 $WF -- --input action=check
[ $WRC = 0 ] && [ $WCONN -ge 3 ] && [ $WTLS = $WCONN ] && [ $WXID = 0 ] && ! grep -qv "^verify-full|$W/.github/certs/supabase-ca.crt|yes$" $D/shim.log \
  && [ "$(step_ran Report)" = 1 ] && echo "$WOUT" | grep -q "TLS (verify-full): SSL connection"
ok "W1 'check' as before: succeeds; $WCONN connections, every one verify-full with the reviewed CA's path and over verified TLS ($WTLS); nothing written" $?
a=$(att); [ -n "$a" ] && [ "$(afield $a ok)" = True ] && [ "$(afield $a stage)" = 0135 ] && [ "$(afield $a run_id)" = $WRUNID ] && [ "$(afield $a run_number)" = $WRUNNO ] && [ "$(afield $a read_only)" = on ]
ok "W1b 'check' kept a stage attestation (#412 forward): staging_meta.applied read only, stage 0135, named by run ID $WRUNID (run #$WRUNNO)" $?
for c in "W2a another host, the project's ref still in the string|postgresql://postgres.pwznauyioqykdwodwpvx:pw@db.example.test:5432/postgres" \
         "W2b the direct host|postgresql://postgres.pwznauyioqykdwodwpvx:pw@db.pwznauyioqykdwodwpvx.supabase.co:5432/postgres" \
         "W2c the live project|postgresql://postgres.lgujfbwunokobjxlvpuf:pw@aws-1-eu-central-1.pooler.supabase.com:5432/postgres" \
         "W2d the transaction pooler port|postgresql://postgres.pwznauyioqykdwodwpvx:pw@aws-0-eu-central-1.pooler.supabase.com:6543/postgres" \
         "W2e a host= parameter|$REMOTE?host=localhost" "W2f two hosts|${REMOTE/:5432\//:5432,localhost:$PORT/}" \
         "W2g another database|${REMOTE%/postgres}/other" "W2h a placeholder password|${REMOTE/rehearsal-pw/[YOUR-PASSWORD]}" \
         "W3a sslmode=require in the string (weaker than the job's verify-full)|$REMOTE?sslmode=require" \
         "W3b sslmode=disable in the string|$REMOTE?sslmode=disable" "W3c sslrootcert= in the string|$REMOTE?sslrootcert=/tmp/x.crt"; do
  label=${c%%|*}; URL=${c#*|} wf "${label%% *}" $WF -- "${APPLY136[@]}"
  [ $WRC != 0 ] && [ "$(failed_at)" = "Refuse anything but staging" ] && [ $WCONN = 0 ] && [ $WTLS = 0 ] && [ $WXID = 0 ] && [ "$(recorded 0136)" = 0 ] && [ "$(step_ran Report)" = 0 ]
  ok "$label (apply 0136, valid backup): refused by the first step; 0 connections started, 0 reached the server, nothing written, no Report" $?
  [ -z "$(att)" ]; ok "${label%% *}b … and no stage attestation was taken or kept (it may not connect either)" $?
done
mutate $D/wf-ref.yml "w['jobs']['staging']['env']['STAGING_REF'] = 'abcdefghijklmnopqrst'"
wf W3d $D/wf-ref.yml -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Refuse anything but staging" ] && [ $WCONN = 0 ] && [ $WTLS = 0 ] && [ $WXID = 0 ]
ok "W3d the job's STAGING_REF names another project than the endpoint's: refused, 0 connections, nothing written" $?
mutate $D/wf-tls.yml "w['jobs']['staging']['env']['PGSSLMODE'] = 'require'"
wf W4a $D/wf-tls.yml -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Refuse anything but staging" ] && [ $WCONN = 0 ] && [ $WTLS = 0 ] && [ $WXID = 0 ]
ok "W4a the job's TLS mode weakened to require: refused before any connection, nothing written" $?
mutate $D/wf-root.yml "w['jobs']['staging']['env']['PGSSLROOTCERT'] = '/etc/ssl/certs/ca-certificates.crt'"
wf W4b $D/wf-root.yml -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Refuse anything but staging" ] && [ $WCONN = 0 ] && [ $WXID = 0 ]
ok "W4b the job's trust root is not the reviewed CA file: refused before any connection" $?
wf W4c $WF -- "${APPLY136[@]}" --env PGHOSTADDR=127.0.0.1
[ $WRC != 0 ] && [ "$(failed_at)" = "Refuse anything but staging" ] && [ $WCONN = 0 ] && [ $WXID = 0 ]
ok "W4c a host address in the environment (PGHOSTADDR): refused before any connection" $?
mv .github/certs/supabase-ca.crt $D/keepca
wf W5a $WF -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Reviewed Supabase CA certificate" ] && [ $WCONN = 0 ] && [ $WTLS = 0 ] && [ $WXID = 0 ] && [ "$(step_ran Report)" = 0 ]
ok "W5a the CA file missing: refused by the CA step, 0 connections, nothing written, no Report" $?
cp $D/tls/rogue.crt .github/certs/supabase-ca.crt
wf W5b $WF -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Reviewed Supabase CA certificate" ] && [ $WCONN = 0 ] && [ $WXID = 0 ]
ok "W5b another CA in its place: refused (not the reviewed fingerprint), 0 connections" $?
mv $D/keepca .github/certs/supabase-ca.crt; git diff --quiet HEAD -- .github/certs || exit 2
TRUST=$D/tls/rogue.crt wf W6a $WF -- "${APPLY136[@]}"
[ $WRC != 0 ] && [ "$(failed_at)" = "Connect (read only)" ] && [ $WCONN -ge 1 ] && [ $WTLS = 0 ] && [ $WXID = 0 ] && [ "$(recorded 0136)" = 0 ]
ok "W6a the server's certificate is not issued by the trusted CA: the first handshake fails, 0 connections reach the server, nothing written" $?
# W6b: the host name on the certificate does not match (the cluster reached by its address, not "localhost")
wf W6b $WF -- "${APPLY136[@]}" --env SHIM_LOCAL="postgresql://postgres@127.0.0.1:$PORT/$S"
[ $WRC != 0 ] && [ "$(failed_at)" = "Connect (read only)" ] && [ $WTLS = 0 ] && [ $WXID = 0 ]
ok "W6b the certificate's host name does not match (reached by address): the handshake fails, nothing reaches the server or is written" $?
# W7 a missing or invalid 0136 backup proof: connections are read-only until the proof step fails; nothing is written
for c in "W7a evidence names another sha256||4242 0000000000000000000000000000000000000000000000000000000000000000" \
         "W7b the backup's commit runs another backup implementation|changed=.github/workflows/db-backup.yml|" \
         "W7c the backup recorded another stage|stage=134 applied, last 0134_lock_order_fixes.sql|" \
         "W7d the backup is 13 h old|age_h=13|" "W7e no evidence typed||-"; do
  label=${c%%|*}; rest=${c#*|}; ch=${rest%%|*}; ev=${rest#*|}
  scenario ${ch:+"$ch"}; args=("${APPLY136[@]}"); [ -n "$ev" ] && args[11]="evidence=${ev/#-/}"
  wf "${label%% *}" $WF -- "${args[@]}"
  [ $WRC != 0 ] && [ "$(failed_at)" = "0136: verified staging backup before anything is written" ] && [ $WXID = 0 ] && [ "$(recorded 0136)" = 0 ] \
    && [ "$(step_ran 'Refuse a database that is not ours to initialise')" = 0 ] && ! grep -qv "^verify-full|$W/.github/certs/supabase-ca.crt|yes$" $D/shim.log
  ok "$label: refused before the first write ($WCONN read-only connections, verified TLS); nothing written, 0136 not recorded" $?
  a=$(att); [ -n "$a" ] && [ "$(afield $a stage)" = 0135 ] && [ "$(afield $a ok)" = True ]; ok "${label%% *}b … and the run still attested the untouched stage (0135) after its failure" $?
done
scenario
# W7 control: the same refused proof with the 0136 backup step removed (the order before this review): the job writes
# (the marker initialisation) before the apply step refuses. The zero-write measure above is what catches it.
mutate $D/wf-old.yml "w['jobs']['staging']['steps'] = [s for s in w['jobs']['staging']['steps'] if s.get('name') != '0136: verified staging backup before anything is written']"
args=("${APPLY136[@]}"); args[11]="evidence=4242 0000000000000000000000000000000000000000000000000000000000000000"
wf W7x $D/wf-old.yml -- "${args[@]}"
[ $WRC != 0 ] && [ $WXID -gt 0 ] && [ "$(recorded 0136)" = 0 ]
ok "W7 control: without that step (the order before this review) the same refused proof still writes ($WXID transaction ids) before the apply refuses" $?

PROXY=
proxy() {  # <mode>: a fresh cut proxy in front of the cluster; sets PPORT
  [ -n "$PROXY" ] && { kill $PROXY 2>/dev/null; wait $PROXY 2>/dev/null; }
  python3 -I .github/tests/pg-cut-proxy.py 0 $PORT "$1" > $D/proxy.log 2>&1 & PROXY=$!
  local i; for i in $(seq 1 100); do PPORT=$(sed -n 's/^proxy \([0-9]*\) .*/\1/p' $D/proxy.log | head -1); [ -n "$PPORT" ] && return 0; sleep 0.1; done; return 1
}

for n in $(seq 136 149); do n=0$n
  if [ $n = 0136 ]; then
    # W8: 0136 through the WHOLE workflow with a valid endpoint and a valid backup proof (both jobs, every step in order)
    scenario; wf W8 $WF -- "${APPLY136[@]}"
    [ $WRC = 0 ] && [ "$(recorded 0136)" = 1 ] && [ $WCONN -ge 5 ] && [ $WTLS = $WCONN ] \
      && ! grep -qv "^verify-full|$W/.github/certs/supabase-ca.crt|yes$" $D/shim.log \
      && [ "$(step_ran '0136: verified staging backup before anything is written')" = 1 ] && [ "$(step_ran Report)" = 1 ] \
      && [ "$(echo "$WOUT" | grep -c 'every required check ok')" -ge 2 ] && echo "$WOUT" | grep -q "verified staging backup: run 4242"
    ok "A0136 / W8 the whole workflow, valid endpoint and backup: proof, gates, byte check, preflight, applied, postcheck, recorded, Report; $WCONN connections, all verified TLS" $?
    a=$(att); [ -n "$a" ] && [ "$(afield $a stage)" = 0136 ] && [ "$(afield $a contiguous)" = True ]; ok "W8b the 0136 run attested stage 0136, contiguous" $?
    [ $WRC = 0 ] || { echo "$WOUT" | grep -E "::error::|FAIL|STOP|failure" | head -12; }
    compat $n; ok "C$n the 0.8.0 checks (smoke incl. S4, cancel) pass at this stage" $?
    continue
  fi
  if [ $n = 0137 ]; then
    fpb=$(fp $S); out=$(run_apply 0137 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(recorded 0137)" = 0 ] && [ "$(fp $S)" = "$fpb" ]
    ok "X11 0136's phrase replayed for 0137: refused, nothing recorded" $?
    # X12: two approved runs of 0137 at the same moment (the workflow's concurrency group queues them; here they race on
    # the database itself): exactly one applies and records, the other fails and is settled as rolled back
    ( run_apply 0137 "$(phrase 0137)" > $D/x12a.txt 2>&1; echo $? > $D/x12a.rc ) & x12a=$!
    ( run_apply 0137 "$(phrase 0137)" > $D/x12b.txt 2>&1; echo $? > $D/x12b.rc ) & x12b=$!; wait $x12a $x12b
    ra=$(cat $D/x12a.rc); rb=$(cat $D/x12b.rc)
    [ "$(recorded 0137)" = 1 ] && [ $((ra + rb)) -ge 1 ] && { [ $ra = 0 ] || [ $rb = 0 ]; } && ! grep -q "IS APPLIED" $D/x12a.txt $D/x12b.txt
    ok "X12 two simultaneous runs of 0137: one applied and recorded, the other refused or rolled back (rc $ra/$rb)" $?
    grep -hE "rolled back|already applied|could not be determined|ERROR" $D/x12a.txt $D/x12b.txt | head -3 | sed 's/^/        | /'
    bash .github/scripts/run-check.sh "$DB" supabase/live/c090_0137_postcheck.sql status >/dev/null; ok "A0137 postcheck after the race: every row OK" $?
    compat 0137; ok "C0137 the 0.8.0 checks pass at this stage" $?
    continue
  fi
  if [ $n = 0140 ]; then
    # X13/X14 (observation): drift planted before a step that its own checks do not cover; recorded as findings
    psql -q -d $S -c "grant insert on table public.bookings to authenticated" >/dev/null
    o13=$(bash .github/scripts/run-check.sh "$DB" supabase/live/c090_0140_preflight.sql status 2>&1); r13=$?
    echo "     X13 observation: an extra client grant (INSERT on bookings to authenticated) before 0140: preflight rc $r13 ($( [ $r13 = 0 ] && echo 'not detected by the per-step checks' || echo detected))"
    psql -q -d $S -c "revoke insert on table public.bookings from authenticated" >/dev/null
  fi
  if [ $n = 0138 ]; then
    out=$(run_apply 0139 "$(phrase 0139)"); [ $? != 0 ] && echo "$out" | grep -q "needs 0138 applied first" && [ "$(recorded 0139)" = 0 ]
    ok "G3 a skipped number (0139 before 0138): refused, nothing applied" $?
  fi
  if [ $n = 0139 ]; then
    before=$(fp $S)
    proxy before-commit && out=$(DB="postgresql://postgres@127.0.0.1:$PPORT/$S?sslmode=disable" run_apply $n "$(phrase $n)")
    rc=$?; [ $rc != 0 ] && echo "$out" | grep -q "rolled back" && [ "$(recorded $n)" = 0 ] && [ "$(fp $S)" = "$before" ]
    ok "I1 $n cut in the middle of its transaction: reported rolled back, not recorded, schema unchanged" $?
    kill $PROXY 2>/dev/null; wait $PROXY 2>/dev/null; PROXY=
  fi
  if [ $n = 0146 ]; then
    proxy after-commit && out=$(DB="postgresql://postgres@127.0.0.1:$PPORT/$S?sslmode=disable" run_apply $n "$(phrase $n)")
    rc=$?; [ $rc != 0 ] && echo "$out" | grep -q "IS APPLIED" && [ "$(recorded $n)" = 1 ]
    ok "I2 $n answer lost after its COMMIT: reported IS APPLIED (committed, recorded)" $?
    kill $PROXY 2>/dev/null; wait $PROXY 2>/dev/null; PROXY=
    before=$(fp $S); out=$(run_apply $n "$(phrase $n)"); [ $? != 0 ] && echo "$out" | grep -q "already applied" && [ "$(fp $S)" = "$before" ]
    ok "I2b re-running $n is refused (already applied) and changes nothing" $?
    # its postcheck was not run by the interrupted run: run it now, read only, as the recovery procedure says
    bash .github/scripts/run-check.sh "$DB" supabase/live/c090_${n}_postcheck.sql status >/dev/null; ok "A$n postcheck (run separately after the lost answer): every row OK" $?
    compat $n; ok "C$n the 0.8.0 checks pass at this stage" $?
    continue
  fi
  if [ $n = 0149 ]; then
    psql -q -d $S -c "create function public.zz_unreviewed_drift() returns int language sql as 'select 1'" -c "grant execute on function public.zz_unreviewed_drift() to authenticated" >/dev/null
    out=$(run_apply $n "$(phrase $n)"); rc=$?; echo "$out" > "$LOGS/I3-$n.txt"; [ $rc != 0 ] && echo "$out" | grep -q "zz_unreviewed_drift" && [ "$(recorded $n)" = 0 ] && [ "$(recorded 0148)" = 1 ]
    ok "I3 0149 with an unreviewed client function on the target: refused as a whole, it is named, stage stays 0148" $?
    psql -q -d $S -c "drop function public.zz_unreviewed_drift()" >/dev/null
  fi
  if [ $n = 0149 ]; then
    # W9 (WS1, 15 Dec): 0149 through the WHOLE workflow; it commits, then a later step of the same run fails (here the
    # API-credential check, given a wrong API address). The run is red, the migration is recorded, and the attestation,
    # taken after the failure, reads 0149 from the database: a red run is never read as "nothing changed".
    wf W9 $WF -- "${APPLY136[@]/0136/0149}" --input "authorize=$(phrase 0149)" --input evidence= \
      --env-secret "staging-db:STAGING_SUPABASE_URL=https://wrong-project.supabase.co"
    a=$(att); [ $WRC != 0 ] && [ "$(recorded 0149)" = 1 ] && [ "$(failed_at)" = "API credentials are staging's (api)" ] \
      && [ -n "$a" ] && [ "$(afield $a stage)" = 0149 ] && [ "$(afield $a contiguous)" = True ] && [ "$(afield $a ok)" = True ]
    ok "W9 0149 committed, then a later check failed: the run is red, 0149 is recorded, and its attestation reads 0149" $?
    [ "$(echo "$WOUT" | grep -c 'every required check ok')" -ge 2 ]; ok "A0149 (in W9) byte check, preflight ok, applied, postcheck ok, recorded" $?
    compat $n; ok "C$n the 0.8.0 checks (smoke incl. S4, cancel) pass at this stage" $?
    continue
  fi
  out=$(run_apply $n "$(phrase $n)"); rc=$?; echo "$out" > "$LOGS/apply-$n.txt"
  [ $rc = 0 ] && [ "$(echo "$out" | grep -c 'every required check ok')" -ge 2 ] && [ "$(recorded $n)" = 1 ]
  ok "A$n '$(phrase $n)': byte check, preflight ok, applied, postcheck ok, recorded" $?
  [ $rc = 0 ] || { echo "$out" | grep -E "STOP|FAIL|error|ERROR" | head -12; }
  compat $n; ok "C$n the 0.8.0 checks (smoke incl. S4, cancel) pass at this stage" $?
done

# --- the end state
build $R no 0149 >/dev/null
a=$(fp $S); b=$(fp $R); [ -n "$a" ] && [ "$a" = "$b" ]
ok "Z1 the end schema equals a straight build of the promoted tree ($a)" $?
echo "     manifest local_build (main cluster, no data): $(python3 -c "import json; print(json.load(open('docs/club/090/backend-manifest-090.json'))['schema']['local_build'])")"
[ "$(money)" = "$money0" ]; ok "Z2a bookings and payments already on staging unchanged (court, time, price, player, status) by the 14 files" $?
bf=$(psql -At -d $S -c "select count(*) filter (where customer_removed_at is not null) || '/' || count(*) filter (where guest_name = 'Former player') from bookings")
[ "$bf" = "1/1" ]; ok "Z2b the 0141 backfill marked exactly the former player's booking ($bf)" $?
r=$(psql -At -d $S -c "select string_agg(distinct role, ',') from club_staff"); [ "$r" = manager ]; ok "Z2c the old role 'staff' became manager ($r); no owner chosen" $?

# --- W10–W13 (WS1/WS4, 15 Dec): recording the verified stage from the database's own attestation
latest_att() {  # Main's reference history reader for this rehearsal (Aux's stage-record-check.mjs is the real one): the
                # kept attestation with the newest database time
  python3 - $D/artifacts <<'PYL'
import glob, json, sys
best = None
for f in glob.glob(sys.argv[1] + "/stage-attestation-*/stage-attestation.json"):
    a = json.load(open(f))
    if best is None or (a.get("read_at") or "") > best[0]:
        best = (a.get("read_at") or "", f)
print(best[1] if best else "")
PYL
}
wf W10 $WF -- --input action=stage_attest
A10=$(att); [ $WRC = 0 ] && [ $WXID = 0 ] && [ -n "$A10" ] && [ "$(afield $A10 stage)" = 0149 ] && [ "$(afield $A10 ok)" = True ] && [ "$(afield $A10 contiguous)" = True ] \
  && [ "$(step_ran 'Refuse a database that is not ours to initialise')" = 0 ] && ! grep -qv "^verify-full|$W/.github/certs/supabase-ca.crt|yes$" $D/shim.log
ok "W10 the read-only action stage_attest: green, nothing written, every connection verified TLS; attests 0149, contiguous (run ID $WRUNID, run #$WRUNNO)" $?
R10=$WRUNID; DIG=$(afield $A10 applied_sha256)
# record 4 on the promoted tree, in the format proposed to Aux (STAGE-ATTESTATION-CONTRACT-090.md): the stage, the run
# ID whose attestation shows it, and that attestation's applied set; nothing else in the commit
sed -i "s/^staging=0135$/staging=0149\nstaging_attested_run_id=$R10\nstaging_applied_sha256=$DIG/" .github/tests/website-stage-compat/deployed-stages.txt
git -c user.name=rehearsal -c user.email=rehearsal@example.test commit -qam "rehearsal: record 4 (staging=0149, attested run $R10)" >/dev/null
BUILD=$(git rev-parse HEAD); [ "$(git diff --name-only $REVIEWED $BUILD)" = .github/tests/website-stage-compat/deployed-stages.txt ]
ok "W11a record 4 is one commit on the promoted tree changing only deployed-stages.txt (build commit ${BUILD:0:12})" $?
v=$(python3 -I .github/scripts/stage-record-verify.py .github/tests/website-stage-compat/deployed-stages.txt --anchor $A10 --latest "$(latest_att)"); echo "     $v"
[[ $v == CONSISTENT* ]]; ok "W11b the record against the database's attestation: CONSISTENT" $?
wf W12 $WF -- --input action=stage_attest
v=$(python3 -I .github/scripts/stage-record-verify.py .github/tests/website-stage-compat/deployed-stages.txt --anchor $A10 --latest "$(latest_att)")
[ "$(latest_att)" = "$(att)" ] && [[ $v == CONSISTENT* ]]; ok "W12 a later read-only attestation (run ID $WRUNID) with the same applied set: still CONSISTENT" $?
# observations for the consumer side (Aux's, to be agreed): today's guards on this record
o1=$(bash scripts/release/post-freeze-check.sh $UNPROMOTED $BUILD 2>&1 | grep -E "PASS|REFUSED|FAIL|differ|deployed-stages" | tr "\n" " " | cut -c1-300); echo "     W-obs post-freeze-check (Aux, today) on record 4 in the proposed format: $o1"
echo '[]' > $D/runs.json; o2=$(node .github/scripts/stage-record-check.mjs .github/tests/website-stage-compat/deployed-stages.txt $D/runs.json 2>&1; echo "rc=$?"); echo "     W-obs stage-record-check.mjs (Aux, today): $(echo "$o2" | tr '\n' ' ' | cut -c1-200)"
# W13: the database moves after the record (0149's row deleted, as a committed undo would): the record is now STALE
saved=$(psql -At -d $S -c "select name || '|' || coalesce(sha, '') || '|' || applied_at from staging_meta.applied where name like '0149_%'")
psql -q -d $S -c "delete from staging_meta.applied where name like '0149_%'" >/dev/null
wf W13 $WF -- --input action=stage_attest
v=$(python3 -I .github/scripts/stage-record-verify.py .github/tests/website-stage-compat/deployed-stages.txt --anchor $A10 --latest "$(latest_att)")
[[ $v == "STALE (ahead)"* ]]; ok "W13 the database moved after the record (0149's row gone): STALE (ahead) — $v" $?
IFS='|' read -r sn ss sa <<<"$saved"; psql -q -d $S -c "insert into staging_meta.applied (name, sha, applied_at) values ('$sn', '$ss', '$sa')" >/dev/null
git reset -q --hard "$REVIEWED"
cp -r $D/artifacts "$LOGS/artifacts"   # the attestations this rehearsal kept (consumer fixtures)
echo "PROMOTION 090 REHEARSAL: $((N - FAILS)) of $N ok"
[ $FAILS = 0 ] && echo "STAGING PROMOTION 090: PASS" || echo "STAGING PROMOTION 090: FAIL"
exit $FAILS
