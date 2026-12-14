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
cleanup() { [ -n "${PROXY:-}" ] && kill $PROXY 2>/dev/null; stop; git -C "$ROOT" worktree remove --force "$W" >/dev/null 2>&1; git -C "$ROOT" worktree remove --force "$D/verify" >/dev/null 2>&1; sudo rm -rf "$D"; }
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
sudo -u postgres env LD_PRELOAD="$LIB" FAKETIME="@$AT" TZ=UTC "$PGBIN/pg_ctl" -D $D/data \
  -o "-p $PORT -k $D -c listen_addresses=127.0.0.1" -l $D/log -w start >/dev/null || { cat $D/log; exit 2; }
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
# 0136's endpoint check (15 Dec) runs backup-target.py, which accepts only staging's real Session pooler. Here the one call
# is pointed at a local twin with the same rules for this cluster's endpoint (127.0.0.1, this port, user postgres,
# database $S, only sslmode); backup-target.py itself is tested by backup-tls.py.
VCALL='SOURCE=staging URL="$DB" python3 -I .github/scripts/backup-target.py'
[ "$(grep -cF "$VCALL" <<<"$APPLY_SRC")" = 1 ] || { echo "the 0136 endpoint call is not in the apply step exactly once"; exit 2; }
cat > $D/local-target.py <<PYT
import os, sys
from urllib.parse import parse_qsl, urlsplit
u = urlsplit(os.environ.get("URL", ""))
bad = (u.scheme not in ("postgresql", "postgres") or "," in u.netloc or (u.hostname or "") != "127.0.0.1" or u.port != $PORT
       or (u.username or "") != "postgres" or u.path != "/$S" or [k for k, _ in parse_qsl(u.query) if k != "sslmode"])
print("::error::not the rehearsal endpoint" if bad else "Backing up: staging (project localrehearsal, 127.0.0.1:$PORT)")
sys.exit(1 if bad else 0)
PYT
APPLY_SRC=${APPLY_SRC/"python3 -I .github/scripts/backup-target.py"/"python3 -I $D/local-target.py"}
# The placement job's backup proof (staging-backup-proof.py, tested on its own) is represented by its three outputs:
# a verified backup started just after the last migration, unless BOK/BCREATED say otherwise (case G6).
# STAGING_REF: the job's staging project; here the local twin's project name (case G6f changes it).
run_apply() { (env MIGRATIONS="$1" AUTHORIZE="$2" EXPECTED_SHA="${PIN-$REVIEWED}" BACKUP_OK="${BOK-true}" BACKUP_LINE="rehearsal backup" \
  BACKUP_CREATED="${BCREATED-$(bstart)}" BACKUP_STAGE="${BSTAGE-$(bstage)}" STAGING_REF="${SREF-localrehearsal}" bash -e -c "$APPLY_SRC") 2>&1; }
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
out=$(DB="postgresql://postgres@localhost:$PORT/$S?sslmode=disable&application_name=localrehearsal" run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "is not the staging project's Session pooler endpoint" && [ "$(recorded 0136)" = 0 ]
ok "G6e 0136 through another host, the project's name still in the string (the old substring check accepted this): refused, nothing applied" $?
out=$(SREF=pwznauyioqykdwodwpvx run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "is not the staging project's Session pooler endpoint" && [ "$(recorded 0136)" = 0 ]
ok "G6f 0136 on an endpoint whose project is not this job's STAGING_REF: refused, nothing applied" $?
out=$(DB="postgresql://postgres@127.0.0.1:$PORT/$S?sslmode=disable&host=127.0.0.1" run_apply 0136 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "is not the staging project's Session pooler endpoint" && [ "$(recorded 0136)" = 0 ]
ok "G6g 0136 with a host= parameter that would redirect libpq: refused, nothing applied" $?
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

PROXY=
proxy() {  # <mode>: a fresh cut proxy in front of the cluster; sets PPORT
  [ -n "$PROXY" ] && { kill $PROXY 2>/dev/null; wait $PROXY 2>/dev/null; }
  python3 -I .github/tests/pg-cut-proxy.py 0 $PORT "$1" > $D/proxy.log 2>&1 & PROXY=$!
  local i; for i in $(seq 1 100); do PPORT=$(sed -n 's/^proxy \([0-9]*\) .*/\1/p' $D/proxy.log | head -1); [ -n "$PPORT" ] && return 0; sleep 0.1; done; return 1
}

for n in $(seq 136 149); do n=0$n
  if [ $n = 0137 ]; then
    fpb=$(fp $S); out=$(run_apply 0137 "$(phrase 0136)"); [ $? != 0 ] && echo "$out" | grep -q "needs its own authorization" && [ "$(recorded 0137)" = 0 ] && [ "$(fp $S)" = "$fpb" ]
    ok "X11 0136's phrase replayed for 0137: refused, nothing recorded" $?
    # X12: two approved runs of 0137 at the same moment (the workflow's concurrency group queues them; here they race on
    # the database itself): exactly one applies and records, the other fails and is settled as rolled back
    ( run_apply 0137 "$(phrase 0137)" > $D/x12a.txt 2>&1; echo $? > $D/x12a.rc ) & ( run_apply 0137 "$(phrase 0137)" > $D/x12b.txt 2>&1; echo $? > $D/x12b.rc ) & wait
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
echo "PROMOTION 090 REHEARSAL: $((N - FAILS)) of $N ok"
[ $FAILS = 0 ] && echo "STAGING PROMOTION 090: PASS" || echo "STAGING PROMOTION 090: FAIL"
exit $FAILS
