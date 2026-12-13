#!/usr/bin/env bash
# Restore a KEPT backup (courtbook-<source>-<date>.tar.gpg from the db-backup workflow) into a SCRATCH database, the
# way the workflow's own verified restore does it: one transaction for roles, schema, data and permissions. Never into
# live or staging: the target must be an empty database that is not a Supabase project of ours.
#   restore-kept-backup.sh <file.tar.gpg> <expected sha256> <target database URL>
# The passphrase is read from the terminal (or BACKUP_PASSPHRASE_FD=<fd>); it is never an argument.
# Exit 0 restored; 1 refused before touching the target; 2 the restore failed and was rolled back (target as before).
set -u
f=${1:?file}; want=${2:?expected sha256}; target=${3:?target database URL}
LIVE_REF=lgujfbwunokobjxlvpuf; STAGING_REF=pwznauyioqykdwodwpvx
die() { echo "REFUSED: $*"; exit 1; }
[ -r "$f" ] || die "cannot read $f"
got=$(sha256sum "$f" | cut -d' ' -f1)
[ "$got" = "$want" ] || die "sha256 $got is not the recorded $want (incomplete or altered download): nothing decrypted"
case "$target" in *"$LIVE_REF"*|*"$STAGING_REF"*|*supabase.co*|*supabase.com*) die "the target is a Supabase project (live, staging or another): restore only into a scratch database";; esac
n=$(psql "$target" -X -At -c "select count(*) from pg_tables where schemaname not in ('pg_catalog', 'information_schema')" 2>/dev/null) \
  || die "cannot read the target database"
[ "$n" = 0 ] || die "the target is not empty ($n tables): a restore goes only into an empty scratch database"
w=$(mktemp -d); trap 'rm -rf "$w"' EXIT; chmod 700 "$w"
if [ -n "${BACKUP_PASSPHRASE_FD:-}" ]; then pfd=$BACKUP_PASSPHRASE_FD
else read -rs -p "passphrase: " pp; echo; exec 3< <(printf '%s' "$pp"); unset pp; pfd=3; fi
gpg --batch --quiet --pinentry-mode loopback --passphrase-fd "$pfd" -d "$f" > "$w/backup.tar" 2> "$w/gpg.err" \
  || die "decryption failed ($(grep -m1 -oE 'decryption failed: [A-Za-z ]+|bad key|invalid packet|unexpected EOF|Bad session key|MDC[^.]*' "$w/gpg.err" || echo 'see gpg')): wrong passphrase or damaged file"
tar -C "$w" -xf "$w/backup.tar" 2>/dev/null || die "the decrypted archive is unreadable"
for p in roles.sql schema.sql data.sql security.sql counts.txt; do [ -s "$w/backup/$p" ] || die "backup/$p is missing or empty"; done
cd "$w/backup" || exit 2
if psql "$target" -X --single-transaction -v ON_ERROR_STOP=1 -q -f roles.sql -f schema.sql -c 'SET session_replication_role = replica' \
     -f data.sql -c 'SET session_replication_role = origin' -f security.sql > "$w/restore.log" 2>&1; then
  echo "restored in one transaction (roles, schema, data, permissions); next: compare with counts.txt and the census"
  exit 0
fi
echo "RESTORE FAILED, rolled back (the target is as before): $(grep -m1 -E 'ERROR|FATAL' "$w/restore.log" | sed -E "s/'[^']*'/'…'/g" | cut -c1-160)"
exit 2
