#!/usr/bin/env bash
# Rehearses the WHOLE intended staging migration sequence of the release (docs/release/CONFIGURATION.md, S3–S7) with
# the workflow's own apply step, from where staging is today (0102 + seed), one approved run per migration:
#   0103, 0104, 0105 … 0110, (moderator + hold) 0111, 0112, 0114
# Each run must be authorized where the step requires it, pass its preflight, apply, pass its postcheck and be recorded.
# Then: every postcheck passes at the end, the existing money is unchanged, and the result equals a straight build.
# LOCAL ONLY. Needs a checkout with #170, #190, #199, #207 and #210 (cand/3dec-integration).
#   sudo -u postgres env PATH=$PATH bash .github/tests/staging-release-sequence.sh
set -u
cd "$(dirname "$0")/../.."
S=courtbook_wfseq; R=courtbook_wfseq_ref; FAILS=0
export DB="postgresql:///$S" REF=localrehearsal GITHUB_SHA=0000000rehearsal
ok() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; FAILS=$((FAILS+1)); fi; }
for n in 0103 0104 0105 0110 0111 0112 0114; do
  ls supabase/migrations/${n}_*.sql >/dev/null 2>&1 || { echo "this checkout has no migration $n: run on cand/3dec-integration"; exit 2; }
done
grep -q 'apply <number> payments on staging' .github/workflows/staging-db.yml || { echo "this checkout has no M12 step (#210)"; exit 2; }
trap 'psql -q -d postgres -c "drop database if exists $S" -c "drop database if exists $R" >/dev/null 2>&1' EXIT
step() { python3 -c "import sys,yaml; w=yaml.safe_load(open('.github/workflows/staging-db.yml')); r=[s['run'] for j in w['jobs'].values() for s in j['steps'] if s.get('name')==sys.argv[1]]; assert len(r)==1, sys.argv[1]; print(r[0])" "$1"; }
APPLY="Apply exactly the migrations named"
run_apply() { (env MIGRATIONS="$1" AUTHORIZE="$2" bash -e -c "$(step "$APPLY")") 2>&1; }
fp() { psql -At -d "$1" -f supabase/tests/schema_fingerprint.sql | md5sum | cut -c1-12; }
money() { psql -At -d $S -c "select (select count(*) || ' payments · ' || coalesce(md5(string_agg(id || status::text || provider || total_usd || collected, ';' order by id)), '-') from payments)
  || ' | ' || (select count(*) || ' bookings · ' || coalesce(md5(string_agg(id || status::text || coalesce(price_usd, 0) || coalesce(fee_usd, 0), ';' order by id)), '-') from bookings)"; }
AUTHCOLS="alter table auth.users add column if not exists email_confirmed_at timestamptz, add column if not exists last_sign_in_at timestamptz, add column if not exists banned_until timestamptz"
build() {  # <db> <last number> <record: yes|no> — every migration up to <last>, in order
  psql -q -d postgres -c "drop database if exists $1" -c "create database $1" >/dev/null
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
  psql -q -d "$1" -v ON_ERROR_STOP=1 -c "$AUTHCOLS" >/dev/null || exit 2
  psql -q -d "$1" -c "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz not null default now(), sha text)" >/dev/null
  for f in $(ls supabase/migrations/*.sql | sort); do
    n=$(basename "$f"); [ "${n:0:4}" \> "$2" ] && continue
    { cat "$f"; echo; [ "$3" = yes ] && echo "insert into staging_meta.applied (name) values ('$n');"; } | psql -q -d "$1" -v ON_ERROR_STOP=1 -1 >/dev/null 2>&1 || { echo "setup failed: $n"; exit 2; }
  done
  psql -q -d "$1" -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null || exit 2
}

build $S 0102 yes
MOD=5a0e0999-0000-4000-8000-000000000001
psql -q -d $S -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "setup failed: data"; exit 2; }
insert into auth.users (id, email, email_confirmed_at, last_sign_in_at) values ('$MOD', 'seq-moderator@courtbook.test', now(), now() - interval '2 hours');
update profiles set roles = array_append(roles, 'admin') where id = '$MOD';
with k as (select id, club_id from courts where club_id = (select id from clubs where slug = 'batroun') order by sort limit 1),
b as (insert into bookings (club_id, court_id, player_id, status, source, start_at, end_at, price_usd, fee_usd)
      select club_id, id, '$MOD', 'confirmed', 'app', ((((now() at time zone 'Asia/Beirut')::date + 4) + time '18:00') at time zone 'Asia/Beirut'), ((((now() at time zone 'Asia/Beirut')::date + 4) + time '19:00') at time zone 'Asia/Beirut'), 30, 1 from k
      returning id, club_id)
insert into payments (booking_id, profile_id, club_id, provider, amount_usd, fee_usd, total_usd, status, paid_at)
select id, '$MOD', club_id, 'simulated', 30, 1, 31, 'paid', now() from b;
SQL
money0=$(money)
echo "start: 0001–0102 + seed (staging today) + one paid simulated booking; $money0"

declare -A PHRASE=(
  [0103]="" [0104]=""
  [0105]="apply 0105 payments on staging" [0106]="apply 0106 payments on staging" [0107]="apply 0107 payments on staging"
  [0108]="apply 0108 payments on staging" [0109]="apply 0109 payments on staging" [0110]="apply 0110 payments on staging"
  [0111]="apply 0111 photo pre-approval on staging" [0112]="apply 0112 apple token storage on staging"
  [0114]="apply 0114 payments on staging")
SEQ="0103 0104 0105 0106 0107 0108 0109 0110 0111 0112 0114"
for m in $SEQ; do
  if [ "$m" = 0111 ]; then
    # S5: C8 (a photo moderator who has signed in) and the hold, then 0111 lands as schema only
    psql -q -d $S -v ON_ERROR_STOP=1 -c "insert into photo_moderators (profile_id, note) values ('$MOD', 'rehearsal')" -f supabase/recovery/0111_pause_photo_uploads.sql >/dev/null
  fi
  out=$(run_apply "$m" "${PHRASE[$m]}"); rc=$?
  n_ok=$(echo "$out" | grep -c 'every required check ok')
  [ $rc = 0 ] && [ "$n_ok" -ge 2 ] && psql -At -d $S -c "select count(*) from staging_meta.applied where name like '${m}_%'" | grep -qx 1
  ok "S: apply $m${PHRASE[$m]:+ ('${PHRASE[$m]}')}: preflight ok, applied, postcheck ok, recorded" $?
  [ $rc = 0 ] || { echo "$out" | tail -20; break; }
done

# at the end: every postcheck still passes (read only), the money is unchanged, and the schema equals a straight build
RC="bash .github/scripts/run-check.sh"
for c in "supabase/live/privileges_0103_postcheck.sql all" "supabase/live/rebrand_0104_postcheck.sql status" \
         "supabase/live/m12_1_0105_postcheck.sql all" "supabase/live/m12_2_0106_postcheck.sql all" "supabase/live/m12_3_0107_postcheck.sql all" \
         "supabase/live/m12_4_0108_postcheck.sql all" "supabase/live/m12_5_0109_postcheck.sql all" "supabase/live/m12_6_0110_postcheck.sql all" \
         "supabase/live/preapproval_0111_postcheck.sql status" "supabase/live/apple_0112_postcheck.sql status" "supabase/live/m12_7_0114_postcheck.sql all"; do
  set -- $c; out=$($RC "$DB" "$1" "$2" 2>&1); ok "end state: $(basename "$1") passes" $?
done
[ "$(money)" = "$money0" ]; ok "the money already on staging is unchanged ($(money))" $?
psql -At -d $S -c "select value from app_settings where key = 'photo_uploads_paused'" | grep -qx on; ok "photos are still held (activation is a separate step)" $?
build $R 0114 no
[ "$(fp $S)" = "$(fp $R)" ]; ok "schema after the sequence = a straight 0001–0114 build ($(fp $S))" $?

echo; [ $FAILS = 0 ] && echo "STAGING RELEASE SEQUENCE REHEARSAL: PASS" || echo "STAGING RELEASE SEQUENCE REHEARSAL: $FAILS FAILED"
exit $((FAILS > 0))
