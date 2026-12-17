#!/usr/bin/env bash
# WS13 (16 Dec night): the s9 release's backup and recovery path, rehearsed locally from the stage staging is at (0149,
# club090_base = the 0.9.0 s8 stage with the fixture clubs). LOCAL ONLY: never staging.
#   B1 a full dump of the 0149 database restores to the same schema (fingerprint; or, where pg_dump normalises an owner-only
#      ACL, the same objects and effective privileges) and the same row counts
#   B2 0150-0153 applied in order on the RESTORED copy, each in one transaction: the same schema as a direct s9 build
#      (club090, the fingerprint in backend-manifest-0150.json)
#   B3 the recovery of last resort: restoring the 0149 dump over a fresh database gives back 0149 exactly (ae0d9b04),
#      data included; nothing of s9 remains
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/s9_backup_restore.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; BASE=${BASE:-club090_base}; R=s9_restore_q; R2=s9_restore_back_q; D=/tmp/s9_backup_0149.dump
trap '$PSQL -X -q -d postgres -c "drop database if exists $R" -c "drop database if exists $R2" >/dev/null 2>&1; sudo rm -f $D' EXIT
FPQ=supabase/tools/attest/schema_fingerprint.sql
fp() { $PSQL -X -At -d $1 -f $FPQ 2>/dev/null | sed -n 's/^schema //p'; }
# pg_dump does not write an ACL equal to the owner's default; a table whose ACL is exactly "owner only" written out
# (apple_tokens, after its revokes) comes back as the default, which grants the same. Compared per object, with the
# effective privileges of anon, authenticated and service_role, so that is the only difference allowed.
norm() { $PSQL -X -At -d $1 -c "select c.relname || ':' || coalesce(case when c.relacl = acldefault('r', c.relowner) then null else array_to_string(c.relacl, ',') end, 'default')
         || ':' || has_table_privilege('anon', c.oid, 'select') || has_table_privilege('authenticated', c.oid, 'select,insert,update,delete') || has_table_privilege('service_role', c.oid, 'select')
         from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m') order by 1" | md5sum | cut -c1-32
       # and everything else the fingerprint covers besides functions and policies (compared by the part lines)
       $PSQL -X -At -d $1 -c "select x from (select conrelid::regclass::text || conname::text || pg_get_constraintdef(oid) x from pg_constraint where connamespace = 'public'::regnamespace
           union all select pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace
           union all select tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text from pg_trigger t join pg_class c on c.oid = t.tgrelid where not t.tgisinternal and c.relnamespace = 'public'::regnamespace
           union all select c.relname || '.' || a.attname || format_type(a.atttypid, a.atttypmod) || a.attnotnull || coalesce(pg_get_expr(d.adbin, d.adrelid), '') from pg_attribute a join pg_class c on c.oid = a.attrelid
             left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m') and a.attnum > 0 and not a.attisdropped
           union all select c.relname || c.relkind || c.relrowsecurity from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','p','v','m')) z order by 1" | md5sum | cut -c1-32; }
same() { # two databases: equal fingerprint, or differing only by owner-default ACLs with equal effective privileges
  [ "$(fp $1)" = "$(fp $2)" ] && return 0
  local d; d=$(diff <($PSQL -X -At -d $1 -f $FPQ | grep -v '^schema') <($PSQL -X -At -d $2 -f $FPQ | grep -v '^schema'))
  [ -z "$d" ] && [ "$(norm $1)" = "$(norm $2)" ]; }
rows() { $PSQL -X -At -d $1 -c "select string_agg(t || '=' || n, ' ' order by t) from (select 'bookings' t, count(*) n from bookings union all select 'clubs', count(*) from clubs union all select 'profiles', count(*) from profiles union all select 'club_staff', count(*) from club_staff union all select 'club_ledger', count(*) from club_ledger) x"; }
pass=0; fail=0
ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
F0=$(fp $BASE); N0=$(rows $BASE)
sudo -u postgres pg_dump -Fc -d $BASE -f $D || exit 2
for db in $R $R2; do $PSQL -X -q -d postgres -c "drop database if exists $db" -c "create database $db" >/dev/null 2>&1; done
sudo -u postgres pg_restore -d $R $D >/tmp/s9_restore.log 2>&1; sudo -u postgres pg_restore -d $R2 $D >>/tmp/s9_restore.log 2>&1
ok "B1 the 0149 dump restores to the same schema ($F0) and rows ($N0)" "$( [ -n "$F0" ] && same $BASE $R && [ "$(rows $R)" = "$N0" ] && echo yes)" "$(fp $R) / $(rows $R)"
e=""; for f in supabase/migrations/015[0-3]_*.sql; do $PSQL -X -q -d $R -v ON_ERROR_STOP=1 -1 -f $f >/dev/null 2>&1 || e="$e $f"; done
WANT=$(python3 -c "import json; print(json.load(open('docs/club/090/backend-manifest-0150.json'))['schema']['after_local_build'])")
ok "B2 0150-0153 applied in order on the restored copy: the reviewed s9 schema ($WANT); rows kept" "$( [ -z "$e" ] && [ "$(fp ${S9REF:-club090})" = "$WANT" ] && same ${S9REF:-club090} $R && [ "$(rows $R)" = "$N0" ] && echo yes)" "$e / $(fp $R) / $(rows $R)"
ok "B3 restoring the 0149 dump instead gives back 0149 exactly (schema and rows); no s9 object" \
   "$( same $BASE $R2 && [ "$(rows $R2)" = "$N0" ] && [ "$($PSQL -X -At -d $R2 -c "select to_regclass('public.club_applications') is null and to_regprocedure('admin_report_clubs(uuid[])') is null")" = t ] && echo yes)" "$(fp $R2)"
echo "summary: $pass PASS, $fail FAIL"
[ $fail = 0 ] && echo "S9 BACKUP/RESTORE: PASS" || { echo "S9 BACKUP/RESTORE: FAIL"; exit 1; }
