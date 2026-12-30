#!/usr/bin/env bash
# No table read that could use an index at 0174 loses it at 0175 (29 Dec: the own-notices read did, 2 ms → 88 ms).
# Every public table, as a signed-in player: read plainly, and by each column that leads an index. Table scans are switched
# off, so a plan that still scans the table is one that has no index to use. LOCAL / CI ONLY (courtbook_test at 0176).
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/plan_parity.sh
set -u; cd "$(dirname "$0")/../../.."; PSQL=${PSQL:-psql}; A=closed_plan_on; B=closed_plan_off; C=closed_plan_ctl
drop() { for d in $A $B $C; do $PSQL -X -q -d postgres -c "drop database if exists $d with (force)" >/dev/null 2>&1; done; }; drop; trap drop EXIT
for d in $A $B $C; do $PSQL -X -q -d postgres -c "create database $d template courtbook_test" >/dev/null || exit 2
  # Supabase's own auth.uid() (the shim's is simpler, and would not show the fault)
  $PSQL -X -q -d $d -c "create or replace function auth.uid() returns uuid language sql stable as \$\$ select coalesce(nullif(current_setting('request.jwt.claim.sub', true), ''), (nullif(current_setting('request.jwt.claims', true), '')::jsonb ->> 'sub'))::uuid \$\$" >/dev/null; done
$PSQL -X -q -d $B -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0175_down.sql >/dev/null 2>&1 || exit 2
# control: 0175 without its L2a (the own-rows rules in their old form)
grep '^alter policy' supabase/rollback/0175_down.sql | $PSQL -X -q -d $C -v ON_ERROR_STOP=1 >/dev/null || exit 2
plans() { $PSQL -X -q -At -d $1 -v ON_ERROR_STOP=1 <<'SQL'
create function pg_temp.scans(q text) returns boolean language plpgsql as $$ declare r text; begin for r in execute 'explain ' || q loop if r ~ 'Seq Scan on' then return true; end if; end loop; return false; end $$; grant execute on function pg_temp.scans(text) to authenticated;
set enable_seqscan = off; set role authenticated;
select set_config('request.jwt.claims', '{"sub":"be000000-0000-4000-8000-000000000007","role":"authenticated"}', false) \gset
select x.t || ' ' || x.w || ' ' || case when pg_temp.scans('select ' || x.cols || ' from public.' || x.t || x.f) then 'scan' else 'index' end
  from (select c.relname t, 'all' w, '' f, cols.l cols from pg_class c, lateral (select string_agg(quote_ident(attname), ',') l from pg_attribute a where a.attrelid = c.oid and attnum > 0 and not attisdropped and has_column_privilege('authenticated', c.oid, attnum, 'select')) cols where c.relnamespace = 'public'::regnamespace and c.relkind = 'r' and cols.l is not null
        union all
        select distinct c.relname, a.attname, ' where ' || quote_ident(a.attname) || ' = ' || case format_type(a.atttypid, null) when 'uuid' then '''be000000-0000-4000-8000-000000000007''::uuid' when 'text' then '''x''::text' when 'integer' then '1' when 'bigint' then '1::bigint' when 'date' then 'current_date' when 'timestamp with time zone' then 'now()' end, quote_ident(a.attname) from pg_index i join pg_class c on c.oid = i.indrelid join pg_attribute a on a.attrelid = c.oid and a.attnum = i.indkey[0] where c.relnamespace = 'public'::regnamespace and i.indpred is null and format_type(a.atttypid, null) in ('uuid', 'text', 'integer', 'bigint', 'date', 'timestamp with time zone') and has_column_privilege('authenticated', c.oid, a.attnum, 'select')) x
 order by 1;
SQL
}
plans $A > /tmp/pp_on; plans $B > /tmp/pp_off; plans $C > /tmp/pp_ctl
n=$(wc -l < /tmp/pp_off); [ "$n" -gt 80 ] && [ "$(wc -l < /tmp/pp_on)" -ge "$n" ] || { echo "FAIL reads planned: $n before, $(wc -l < /tmp/pp_on) after"; exit 1; }
lost() { join <(sort /tmp/pp_off | awk '{print $1"."$2, $3}' | sort) <(awk '{print $1"."$2, $3}' $1 | sort) | awk '$2 == "index" && $3 == "scan" {print $1}' | paste -sd' ' -; }
l=$(lost /tmp/pp_on); c=$(lost /tmp/pp_ctl)
echo "$n reads planned; index available before the gate: $(grep -c index /tmp/pp_off)"
if [ -z "$l" ]; then echo "ok   no read lost its index"; else echo "FAIL lost their index: $l"; exit 1; fi
case " $c " in *" notifications.all "*) echo "ok   control: with the old own-rows rules these lose it: $c";; *) echo "FAIL control: the fault was not seen ($c)"; exit 1;; esac
