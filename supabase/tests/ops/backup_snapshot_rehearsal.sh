#!/usr/bin/env bash
# 28 Dec: rehearsal of the backup workflow's snapshot steps while the source is being written. LOCAL ONLY: never staging.
# The independent review of c5ed13de asked for one shared PostgreSQL snapshot for the dump and the source's checks,
# a cross-table test with an atomic booking + payment transaction, and a local rehearsal of the actual workflow.
#
# The source is a copy of SRC (default lk: the ct-094 closed-test fixtures upgraded to 0174, as staging), with the auth
# and storage columns db-snapshot.sql reads. While a writer commits, many times a second, ONE transaction that inserts
# a booking AND its payment (and moves a worker heartbeat, as the deletion worker does), the workflow's own step runs:
#   the step "Dump the data and read the source's checks from one snapshot (read only)" of db-backup.yml, run as it is
#   written there (its run text, with the source URL and the PGDG install replaced for the local server), which calls
#   .github/scripts/backup-snapshot-dump.sh.
# The data is then restored (schema from the source, data.sql with replication role replica, then security.sql, as the
# workflow's restore step does) and the workflow's OWN compare step (its run text from db-backup.yml) runs on it.
#   R1 the compare step reports RESTORE VERIFIED although the writer committed during the dump
#   R2 cross-table: every rehearsal booking in the copy has its payment and every payment its booking (none half-copied)
#   R3 the copy holds exactly the pairs committed before the snapshot: as many as the source's fingerprint counted,
#      and fewer than the writer committed by the end (the writer really ran during the dump)
#   R4 the stage line is printed from the snapshot ("source stage: N applied, last …")
# Controls (each must fail where the shared snapshot passes; proven to have run):
#   C1 the data dumped WITHOUT the snapshot (as before 28 Dec: pg_dump on its own, fingerprints read later): the
#      compare step refuses (writes landed between the dump and the fingerprints), the defect staging hit twice
#   C2 bookings and payments dumped at different moments (one pg_dump per table, the writer running between):
#      the cross-table check (R2) finds half-copied pairs
# Failures (29 Dec, Paul): the workflow's step must END WITH AN ERROR, so that nothing after it encrypts or keeps a file, and
# print no password:
#   F1 the snapshot can't be shared (pg_export_snapshot refused)
#   F2 the session holding the snapshot is cut off while the data is being dumped
#   F3 the database refuses the password
#   F4 pg_dump is older than the server
#   F5 the connection is not encrypted while the workflow requires it (REQUIRE_TLS=1)
#   F6 pg_dump fails part of the way: the part written is not taken for a backup
#   PSQL="sudo -u postgres psql" bash supabase/tests/ops/backup_snapshot_rehearsal.sh
set -u
cd "$(dirname "$0")/../../.."
ROOT=$PWD
PSQL=${PSQL:-psql}; PGU=${PGU:-sudo -u postgres}; SRC=${SRC:-lk}
W=$(mktemp -d); chmod 777 "$W"; pass=0; fail=0
ok() { if [ "$2" = yes ]; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 — got: ${3:-}"; fi; }
q() { $PSQL -X -At -q -d "$1" -v ON_ERROR_STOP=1 -c "$2"; }
URL() { echo "postgresql://postgres@/$1?host=/var/run/postgresql"; }

# --- the source: SRC + the auth/storage columns db-snapshot.sql reads, and a court for the writer -----------------
mksrc() {
  $PSQL -X -q -d postgres -c "drop database if exists $1 with (force)" -c "create database $1 template $SRC" >/dev/null 2>&1 || { echo "SETUP: cannot copy $SRC"; exit 2; }
  q "$1" "alter table auth.users add column if not exists phone text, add column if not exists encrypted_password text, add column if not exists email_confirmed_at timestamptz, add column if not exists raw_app_meta_data jsonb, add column if not exists raw_user_meta_data jsonb, add column if not exists created_at timestamptz default now();
          create table if not exists auth.identities (id uuid primary key default gen_random_uuid());
          alter table auth.identities add column if not exists user_id text, add column if not exists provider text, add column if not exists provider_id text, add column if not exists identity_data text;
          create schema if not exists storage;
          create table if not exists storage.buckets (id text primary key);
          alter table storage.buckets add column if not exists name text, add column if not exists public boolean, add column if not exists file_size_limit bigint, add column if not exists allowed_mime_types text[];
          create table if not exists storage.objects (id uuid primary key default gen_random_uuid());
          alter table storage.objects add column if not exists bucket_id text, add column if not exists name text, add column if not exists metadata jsonb;
          create table if not exists public.rehearsal_heartbeat (id int primary key, beat bigint not null);
          insert into public.rehearsal_heartbeat values (1, 0) on conflict do nothing;" >/dev/null 2>&1 || { echo "SETUP: source columns"; exit 2; }
}
read -r COURT CLUB <<<"$(q "$SRC" "select c.id || ' ' || c.club_id from courts c order by c.id limit 1" | tr '|' ' ')"
[ -n "${CLUB:-}" ] || { echo "SETUP: no court in $SRC"; exit 2; }

# the writer: one transaction per pair, booking + payment + heartbeat; counts the pairs it committed
writer() {  # writer <db> <stopfile> <countfile>
  local n=0
  while [ ! -e "$2" ]; do
    n=$((n+1))
    $PGU psql -X -q -d "$1" -v ON_ERROR_STOP=1 >/dev/null 2>&1 <<SQL && echo "$n" > "$3"
set session_replication_role = replica;
begin;
with b as (insert into bookings (club_id, court_id, start_at, end_at, status, source, guest_name)
           values ('$CLUB', '$COURT', timestamptz '2031-01-01 00:00+00' + interval '30 min' * $n, timestamptz '2031-01-01 00:30+00' + interval '30 min' * $n, 'confirmed', 'app', 'rehearsal') returning id, club_id)
insert into payments (booking_id, club_id, provider, amount_usd, fee_usd, total_usd, status, note)
  select id, club_id, 'simulated', 20, 0, 20, 'paid', 'rehearsal $n' from b;
update public.rehearsal_heartbeat set beat = beat + 1 where id = 1;
commit;
SQL
  done
}
pairs() {  # pairs <db>: "bookings|payments|orphan bookings|orphan payments" for the rehearsal rows
  # the rehearsal's bookings: on the writer's court from 2031 on (nothing else is there); its payments: note 'rehearsal n'
  q "$1" "select (select count(*) from bookings where court_id = '$COURT' and start_at >= '2031-01-01') || '|' || (select count(*) from payments where note like 'rehearsal %') || '|' ||
                 (select count(*) from bookings b where b.court_id = '$COURT' and b.start_at >= '2031-01-01' and not exists (select 1 from payments p where p.booking_id = b.id)) || '|' ||
                 (select count(*) from payments p where p.note like 'rehearsal %' and not exists (select 1 from bookings b where b.id = p.booking_id))"
}

# --- the workflow's own steps, read from db-backup.yml --------------------------------------------------------------
python3 -I - "$W" <<'PY' || { echo "SETUP: steps"; exit 2; }
import sys, yaml
w = yaml.safe_load(open(".github/workflows/db-backup.yml"))
steps = {s.get("name"): s for j in w["jobs"].values() for s in j["steps"]}
snap = steps["Dump the data and read the source's checks from one snapshot (read only)"]["run"]
comp = steps["Compare the restored copy with the source"]["run"]
# local server: no PGDG install (the local pg_dump matches the local server), no sudo apt
keep = [l for l in snap.splitlines() if not l.strip().startswith(("sudo ", "export PATH="))]
open(f"{sys.argv[1]}/snapshot-step.sh", "w").write("set -e\n" + "\n".join(keep) + "\n")
LOCAL = 'psql "postgresql://postgres:postgres@127.0.0.1:54322/postgres"'
assert comp.count(LOCAL) >= 1, "compare step's restore target changed: update the rehearsal"
open(f"{sys.argv[1]}/compare-step.sh", "w").write("set -e\n" + comp.replace(LOCAL, 'psql "$RESTORED_URL"') + "\n")
PY
grep -q "backup-snapshot-dump.sh" "$W/snapshot-step.sh" || { echo "SETUP: the snapshot step does not call backup-snapshot-dump.sh"; exit 2; }

restore() {  # restore <source db> <target db> <backup dir>: the same schema as the source (built the same way), every
             # table emptied, then the workflow's restore order: data.sql with replication role replica, then security.sql
  mksrc "$2"
  $PSQL -X -At -q -d "$2" -v ON_ERROR_STOP=1 -c "set session_replication_role = replica" -c "do \$\$ declare t text; begin
            for t in select format('%I.%I', schemaname, tablename) from pg_tables where schemaname in ('public', 'auth', 'storage', 'staging_meta') loop
              execute 'truncate ' || t || ' cascade'; end loop; end \$\$" >/dev/null 2>&1 || { echo "SETUP: emptying $2"; return 1; }
  $PSQL -X -q -d "$2" --single-transaction -v ON_ERROR_STOP=1 -c 'SET session_replication_role = replica' -f "$3/data.sql" \
      -c 'SET session_replication_role = origin' -f "$3/security.sql" > "$W/restore-$2.log" 2>&1 || { echo "SETUP: data restore"; grep -m3 ERROR "$W/restore-$2.log"; return 1; }
}
compare() {  # compare <restored db> <dir holding source.txt, source-security.txt>: the workflow's compare step
  mkdir -p "$W/cmp-$1"; chmod 777 "$W/cmp-$1"; cp "$2/source.txt" "$2/source-security.txt" "$W/cmp-$1/"
  sed "s#/tmp#$W/cmp-$1#g" "$W/compare-step.sh" > "$W/cmp-$1/run.sh"
  RESTORED_URL=$(URL "$1") GITHUB_STEP_SUMMARY="$W/cmp-$1/summary.md" $PGU env RESTORED_URL="$(URL "$1")" GITHUB_STEP_SUMMARY="$W/cmp-$1/summary.md" bash "$W/cmp-$1/run.sh" 2>&1
}

# ===== R: the shared snapshot, with the writer running ===============================================================
mksrc bkr_r; rm -f "$W/stop-r"; echo 0 > "$W/count-r"
writer bkr_r "$W/stop-r" "$W/count-r" & WP=$!
sleep 2
mkdir -p "$W/r/backup"; chmod -R 777 "$W/r"
out=$(cd "$ROOT" && $PGU env SOURCE=staging STAGING_DB_URL="$(URL bkr_r)" LIVE_DB_URL= GITHUB_WORKSPACE="$ROOT" PATH="$PATH" \
      bash -c "sed 's#/tmp#$W/r#g' '$W/snapshot-step.sh' | bash" 2>&1)
sleep 2; touch "$W/stop-r"; wait $WP; committed=$(cat "$W/count-r")
echo "$out" | grep -E '^(snapshot|source stage|data dumped)' | sed 's/^/     /'
restore bkr_r bkr_r_copy "$W/r/backup"
cres=$(compare bkr_r_copy "$W/r")
ok "R1 the workflow's compare step verifies a copy taken while the writer committed" "$(echo "$cres" | grep -q '^RESTORE VERIFIED' && echo yes)" "$(echo "$cres" | grep -E 'DIFFERENT|error' | head -5)"
IFS='|' read -r rb rp ob op <<<"$(pairs bkr_r_copy)"
ok "R2 cross-table: every booking in the copy has its payment and every payment its booking" "$( [ "$ob" = 0 ] && [ "$op" = 0 ] && [ "$rb" = "$rp" ] && echo yes)" "bookings $rb payments $rp orphans $ob/$op"
srcn=$(grep -E '^rows public.payments\|' "$W/r/source.txt" | cut -d'|' -f2); basen=$(q "$SRC" "select count(*) from payments")
ok "R3 the copy holds exactly the pairs the snapshot saw ($((srcn - basen))) and the writer committed more by the end ($committed)" \
   "$( [ $((srcn - basen)) = "$rp" ] && [ "$committed" -gt "$rp" ] && [ "$rp" -gt 0 ] && echo yes)" "snapshot $((srcn - basen)) copy $rp committed $committed"
want=$(q bkr_r "select count(*) || ' applied, last ' || coalesce(max(name), 'none') from staging_meta.applied where name ~ '^[0-9]{4}_[a-z0-9_]+[.]sql\$'")
ok "R4 the stage line is printed from the snapshot (as staging_meta.applied says: $want)" "$(echo "$out" | grep -qxF "source stage: $want" && echo yes)" "$(echo "$out" | grep 'source stage')"

# ===== C1: no shared snapshot (pg_dump alone, fingerprints afterwards, as before 28 Dec) =============================
mksrc bkr_c1; rm -f "$W/stop-c1"; echo 0 > "$W/count-c1"
writer bkr_c1 "$W/stop-c1" "$W/count-c1" & WP=$!
sleep 2; mkdir -p "$W/c1/backup"; chmod -R 777 "$W/c1"
EXCL='information_schema|pg_*|graphql|graphql_public|pgsodium|pgsodium_masks|pgtle|repack|tiger|tiger_data|timescaledb_*|_timescaledb_*|topology|vault|etl|extensions|pgbouncer|realtime|supabase_migrations|_analytics|_realtime|_supavisor'
$PGU env PGHOST=/var/run/postgresql PGPORT=5432 PGUSER=postgres PGPASSWORD= PGDATABASE=bkr_c1 INCLUDED_SCHEMAS='*' EXCLUDED_SCHEMAS="$EXCL" \
    EXTRA_FLAGS='--exclude-table "storage"."buckets_vectors" --exclude-table "storage"."vector_indexes"' \
    bash supabase/tests/ops/fixtures/supabase-cli-3.2.0/dump_data.sh > "$W/c1/backup/data.sql"
sleep 1
$PSQL -X -v ON_ERROR_STOP=1 -d bkr_c1 -f .github/scripts/db-snapshot.sql > "$W/c1/source.txt"
$PSQL -X -v ON_ERROR_STOP=1 -d bkr_c1 -f .github/scripts/db-security-detail.sql > "$W/c1/source-security.txt"
$PSQL -X -v ON_ERROR_STOP=1 -d bkr_c1 -f .github/scripts/db-security-restore.sql > "$W/c1/backup/security.sql"
touch "$W/stop-c1"; wait $WP
restore bkr_c1 bkr_c1_copy "$W/c1/backup"
cres=$(compare bkr_c1_copy "$W/c1")
ok "C1 control: without the shared snapshot the compare step refuses (writes between the dump and the fingerprints)" \
   "$(echo "$cres" | grep -q 'NOT kept' && ! echo "$cres" | grep -q '^RESTORE VERIFIED' && echo "$cres" | grep -qE '^DIFFERENT: (rows|data) public\.(payments|bookings|rehearsal_heartbeat)' && echo yes)" "$(echo "$cres" | tail -3)"
echo "$cres" | grep -E '^DIFFERENT' | sed 's/^/     /' | head -4

# ===== C2: bookings and payments dumped at different moments =========================================================
mksrc bkr_c2; rm -f "$W/stop-c2"; echo 0 > "$W/count-c2"
writer bkr_c2 "$W/stop-c2" "$W/count-c2" & WP=$!
sleep 2; mkdir -p "$W/c2/backup"
{ echo "SET session_replication_role = replica;"
  $PGU pg_dump --data-only -t public.payments -d bkr_c2
  sleep 2
  $PGU pg_dump --data-only -t public.bookings -d bkr_c2; } > "$W/c2/backup/data.sql"
touch "$W/stop-c2"; wait $WP
mksrc bkr_c2_copy
q bkr_c2_copy "alter table payments disable trigger all; alter table bookings disable trigger all; delete from payments; delete from bookings" >/dev/null 2>&1
$PSQL -X -q -d bkr_c2_copy -v ON_ERROR_STOP=1 -f "$W/c2/backup/data.sql" >/dev/null 2>&1 || true
IFS='|' read -r cb cp cob cop <<<"$(pairs bkr_c2_copy)"
ok "C2 control: per-table moments leave half-copied pairs, and the cross-table check finds them" "$( [ "$cob" -gt 0 ] && echo yes)" "bookings $cb payments $cp orphans $cob/$cop"

# ===== F: every failure ends the step with an error, and shows no password ===========================================
mksrc bkr_f; SECRET=pw-$(head -c 9 /dev/urandom | od -An -tx1 | tr -d ' \n')
$PSQL -X -q -d postgres -c "drop role if exists bkr_login" -c "create role bkr_login login superuser password '$SECRET'" >/dev/null
TCP() { echo "postgresql://bkr_login:$1@127.0.0.1:5432/bkr_f"; }
fstep() {   # fstep <case> <url> [NAME=VALUE ...]: the workflow's step; prints its output, returns its exit code
  local c=$1 u=$2; shift 2; mkdir -p "$W/$c/backup"; chmod -R 777 "$W/$c"
  (cd "$ROOT" && $PGU env SOURCE=staging STAGING_DB_URL="$u" LIVE_DB_URL= GITHUB_WORKSPACE="$ROOT" PATH="$PATH" "$@" bash -c "sed 's#/tmp#$W/$c#g' '$W/snapshot-step.sh' | bash" 2>&1)
}
refused() {   # refused <name> <rc> <output> <expected text>
  ok "$1" "$( [ "$2" != 0 ] && echo "$3" | grep -qiE "$4" && ! echo "$3" | grep -qF "$SECRET" && ! echo "$3" | grep -q '^data dumped from snapshot' && echo yes)" "rc $2: $(echo "$3" | tail -3 | sed "s/$SECRET/<PASSWORD SHOWN>/g")"
}
out=$(fstep f0 "$(TCP "$SECRET")"); rc=$?
ok "F0 (control) the same step, nothing wrong: it succeeds" "$( [ $rc = 0 ] && echo "$out" | grep -q '^data dumped from snapshot' && ! echo "$out" | grep -qF "$SECRET" && echo yes)" "rc $rc $(echo "$out" | tail -2)"
q bkr_f "create schema shadow; create function shadow.pg_export_snapshot() returns text language plpgsql as \$\$ begin raise exception 'cannot export a snapshot'; end \$\$; alter role bkr_login in database bkr_f set search_path = shadow, pg_catalog, public" >/dev/null
out=$(fstep f1 "$(TCP "$SECRET")"); refused "F1 the snapshot can't be shared" $? "$out" "snapshot session ended early"
q bkr_f "alter role bkr_login in database bkr_f reset search_path; drop schema shadow cascade; create table public.bkr_slow (t text); insert into bkr_slow select repeat(md5(g::text), 40) from generate_series(1, 400000) g" >/dev/null
( for _ in $(seq 1 400); do [ "$(q postgres "select count(*) from pg_stat_activity where datname = 'bkr_f' and query ilike 'copy%'")" != 0 ] && { q postgres "select pg_terminate_backend(pid) from pg_stat_activity where datname = 'bkr_f' and usename = 'bkr_login' and query not ilike 'copy%' and application_name = 'psql'" >/dev/null; touch "$W/cut"; break; }; sleep 0.02; done ) & CUT=$!
out=$(fstep f2 "$(TCP "$SECRET")"); rc=$?; wait $CUT
refused "F2 the snapshot's session is cut off during the dump ($( [ -e "$W/cut" ] && echo cut || echo 'NOT cut'))" $rc "$out" "snapshot session"
out=$(fstep f3 "$(TCP "$SECRET-wrong")"); refused "F3 the password is refused" $? "$out" "authentication failed"
mkdir -p "$W/old"; printf '#!/bin/sh\necho "pg_dump (PostgreSQL) 9.6.1"\n' > "$W/old/pg_dump"; chmod -R 755 "$W/old"
out=$(PATH="$W/old:$PATH" fstep f4 "$(TCP "$SECRET")"); refused "F4 pg_dump older than the server" $? "$out" "is older than the source"
out=$(fstep f5 "$(URL bkr_f)" REQUIRE_TLS=1); refused "F5 an unencrypted connection where TLS is required" $? "$out" "not encrypted and verified"
real=$(command -v pg_dump); mkdir -p "$W/half"; printf '#!/bin/bash\n[ "$1" = --version ] && exec %s --version\n%s "$@" | head -c 5000; exit 1\n' "$real" "$real" > "$W/half/pg_dump"; chmod -R 755 "$W/half"
out=$(PATH="$W/half:$PATH" fstep f6 "$(TCP "$SECRET")"); rc=$?
ok "F6 pg_dump fails part of the way ($(wc -c < "$W/f6/backup/data.sql" 2>/dev/null) bytes written): the step fails, no 'data dumped' line" "$( [ $rc != 0 ] && ! echo "$out" | grep -q '^data dumped' && [ -s "$W/f6/backup/data.sql" ] && echo yes)" "rc $rc"
$PSQL -X -q -d postgres -c "drop database if exists bkr_f with (force)" -c "drop role if exists bkr_login" >/dev/null 2>&1
# and in the workflow nothing runs after a failed step except the clean-up: no step is "if: always()" or "failure()" but that one
extra=$(python3 -I - <<'PY'
import yaml
w = yaml.safe_load(open(".github/workflows/db-backup.yml"))
print(", ".join(s.get("name") or s.get("uses", "?") for j in w["jobs"].values() for s in j["steps"] if any(k in str(s.get("if", "")) for k in ("always", "failure", "cancelled")) or s.get("continue-on-error")))
PY
)
ok "F7 after a failure only the clean-up runs" "$( [ "$extra" = "Remove everything unencrypted from the runner" ] && echo yes)" "$extra"

for d in bkr_r bkr_r_copy bkr_c1 bkr_c1_copy bkr_c2 bkr_c2_copy; do $PSQL -X -q -d postgres -c "drop database if exists $d with (force)" >/dev/null 2>&1; done
[ -n "${KEEP:-}" ] || rm -rf "$W"
echo "backup snapshot rehearsal: $pass passed, $fail failed"
[ "$fail" = 0 ]
