#!/usr/bin/env bash
# Backup completeness and restore rehearsal for the 0.9.0 club platform (campaign III, 11 Dec). LOCAL ONLY: the source
# is a scratch copy of club090 (build.sh; DRAFT_0144=1 for the hardened stage), dumped with pg_dump (custom format, the
# same engine the Supabase CLI dump uses) and restored with pg_restore into a new database, then compared object by
# object and row by row, and the 0.9.0 rules are exercised on the restored copy (not only their definitions).
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/backup_restore.sh
#   CONTROL=nodata    restore the schema only            → R4 and B1 must FAIL
#   CONTROL=notrigger restore without the ledger trigger → R1 and B3 must FAIL
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=club090_bk_src; DST=club090_bk_restored; status=0
. supabase/tests/lib/mutate.sh   # review of #441 at 84c9c0d6: a planted defect that does not apply stops the suite
PGU=${PGUSER_CMD:-sudo -u postgres}
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
$PSQL -q -X -d postgres -c "drop database if exists $SRC" -c "create database $SRC template ${SOURCE:-club090}" >/dev/null 2>&1 || { echo "needs club090 (build.sh)"; exit 2; }
trap '$PSQL -q -X -d postgres -c "drop database if exists $SRC" -c "drop database if exists $DST" >/dev/null 2>&1; rm -f /tmp/club090_bk.dump' EXIT
$PGU pg_dump -Fc -f /tmp/club090_bk.dump $SRC || { echo "pg_dump failed"; exit 2; }
$PSQL -q -X -d postgres -c "drop database if exists $DST" -c "create database $DST" >/dev/null
extra=""; [ "${CONTROL:-}" = nodata ] && extra="--schema-only" && mutate_note "nodata: the restore takes the schema only" test "$extra" = --schema-only
$PGU pg_restore --exit-on-error $extra -d $DST /tmp/club090_bk.dump 2>/tmp/club090_bk_restore.log || { tail -5 /tmp/club090_bk_restore.log; bad "R0 pg_restore failed"; exit 1; }
[ "${CONTROL:-}" = notrigger ] && mutate_sql $DST notrigger "drop trigger if exists club_ledger_immutable on club_ledger" "select not exists (select 1 from pg_trigger where tgname = 'club_ledger_immutable')"
mutation_required
ok "R0 dumped $(du -h /tmp/club090_bk.dump | cut -f1) and restored, no error"
same() { local a b; a=$($PSQL -X -q -At -d $SRC -c "$2" 2>&1); b=$($PSQL -X -q -At -d $DST -c "$2" 2>&1)
  if [ "$a" = "$b" ] && [ -n "$a" ]; then ok "$1"; else bad "$1" "$(diff <(echo "$a") <(echo "$b") | head -4)"; fi; }
fp() { $PSQL -X -q -At -d "$1" -f supabase/tests/schema_fingerprint.sql 2>&1; }
d=$(diff <(fp $SRC) <(fp $DST) | head -4)
[ -z "$d" ] && ok "R1 schema identical: $(fp $SRC | wc -l) objects by definition hash" || bad "R1 schema differs" "$d"
same "R2 row-level security on the same tables" "select string_agg(relname || ':' || relrowsecurity || relforcerowsecurity, ',' order by relname) from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r'"
same "R3 function grants identical in effect (0144's revocations included)" "select md5(string_agg(x, ',' order by x)) from (select p.oid::regprocedure::text || ':' || case when a.grantee = 0 then 'PUBLIC' else a.grantee::regrole::text end || ':' || a.privilege_type x from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.pronamespace = 'public'::regnamespace) z"
same "R4 every table has the same rows (count and content hash, public and auth)" "select string_agg(t || '=' || n || ':' || h, ',' order by t) from (
  select c.oid::regclass::text t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text n,
         (xpath('/row/h/text()', query_to_xml(format('select md5(coalesce(string_agg(x::text, ''|'' order by x::text), '''')) h from %s x', c.oid::regclass), false, true, '')))[1]::text h
    from pg_class c where c.relkind = 'r' and c.relnamespace in ('public'::regnamespace, 'auth'::regnamespace)) z"
same "R5 the 0.9.0 tables are all there, each with its rows (ledger, drawers, notes, proposals, access log, invitations, transfers, hours)" "select string_agg(t || '=' || n, ',' order by t) from (select c.relname t, (xpath('/row/n/text()', query_to_xml(format('select count(*) n from %s', c.oid::regclass), false, true, '')))[1]::text n from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and c.relname in ('club_ledger', 'cash_sessions', 'booking_notes', 'booking_proposals', 'club_access_log', 'club_invitations', 'club_ownership_transfers', 'club_weekly_hours', 'club_date_hours', 'club_staff', 'club_payouts')) z"
same "R8 every constraint validated, every trigger in the same state" "select string_agg(conname || convalidated, ',' order by conrelid::regclass::text, conname) || '|' || (select string_agg(tgname || tgenabled, ',' order by tgrelid::regclass::text, tgname) from pg_trigger where not tgisinternal) from pg_constraint where connamespace = 'public'::regnamespace"
same "R9 sequences and identity columns resume where they were" "select string_agg(schemaname || '.' || sequencename || '=' || coalesce(last_value, 0), ',' order by sequencename) from pg_sequences"
same "R10 app settings (D-A1 refused, decided values, switches) identical" "select string_agg(key || '=' || value, ',' order by key) from app_settings"
# behaviour on the restored copy
same "B1 every booking's money (booking_money: due, paid, refunded, waived, owed) identical" "select md5(string_agg(b.id || ':' || row(m.*)::text, ',' order by b.id)) from bookings b cross join lateral booking_money(b.id) m"
r=$($PSQL -X -q -At -d $DST -c "update club_ledger set amount_cents = amount_cents + 1 where id = (select min(id) from club_ledger)" 2>&1)
echo "$r" | grep -q "ledger_append_only" && ok "B3 the restored desk ledger is still append-only (an update is refused)" || bad "B3 ledger append-only" "$r"
CED=c9000000-0000-4000-8000-0000000c0001; REC=c9000000-0000-4000-8000-00000000a003; ADM=c9000000-0000-4000-8000-00000000a005
as() { $PSQL -X -q -At -d $DST -c "begin; set local role authenticated; set local request.jwt.claim.sub = '$1'; $2; rollback;" 2>&1 | grep -vE '^(BEGIN|ROLLBACK|SET)$' | sed 's/^.*ERROR:  /ERR /' | head -1; }
B=$($PSQL -X -q -At -d $DST -c "select b.id from bookings b cross join lateral booking_money(b.id) m where b.club_id = '$CED' and b.status = 'confirmed' and m.outstanding_cents >= 100 limit 1")
read -r BO BR <<< "$($PSQL -X -q -At -F' ' -d $DST -c "select (select outstanding_cents from booking_money('$B')), (select count(*) from club_ledger where booking_id = '$B')")"
pay=$(as $REC "select (record_reception_payment('$B', 100, 'card', 'b0b0b0b0-0000-4000-8000-000000000001', $BO, $BR)).replayed")
[ "$pay" = f ] && ok "B4 a receptionist records a desk payment on the restored copy (functions, grants, ranks live)" || bad "B4 desk payment" "$pay"
od3=$(as $ADM "select count(*) from club_period_report('$CED', (now() at time zone 'Asia/Beirut')::date, (now() at time zone 'Asia/Beirut')::date)")
[ "$od3" = "ERR forbidden" ] && ok "B5 OD-3 after restore: the platform admin is refused the club's money report" || bad "B5 OD-3" "$od3"
pub=$(as $ADM "update clubs set active = true where id = 'c9000000-0000-4000-8000-0000000c0003'")
echo "$pub" | grep -qE "club_not_approved|club_not_ready" && ok "B6 the publication guard after restore: an unfinished club cannot be published ($pub)" || bad "B6 publication guard" "$pub"
echo; [ $status = 0 ] && echo "CLUB090 BACKUP/RESTORE: PASS" || echo "CLUB090 BACKUP/RESTORE: FAIL"
exit $status
