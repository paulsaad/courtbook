#!/usr/bin/env bash
# WS2 (13 Dec): restore rehearsal of a 0.9.0 database with an INDEPENDENT verification. LOCAL ONLY. The source is a
# scratch build of the full 0.9.0 stage with the synthetic clubs (club090 build.sh, DRAFT_0144=1: bookings, ledger,
# drawers, notes, staff, access log). The backup is taken, encrypted and decrypted as db-backup.yml keeps it (AES-256,
# gpg, passphrase on standard input), restored into a new database from the DECRYPTED copy, and verified by a method
# that shares no code with the workflow's own comparison (db-snapshot.sql / backup-compare.py):
#   V1 the decrypted file is byte for byte the dump (sha256)
#   V2 every table of every non-system schema: the same row count AND the same hash of all rows (each row as text,
#      sorted), source vs restored
#   V3 the structure (functions, tables, columns, constraints, indexes, policies, triggers) and the EFFECTIVE privileges
#      of every object are identical (V3a, V3b)
#   V4 the settings table is identical, key by key
#   V5 the restored copy still enforces: the ledger refuses an edit, and a player cannot read another club's money
# Controls (each must make the named check FAIL, and must be proven applied):
#   CONTROL=row     one ledger row is removed from the restored copy (bypassing its trigger)   -> V2 FAIL
#   CONTROL=grant   one function grant is changed on the restored copy                        -> V3b FAIL
#   PSQL="sudo -u postgres psql" bash supabase/tests/ops/restore_rehearsal_090.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090_rr_src; DST=club090_rr_dst; PGU=${PGUSER_CMD:-sudo -u postgres}
. supabase/tests/lib/mutate.sh
n=0; fails=0; W=$(mktemp -d); chmod 777 "$W"
chk() { n=$((n+1)); if [ "$2" = "$3" ] && [ -n "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
trap '$PSQL -q -X -d postgres -c "drop database if exists $SRC" -c "drop database if exists $DST" >/dev/null 2>&1; rm -rf "$W"' EXIT
DRAFT_0144=1 PSQL="$PSQL" bash supabase/tests/club090/build.sh $SRC >/dev/null || { echo "SETUP: build failed"; exit 2; }
echo "source: $($PSQL -X -At -d $SRC -c "select (select count(*) from bookings) || ' bookings, ' || (select count(*) from club_ledger) || ' ledger rows, ' || (select count(*) from club_staff) || ' members, ' || (select count(*) from clubs) || ' clubs'")"
$PGU pg_dump -Fc -f $W/b.dump $SRC || { echo "SETUP: pg_dump"; exit 2; }
PASS=$(openssl rand -hex 32)
printf '%s' "$PASS" | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 --symmetric --cipher-algo AES256 -o $W/b.dump.gpg $W/b.dump
printf '%s' "$PASS" | gpg --batch --yes --quiet --pinentry-mode loopback --passphrase-fd 0 -d -o $W/b.restored.dump $W/b.dump.gpg
chk "V1 the decrypted file is byte for byte the dump ($(du -h $W/b.dump | cut -f1), AES-256)" "$(sha256sum < $W/b.restored.dump)" "$(sha256sum < $W/b.dump)"
$PSQL -q -X -d postgres -c "drop database if exists $DST" -c "create database $DST" >/dev/null
$PGU pg_restore --exit-on-error -d $DST $W/b.restored.dump 2>$W/restore.log || { tail -3 $W/restore.log; echo "FAIL R0 restore"; exit 1; }
case "${CONTROL:-}" in
  row) mutate_sql $DST row "set session_replication_role = replica; delete from club_ledger where id = (select min(id) from club_ledger)" \
         "select (select count(*) from club_ledger) = $($PSQL -X -At -d $SRC -c 'select count(*) - 1 from club_ledger')" ;;
  grant) mutate_sql $DST grant "grant execute on function phone_digits_match(text, text) to authenticated" \
         "select has_function_privilege('authenticated', 'phone_digits_match(text,text)', 'execute')" ;;
esac
mutation_required
# V2: every table, every non-system schema; each row as text, sorted, hashed (no code shared with db-snapshot.sql)
CENSUS="select n.nspname || '.' || c.relname, (xpath('/row/c/text()', x))[1]::text, coalesce((xpath('/row/h/text()', x))[1]::text, '-')
  from pg_class c join pg_namespace n on n.oid = c.relnamespace
  cross join lateral query_to_xml(format('select count(*) as c, md5(string_agg(t::text, E''\\n'' order by t::text)) as h from %I.%I t', n.nspname, c.relname), false, true, '') x
 where c.relkind in ('r', 'p') and n.nspname not in ('pg_catalog', 'information_schema', 'pg_toast') and n.nspname not like 'pg_temp%'
 order by 1"
$PSQL -X -At -d $SRC -c "$CENSUS" > $W/src.census; $PSQL -X -At -d $DST -c "$CENSUS" > $W/dst.census
d=$(diff $W/src.census $W/dst.census | grep '^[<>]' | head -4 | tr '\n' ' ')
chk "V2 every table ($(wc -l < $W/src.census) in $(cut -d. -f1 $W/src.census | sort -u | paste -sd' ' -)): same row count and same hash of all rows ($(awk -F'|' '{s+=$2} END {print s}' $W/src.census) rows)" "${d:-identical}" identical
FP=supabase/tools/attest/schema_fingerprint.sql
# V3a: the attest fingerprint's parts except raw table ACL text; pg_dump writes no GRANT for a table whose ACL is
# exactly its owner's default, so a table that had "postgres=arwdDxt/postgres" comes back with a NULL ACL: the same
# rights, a different text (found 13 Dec: 11 tables). V3b therefore compares EFFECTIVE privileges (aclexplode over
# coalesce(acl, acldefault)) of every table, view, sequence and function, for every grantee.
STRUCT="select md5(concat_ws('#',
  (select string_agg(x, '|' order by x) from (select p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) x from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')) a),
  (select string_agg(x, '|' order by x) from (select c.relname::text || c.relkind::text || c.relrowsecurity::text || c.relforcerowsecurity::text x from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')) a),
  (select string_agg(x, '|' order by x) from (select c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), '') x from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and a.attnum > 0 and not a.attisdropped) a),
  (select string_agg(x, '|' order by x) from (select conrelid::regclass::text || conname::text || pg_get_constraintdef(oid) x from pg_constraint where connamespace = 'public'::regnamespace) a),
  (select string_agg(x, '|' order by x) from (select pg_get_indexdef(i.indexrelid) x from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace) a),
  (select string_agg(x, '|' order by x) from (select tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text x from pg_policies where schemaname = 'public') a),
  (select string_agg(x, '|' order by x) from (select tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text x from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace) a)))"
EFFECTIVE="select md5(string_agg(x, '|' order by x)) from (
  select 'R ' || c.relname || ' ' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ' ' || a.privilege_type x
    from pg_class c, aclexplode(coalesce(c.relacl, acldefault('r', c.relowner))) a where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm')
  union all select 'S ' || c.relname || ' ' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ' ' || a.privilege_type
    from pg_class c, aclexplode(coalesce(c.relacl, acldefault('s', c.relowner))) a where c.relnamespace = 'public'::regnamespace and c.relkind = 'S'
  union all select 'F ' || p.oid::regprocedure || ' ' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ' ' || a.privilege_type
    from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = 'public'::regnamespace) z"
chk "V3a structure identical (functions, tables and row security, columns, constraints, indexes, policies, triggers)" "$($PSQL -X -At -d $DST -c "$STRUCT")" "$($PSQL -X -At -d $SRC -c "$STRUCT")"
chk "V3b effective privileges identical (every table, view, sequence and function, every grantee)" "$($PSQL -X -At -d $DST -c "$EFFECTIVE")" "$($PSQL -X -At -d $SRC -c "$EFFECTIVE")"
raw=$(diff <($PSQL -X -At -d $SRC -c "select relname || coalesce(array_to_string(relacl, ','), '') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m') order by 1") <($PSQL -X -At -d $DST -c "select relname || coalesce(array_to_string(relacl, ','), '') from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','p','v','m') order by 1") | grep -c '^<')
echo "     (information: $raw table(s) whose owner-only ACL text came back as the default; same rights, see V3b. The attest fingerprint (raw ACL text) differs for that reason only)"
chk "V4 settings identical, key by key" "$($PSQL -X -At -d $DST -c "select md5(string_agg(key || '=' || value, ';' order by key)) from app_settings")" "$($PSQL -X -At -d $SRC -c "select md5(string_agg(key || '=' || value, ';' order by key)) from app_settings")"
e=$($PSQL -X -At -d $DST -c "update club_ledger set amount = amount where id = (select min(id) from club_ledger)" 2>&1 | grep -m1 -o 'ERROR.*' | cut -c1-60)
chk "V5a the restored ledger refuses an edit" "$([ -n "$e" ] && echo refused || echo accepted)" refused
P=$($PSQL -X -At -d $DST -c "select player_id from bookings where player_id is not null limit 1")
r=$($PSQL -X -At -d $DST -c "set role authenticated; set request.jwt.claim.sub = '$P'; select count(*) from club_ledger" 2>&1 | grep -c 'permission denied')
chk "V5b a player cannot read the ledger on the restored copy" "$r" 1
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "RESTORE REHEARSAL 090: PASS" || echo "RESTORE REHEARSAL 090: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
