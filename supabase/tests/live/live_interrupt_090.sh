#!/usr/bin/env bash
# WS1 (13 Dec): the PRODUCTION path from 0093 (docs/club/090/LIVE-MIGRATION-SEQUENCE-090.md: the 34 numbered files
# 0099–0135, then the 14 promoted 0.9.0 files, 0149 last), each first INTERRUPTED and then applied for real, on a scratch
# database built like live: 0001–0093 + the demo seed + live-like data (a player's bookings, a club member). LOCAL ONLY.
# Interruption as in supabase/tests/club090/migration_interrupt.sh: the file and a pause in ONE transaction; the
# session is killed during the pause (after the file's last statement, before COMMIT). For every step:
#   L<k>a the database is exactly as before the step (schema fingerprint, settings, and the data of bookings, clubs,
#         club members, payments and accounts)
#   L<k>b the step applied again succeeds
# and at the end:
#   Z1 the schema equals a build that was never interrupted (0001–0135 + the 14, straight)
#   PSQL="sudo -u postgres psql" bash supabase/tests/live/live_interrupt_090.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; T=courtbook_live_int; R=courtbook_live_int_ref
n=0; fails=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else echo "FAIL $1: wanted [$3], got [$2]"; fails=$((fails+1)); fi; }
for d in $T $R; do $PSQL -q -X -d postgres -c "drop database if exists $d" -c "create database $d" >/dev/null 2>&1 || exit 2
  $PSQL -q -X -d $d -v ON_ERROR_STOP=1 -c 'set client_min_messages to warning' -f supabase/tests/supabase_shim.sql >/dev/null || exit 2; done
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" -c "drop database if exists $R" >/dev/null 2>&1' EXIT
apply() { $PSQL -q -X -d "$1" -v ON_ERROR_STOP=1 -1 -c 'set client_min_messages to warning' -f "$2" >/dev/null 2>/tmp/live_int.err; }
for f in $(ls supabase/migrations/*.sql | sort); do b=$(basename "$f"); [[ "${b:0:4}" > "0093" ]] && continue
  apply $T "$f" || { echo "cannot build 0093: $b"; exit 2; }; done
$PSQL -q -X -d $T -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2
P1=7b0e0001-0000-4000-8000-000000000001; ST=7b0e0001-0000-4000-8000-0000000000aa
$PSQL -q -X -d $T -v ON_ERROR_STOP=1 <<SQL >/dev/null || { echo "SETUP: data"; exit 2; }
insert into auth.users (id) values ('$P1'), ('$ST');
insert into club_staff (club_id, profile_id) select id, '$ST' from clubs where slug = 'batroun';
with k as (select id, club_id from courts where club_id = (select id from clubs where slug = 'batroun') order by sort limit 1)
insert into bookings (club_id, court_id, player_id, created_by, status, source, start_at, end_at, price_usd)
select club_id, id, '$P1', '$P1', s::booking_status, 'app', now()::date + d + time '19:00', now()::date + d + time '20:00', 30
  from k, (values ('confirmed', 3), ('cancelled', 4)) v(s, d);
SQL
FP="select md5(concat_ws('#',
  (select string_agg(p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), ''), '|' order by p.oid::regprocedure::text || md5(pg_get_functiondef(p.oid)) || coalesce(array_to_string(p.proacl, ','), '')) from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prokind in ('f', 'p')),
  (select string_agg(c.relname::text || c.relkind::text || coalesce(array_to_string(c.relacl, ','), '') || c.relrowsecurity::text, '|' order by c.relname::text || c.relkind::text || coalesce(array_to_string(c.relacl, ','), '') || c.relrowsecurity::text) from pg_class c where c.relnamespace = 'public'::regnamespace),
  (select string_agg(c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), ''), '|' order by c.relname::text || '.' || a.attname::text || format_type(a.atttypid, a.atttypmod) || a.attnotnull::text || coalesce(pg_get_expr(d.adbin, d.adrelid), ''))
     from pg_attribute a join pg_class c on c.oid = a.attrelid left join pg_attrdef d on d.adrelid = a.attrelid and d.adnum = a.attnum
    where c.relnamespace = 'public'::regnamespace and a.attnum > 0 and not a.attisdropped),
  (select string_agg(conrelid::regclass::text || conname::text || pg_get_constraintdef(oid), '|' order by conrelid::regclass::text || conname::text || pg_get_constraintdef(oid)) from pg_constraint where connamespace = 'public'::regnamespace),
  (select string_agg(indexrelid::regclass::text || pg_get_indexdef(indexrelid), '|' order by indexrelid::regclass::text || pg_get_indexdef(indexrelid)) from pg_index i join pg_class c on c.oid = i.indrelid where c.relnamespace = 'public'::regnamespace),
  (select string_agg(tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text, '|' order by tablename::text || policyname::text || cmd || coalesce(qual, '') || coalesce(with_check, '') || roles::text) from pg_policies where schemaname = 'public'),
  (select string_agg(tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text, '|' order by tgrelid::regclass::text || tgname::text || tgenabled::text || tgfoid::regproc::text) from pg_trigger where not tgisinternal and tgrelid::regclass::text not like 'pg_%'),
  (select string_agg(key || '=' || value, '|' order by key) from app_settings)))"
DATA="select md5(concat_ws('#', (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from bookings t), (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from clubs t),
  (select md5(coalesce(string_agg(t::text, ',' order by club_id, profile_id), '')) from club_staff t), (select md5(coalesce(string_agg(t::text, ',' order by id), '')) from payments t), (select count(*)::text from auth.users)))"
fp() { local v; v=$($PSQL -X -q -At -d $1 -c "$FP" 2>&1); [[ "$v" =~ ^[0-9a-f]{32}$ ]] || { echo "fingerprint failed on $1: $v" >&2; exit 3; }; echo "$v"; }
data() { local v; v=$($PSQL -X -q -At -d $1 -c "$DATA" 2>&1); [[ "$v" =~ ^[0-9a-f]{32}$ ]] || { echo "data fingerprint failed on $1: $v" >&2; exit 3; }; echo "$v"; }
fp $T >/dev/null; data $T >/dev/null
# on a mismatch, the parts that differ are printed (what the fingerprint covers, one line per object)
PARTS="select 'P '||p.oid::regprocedure||' '||md5(pg_get_functiondef(p.oid))||' '||coalesce(array_to_string(p.proacl, ','),'') from pg_proc p where p.pronamespace='public'::regnamespace and p.prokind in ('f','p')
  union all select 'C '||relname::text||' '||relkind::text||coalesce(array_to_string(relacl, ','),'')||relrowsecurity::text from pg_class where relnamespace='public'::regnamespace
  union all select 'S '||key||'='||value from app_settings union all select 'T '||tgrelid::regclass::text||' '||tgname::text||' '||tgenabled::text from pg_trigger where not tgisinternal
  union all select 'O '||tablename::text||' '||policyname::text||' '||coalesce(qual,'') from pg_policies where schemaname='public'
  union all select 'K '||conrelid::regclass::text||' '||conname::text||' '||pg_get_constraintdef(oid) from pg_constraint where connamespace='public'::regnamespace order by 1"
parts() { $PSQL -X -q -At -d $1 -c "$PARTS"; }
LIST="$(ls supabase/migrations/*.sql | sort | awk -F/ '$NF > "0094"')"
DRAFTS=$(grep -v '^#' supabase/tests/club090/stage_plan.txt | tail -1 | cut -d' ' -f2- | tr ' ' '\n' | grep -v 0144_; echo supabase/drafts/0144_internal_helper_grants.sql)
k=0
for f in $LIST $DRAFTS; do k=$((k+1)); NAMEF=$(basename "$f")
  B=$(fp $T); BD=$(data $T); parts $T > /tmp/live_int_before.txt
  ( $PSQL -X -q -v ON_ERROR_STOP=1 -d $T -1 -f "$f" -c "select pg_sleep(60)" > /tmp/live_int_$k.log 2>&1 & )
  for i in $(seq 1 300); do
    [ "$($PSQL -X -q -At -d postgres -c "select count(*) from pg_stat_activity where datname = '$T' and query like '%pg_sleep(60)%' and pid <> pg_backend_pid()")" -ge 1 ] && break; sleep 0.2
  done
  KILLED=$($PSQL -X -q -At -d postgres -c "select count(pg_terminate_backend(pid)) from pg_stat_activity where datname = '$T' and query like '%pg_sleep(60)%' and pid <> pg_backend_pid()")
  sleep 0.5
  [ "$(fp $T)" = "$B" ] || { echo "     (L${k}a differences:)"; parts $T | diff /tmp/live_int_before.txt - | head -8 | cut -c1-200; }
  chk "L${k}a $NAMEF interrupted after its last statement, before COMMIT (killed: $KILLED): schema, settings and data as before" "$(fp $T) $(data $T) $KILLED" "$B $BD 1"
  apply $T "$f"; RC=$?
  [ $RC = 0 ] || head -3 /tmp/live_int.err
  chk "L${k}b $NAMEF applied: succeeds" "$RC" "0"
done
for f in $(ls supabase/migrations/*.sql | sort) $DRAFTS; do apply $R "$f" || { echo "reference build failed: $f"; exit 2; }
  [ "$(basename "$f" | cut -c1-4)" = 0093 ] && { $PSQL -q -X -d $R -v ON_ERROR_STOP=1 -f supabase/seed.sql >/dev/null 2>&1 || exit 2; }; done   # the seed where live got it
[ "$(fp $T)" = "$(fp $R)" ] || { echo "     (Z1 differences:)"; diff <(parts $R) <(parts $T) | head -8 | cut -c1-200; }
chk "Z1 after the $k interrupted-then-applied steps from 0093, the schema equals a straight build" "$(fp $T)" "$(fp $R)"
echo; echo "$n checks, $fails failed"
[ $fails = 0 ] && echo "LIVE INTERRUPTION 090: PASS" || echo "LIVE INTERRUPTION 090: FAIL"
exit $([ $fails = 0 ] && echo 0 || echo 1)
