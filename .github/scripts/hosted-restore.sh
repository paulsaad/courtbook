#!/usr/bin/env bash
# Restores one of our verified backups into an EMPTY Supabase project and compares it with the backup's own counts and hashes.
#   hosted-restore.sh <target url> <directory with roles.sql schema.sql data.sql security.sql counts.txt> [<source-versions.txt>]
# Never production, never staging, never a database that already holds something. The same restore order and the same comparison
# as db-backup.yml, which proves each backup on GitHub's own machine; this proves it on a hosted project, with the time it takes.
set -uo pipefail
url=${1:?target url}; dir=${2:?backup directory}; ver=${3:-}; here=$(cd "$(dirname "$0")" && pwd); w=$(mktemp -d); trap 'rm -rf "$w"' EXIT
stop() { echo "::error::$1"; exit 1; }
case "$url" in *lgujfbwunokobjxlvpuf*|*pwznauyioqykdwodwpvx*) stop "the target is production or staging. Nothing done." ;; esac
for f in roles.sql schema.sql data.sql security.sql counts.txt; do [ -s "$dir/$f" ] || stop "$f is missing from the backup. Nothing done."; done
q() { psql "$url" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
if [ "${REQUIRE_TLS:-}" = 1 ]; then psql "$url" -X -c '\conninfo' 2>&1 | grep -qiE 'SSL connection \(protocol: |SSL Connection *\| *true' || stop "the connection is not encrypted and verified. Nothing done."; fi
if [ "${COMPARE_ONLY:-}" != 1 ]; then
have=$(q "select (select count(*) from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'v')) + (select count(*) from auth.users) + (select count(*) from storage.objects)") || stop "the target did not answer. Nothing done."
[ "$have" = 0 ] || stop "the target is not empty ($have tables, accounts or files). Nothing done."
t0=$(date +%s)
if [ -n "$ver" ]; then python3 -I "$here/backup-restore-precheck.py" "$dir" "$url" "$ver" || stop "the target's Auth or Storage version doesn't fit the backup. Nothing done."; fi
psql "$url" -X --single-transaction -v ON_ERROR_STOP=1 -f "$dir/roles.sql" -f "$dir/schema.sql" -c 'SET session_replication_role = replica' -f "$dir/data.sql" -c 'SET session_replication_role = origin' -f "$dir/security.sql" > "$w/log" 2>&1 \
  || { grep -m5 -E "ERROR|FATAL" "$w/log" | sed -E "s/\"[^\"]*\"/\"…\"/g; s/'[^']*'/'…'/g; s/=\([^)]*\)/=(…)/g" | cut -c1-200; stop "the restore failed and was rolled back as a whole: the target is still empty."; }
t1=$(date +%s); echo "restored in one transaction: $((t1 - t0)) s"
else t0=$(date +%s); t1=$t0; echo "compare only: nothing is written"; export PGOPTIONS="-c default_transaction_read_only=on"
# the practice of Supabase's own restore: the mark set after the daily backup must be gone again
[ "$(q "select to_regclass('public.restore_practice_mark') is null")" = t ] || stop "restore_practice_mark is still there: the daily backup was not restored."; fi
psql "$url" -X -v ON_ERROR_STOP=1 -f "$here/db-snapshot.sql" > "$w/restored.txt" || stop "the restored copy could not be read."
export LC_ALL=C; fails=0; n=0
volatile='^rows auth\.(sessions|refresh_tokens|audit_log_entries|flow_state|one_time_tokens|mfa_amr_claims|mfa_challenges)\|'
join -t'|' -a1 -a2 -e MISSING -o 0,1.2,2.2 <(sort -t'|' -k1,1 "$dir/counts.txt") <(sort -t'|' -k1,1 "$w/restored.txt") > "$w/cmp"
while IFS='|' read -r k a b; do n=$((n + 1)); [ "$a" = "$b" ] && continue
  if [ "$k" = "other server major version" ] && [ "$b" -ge "$a" ] 2>/dev/null; then echo "newer PostgreSQL on the target ($b >= $a)"
  elif grep -qE "$volatile" <<<"$k|"; then echo "changed during the dump (sign-in data): $k"
  elif [ "$a" = MISSING ] && [ "$b" = 0 ] && [ "${k#rows }" != "$k" ]; then echo "empty table only the target has: $k"
  else echo "DIFFERENT: $k backup=$a restored=$b"; fails=$((fails + 1)); fi
done < "$w/cmp"
echo "$n checks compared, $fails different"; [ "$n" -gt 100 ] || stop "too few checks: not a comparison."
[ "$fails" = 0 ] || stop "the restored copy differs from the backup."
# a rule that only works if indexes, constraints and rights came back too
q "do \$\$ begin if (select count(*) from pg_constraint where conname in ('no_double_booking_court', 'no_double_booking_coach') and contype = 'x' and convalidated) <> 2 then raise exception 'the double-booking rule is missing'; end if; if exists (select 1 from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' and not relrowsecurity) then raise exception 'a table without row security'; end if; end \$\$" || stop "a safety rule did not come back."
[ "${COMPARE_ONLY:-}" != 1 ] || { echo "IN-PLACE RESTORE VERIFIED: the project equals the backup again and the mark is gone"; exit 0; }
echo "HOSTED RESTORE VERIFIED: rows, data hashes, accounts, security settings and structure equal the backup; $((t1 - t0)) s to restore, $(($(date +%s) - t0)) s with the comparison"
