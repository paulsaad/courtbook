#!/usr/bin/env bash
# WS18 (overnight 14 Dec): disaster-recovery FAULT rehearsal, local and synthetic only (club090: build.sh DRAFT_0144=1).
# restore_rehearsal_090.sh proves the good path (encrypted backup -> decrypt -> restore -> independent verification).
# This proves the bad paths are DETECTED and never mistaken for a good restore:
#   D1 lost application database: dropped, restored from the encrypted backup, bookings/ledger/staff/games identical
#   D2 corrupted backup (one byte changed inside the encrypted file): gpg refuses it; nothing is restored
#   D3 missing backup: the procedure stops at the first step
#   D4 wrong decryption passphrase: gpg refuses; nothing is restored
#   D5 partial backup (plain-SQL data cut at a line boundary, as db-backup.yml's format): restores with NO error; the
#      recorded checksum and the count comparison are what detect it
#   (interrupted migration: NOT here: club090/migration_interrupt.sh kills each of the 14 real files before COMMIT and
#    proves the database unchanged and the re-run good; it is run alongside this suite)
#   D7 restored database, relationships: no booking without its club/court, no ledger row without its booking, no
#      game player without the game, no chat message without its game, every staff row points at a profile
#   D8 storage objects are NOT in a database backup: club_media rows survive, the files themselves do not (the website
#      falls back to initials: ClubPhoto / ClubLogo); recorded, not "recovered"
# LOCAL ONLY.  PSQL="sudo -u postgres psql" bash supabase/tests/ops/dr_faults_ws18.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090_dr_src; DST=club090_dr_dst; W=$(mktemp -d); chmod 777 "$W"
n=0; f=0; ok() { n=$((n+1)); if [ "$2" = 1 ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1${3:+ — $3}"; fi; }
cleanup() { $PSQL -X -q -d postgres -c "drop database if exists $SRC" -c "drop database if exists $DST" -c "drop database if exists ${DST}2" >/dev/null 2>&1; rm -rf "$W"; }
trap cleanup EXIT
$PSQL -X -q -d postgres -c "drop database if exists $SRC" -c "create database $SRC template club090" >/dev/null 2>&1 || { echo "needs club090 (build.sh)"; exit 2; }
PASS="ws18-$(head -c 12 /dev/urandom | od -An -tx1 | tr -d ' \n')"
fp() { $PSQL -X -At -d "$1" -f supabase/tests/schema_fingerprint.sql 2>/dev/null | md5sum | cut -c1-32; }
counts() { $PSQL -X -At -d "$1" -c "select (select count(*) from bookings)||'/'||(select count(*) from club_ledger)||'/'||(select count(*) from club_staff)||'/'||(select count(*) from cash_sessions)||'/'||(select count(*) from matches)||'/'||(select count(*) from profiles)"; }
hashes() { $PSQL -X -At -d "$1" -c "select md5(string_agg(t::text, '|' order by t::text)) from (select id, status, start_at, court_id from bookings) t" ; }
# the backup, as db-backup.yml keeps it: a dump, encrypted with AES-256 by gpg, the passphrase on standard input
sudo -u postgres pg_dump -Fc "$SRC" > "$W/dump.pgc"
printf '%s' "$PASS" | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o "$W/backup.gpg" "$W/dump.pgc"
SRC_COUNTS=$(counts $SRC); SRC_HASH=$(hashes $SRC); SRC_FP=$(fp $SRC)
restore() {   # restore FILE PASSPHRASE DB -> 0 only if decryption AND restore both succeed
  local file=$1 pass=$2 db=$3
  [ -f "$file" ] || { echo "   backup file missing: stop"; return 3; }
  printf '%s' "$pass" | gpg --batch --quiet --pinentry-mode loopback --passphrase-fd 0 -d -o "$W/restore.pgc" "$file" 2>"$W/gpg.err" || { echo "   gpg refused: $(head -c 120 "$W/gpg.err" | tr '\n' ' ')"; rm -f "$W/restore.pgc"; return 4; }
  $PSQL -X -q -d postgres -c "drop database if exists $db" -c "create database $db" >/dev/null
  chmod 644 "$W/restore.pgc"; sudo -u postgres pg_restore -d "$db" --no-owner "$W/restore.pgc" 2>"$W/restore.err"
}
# D1
$PSQL -X -q -d postgres -c "drop database if exists $DST" >/dev/null
restore "$W/backup.gpg" "$PASS" $DST; rc=$?
ok "D1 the lost database is restored from the encrypted backup (gpg + pg_restore succeed)" $([ $rc = 0 ] && echo 1 || echo 0) "rc=$rc $(head -c 200 "$W/restore.err")"
ok "D1 bookings, ledger, staff, drawers, games and profiles: the same counts ($SRC_COUNTS)" $([ "$(counts $DST)" = "$SRC_COUNTS" ] && echo 1 || echo 0) "$(counts $DST)"
ok "D1 every booking row identical (id, status, time, court)" $([ "$(hashes $DST)" = "$SRC_HASH" ] && echo 1 || echo 0)
ok "D1 the restored schema has the same fingerprint as the source" $([ "$(fp $DST)" = "$SRC_FP" ] && echo 1 || echo 0)
# D7 relationships in the restored copy
orph=$($PSQL -X -At -d $DST -c "select (select count(*) from bookings b where not exists (select 1 from clubs c where c.id = b.club_id))
  + (select count(*) from bookings b where b.court_id is not null and not exists (select 1 from courts k where k.id = b.court_id))
  + (select count(*) from club_ledger l where l.booking_id is not null and not exists (select 1 from bookings b where b.id = l.booking_id))
  + (select count(*) from match_players p where not exists (select 1 from matches m where m.id = p.match_id))
  + (select count(*) from match_messages x where not exists (select 1 from matches m where m.id = x.match_id))
  + (select count(*) from club_staff s where not exists (select 1 from profiles p where p.id = s.profile_id))")
ok "D7 restored relationships: no orphaned booking, ledger row, game player, chat message or staff row" $([ "$orph" = 0 ] && echo 1 || echo 0) "$orph orphans"
pol=$($PSQL -X -At -d $DST -c "select count(*) from pg_policies where schemaname = 'public'")/$($PSQL -X -At -d $DST -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef")
spol=$($PSQL -X -At -d $SRC -c "select count(*) from pg_policies where schemaname = 'public'")/$($PSQL -X -At -d $SRC -c "select count(*) from pg_proc where pronamespace = 'public'::regnamespace and prosecdef")
ok "D7 the restored copy keeps every policy and SECURITY DEFINER function (policies/functions $spol)" $([ "$pol" = "$spol" ] && echo 1 || echo 0) "$pol"
# D2 one byte changed in the middle of the encrypted file
cp "$W/backup.gpg" "$W/corrupt.gpg"; sz=$(stat -c %s "$W/corrupt.gpg"); printf '\xff' | dd of="$W/corrupt.gpg" bs=1 seek=$((sz / 2)) conv=notrunc status=none
restore "$W/corrupt.gpg" "$PASS" ${DST}2 >/dev/null; rc=$?
ok "D2 a corrupted backup is refused by gpg (integrity check), nothing is restored" $([ $rc = 4 ] && echo 1 || echo 0) "rc=$rc"
# D3 missing
restore "$W/nothing.gpg" "$PASS" ${DST}2 >/dev/null; rc=$?
ok "D3 a missing backup stops the procedure before anything is touched" $([ $rc = 3 ] && echo 1 || echo 0) "rc=$rc"
# D4 wrong passphrase
restore "$W/backup.gpg" "not-the-passphrase" ${DST}2 >/dev/null; rc=$?
ok "D4 a wrong passphrase is refused by gpg, nothing is restored" $([ $rc = 4 ] && echo 1 || echo 0) "rc=$rc"
# D5 partial backup. The workflow's backup is PLAIN SQL (supabase db dump: roles.sql, schema.sql, data.sql), so the
# realistic partial file is data.sql cut at a line boundary. Finding: psql restores such a file WITHOUT any error (every
# statement it holds is complete); only the recorded checksum and the count comparison against the source snapshot
# (db-backup.yml steps 2 and 7) reveal it. Both checks are therefore mandatory in the restore procedure.
sudo -u postgres pg_dump --schema-only "$SRC" > "$W/schema.sql"; sudo -u postgres pg_dump --data-only "$SRC" > "$W/data.sql"
DATA_SHA=$(sha256sum "$W/data.sql" | cut -c1-64)
L=$(wc -l < "$W/data.sql"); cut=$(awk -v n=$((L * 6 / 10)) 'NR > n && /^\\\.$/ { print NR; exit }' "$W/data.sql")
head -n "$cut" "$W/data.sql" > "$W/data_partial.sql"; chmod 644 "$W"/*.sql
$PSQL -X -q -d postgres -c "drop database if exists ${DST}2" -c "create database ${DST}2" >/dev/null
$PSQL -X -q -d ${DST}2 -f "$W/schema.sql" >/dev/null 2>&1
$PSQL -X -q -v ON_ERROR_STOP=1 -d ${DST}2 -c "set session_replication_role = replica" -f "$W/data_partial.sql" >/dev/null 2>"$W/partial.err"; rc=$?
got=$(counts ${DST}2 2>/dev/null || echo none)
ok "D5 (finding) data.sql cut after a complete COPY block restores with NO error (psql rc=$rc): success alone proves nothing" $([ $rc = 0 ] && echo 1 || echo 0)
ok "D5 the recorded sha256 of data.sql does not match the partial file: detected before restoring" $([ "$(sha256sum "$W/data_partial.sql" | cut -c1-64)" != "$DATA_SHA" ] && echo 1 || echo 0)
ok "D5 the count comparison against the source snapshot finds the restore incomplete" $([ "$got" != "$SRC_COUNTS" ] && echo 1 || echo 0) "restored $got, source $SRC_COUNTS"
# D8 storage objects
media=$($PSQL -X -At -d $DST -c "select count(*) from club_media where path is not null")
ok "D8 club_media rows survive the database restore ($media with a storage path); the FILES are not in a database backup (recorded)" $([ "${media:-x}" != x ] && echo 1 || echo 0)
echo "$((n - f)) of $n checks passed"; [ $f = 0 ]
