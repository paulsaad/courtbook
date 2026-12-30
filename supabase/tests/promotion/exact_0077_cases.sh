#!/usr/bin/env bash
# production_exact_0077.sql and production-line-ends.sql against every way line ends can differ. LOCAL ONLY:
#   sudo -u postgres bash supabase/tests/promotion/exact_0077_cases.sh
set -u; cd "$(dirname "$0")/../../.."; B=exact_base; C=exact_copy; bad=0
P() { psql -X -q -v ON_ERROR_STOP=1 "$@"; }; ok() { if [ "$2" = 0 ]; then echo "ok   $1"; else echo "FAIL $1"; bad=1; fi; }
q=$(cat docs/ops/production-line-ends.sql)
R() { PGOPTIONS='-c default_transaction_read_only=on' psql -X -q -At -d $C -c "$q" 2>&1; }
# every function text with $2 applied to it (SQL on the variable t), only for the names in $1 (regex)
change() { P -d $C -c "do \$x\$ declare r record; t text; begin for r in select p.oid, p.prosrc from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prolang <> (select oid from pg_language where lanname = 'c') and p.proname ~ '$1' and not exists (select 1 from pg_depend d where d.objid = p.oid and d.deptype = 'e') loop t := r.prosrc; t := $2; execute replace(pg_get_functiondef(r.oid), r.prosrc, t); end loop; end \$x\$" >/dev/null; }
copy() { P -d postgres -c "drop database if exists $C with (force)" -c "create database $C template $B" >/dev/null 2>&1; }
P -d postgres -c "drop database if exists $B with (force)" -c "create database $B" >/dev/null 2>&1 || exit 2
for f in supabase/tests/supabase_shim.sql supabase/tests/promotion/production_shape.sql supabase/migrations/00[0-6]*.sql supabase/migrations/007[0-7]*.sql supabase/tests/promotion/production_0077_live.sql; do P -d $B -1 -f "$f" >/dev/null 2>&1 || { echo "$f"; exit 2; }; done
crlf="replace(t, E'\\n', E'\\r\\n')"
while IFS='~' read -r name what expect <&3; do
  copy; change . "$crlf"; [ -n "$what" ] && change '^(quote_price|is_admin|areas)$' "$what"
  out=$(R); n=$(grep -c 'line ends differ' <<<"$out"); [ "$n" = "$expect" ] && grep -q "|131|$((131 - expect))$" <<<"$out"; ok "$name: the query names $expect" $?
  P -d $C -1 -f supabase/recovery/production_exact_0077.sql >/tmp/exact_e 2>&1; ok "$name: repaired" $?
  out=$(bash .github/scripts/live-identify.sh "postgresql:///$C?host=/var/run/postgresql" 2>&1); grep -q "^STRUCTURE exact: 0077 " <<<"$out" && [ "$(R)" = "SUMMARY|no function differs|||||131|131" ]; ok "$name: then exactly the repository's 0077, byte for byte" $?
done 3<<L
Windows line ends only~~0
doubled returns~replace(t, E'\r\n', E'\r\r\n')~3
spaces at line ends~replace(t, E'\r\n', E'  \r\n')~3
a return at the very end~t || E'\r'~3
the space before the closing mark missing~regexp_replace(t, '[ \t]+\$', '')~1
L
copy; P -d $C -f supabase/tests/promotion/production_0077_line_ends.sql; out=$(R); [ "$(grep -c 'line ends differ|0|0|' <<<"$out")" = 6 ] && grep -q '^SUMMARY|6 differ|||||131|125$' <<<"$out"; ok "production's own text: the query answers as it did on 30 Dec (six functions, 125 identical)" $?
P -d $C -1 -f supabase/recovery/production_exact_0077.sql >/tmp/exact_e 2>&1 && [ "$(R)" = "SUMMARY|no function differs|||||131|131" ]; ok "production's own text: repaired, byte for byte" $?
copy; change . "$crlf"; change '^is_admin$' "t || E'\n-- x'"; P -d $C -Atc "select md5(string_agg(prosrc, '' order by oid)) from pg_proc" > /tmp/exact_b
P -d $C -1 -f supabase/recovery/production_exact_0077.sql >/tmp/exact_e 2>&1; [ $? != 0 ] && grep -q "in more than line ends" /tmp/exact_e && [ "$(P -d $C -Atc "select md5(string_agg(prosrc, '' order by oid)) from pg_proc")" = "$(cat /tmp/exact_b)" ]; ok "one changed line of code: refused, nothing written" $?
P -d postgres -c "drop database if exists $C with (force)" -c "drop database if exists $B with (force)" >/dev/null 2>&1
[ $bad = 0 ] && echo "EXACT 0077 CASES: PASS" || { echo "EXACT 0077 CASES: FAIL"; exit 1; }
