#!/usr/bin/env bash
# C5: security and privacy catalogue audit of the 0.9.0 drafts (0140–0142) on a scratch copy of club090. LOCAL ONLY.
# Reads the catalogue (and probes as anon / a member) — it changes nothing outside its scratch copy.
#   PSQL="sudo -u postgres psql" bash supabase/tests/club090/audit.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; SRC=${SRC:-club090}; T=club090_audit
$PSQL -X -q -d postgres -c "drop database if exists $T" -c "create database $T template $SRC" >/dev/null 2>&1 || { echo "needs $SRC (build.sh)"; exit 2; }
trap '$PSQL -X -q -d postgres -c "drop database if exists $T" >/dev/null 2>&1' EXIT
q() { $PSQL -X -q -At -d $T -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
as() { $PSQL -X -q -At -d $T -c "set role authenticated; set request.jwt.claim.sub = '$1';" -c "$2" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
anon() { $PSQL -X -q -At -d $T -c "set role anon;" -c "$1" 2>&1 | sed 's/^.*ERROR:  /ERR /' | grep -vE '^$|^CONTEXT|^PL/pgSQL|^SQL statement' | tail -1; }
n=0; f=0
chk() { n=$((n+1)); if [ "$2" = "$3" ]; then echo "ok   $1"; else f=$((f+1)); echo "FAIL $1: wanted [$3], got [$2]"; fi; }
# the functions the three drafts create (names from the files themselves)
. supabase/tests/club090/draft_map.sh   # WS12: the three drafts as numbered 0136-0138; an empty list stops the suite
FILES3="$(draft_file supabase/drafts/0140_club_roles.sql) $(draft_file supabase/drafts/0141_club_money.sql) $(draft_file supabase/drafts/0142_club_portal_reads.sql)" || exit 3
FNS=$(grep -ohE '^create or replace function [a-z_0-9]+' $FILES3 | awk '{print $5}' | sort -u | paste -sd, | sed "s/,/','/g")
TABLES="'cash_sessions','club_ledger','club_access_log','club_invitations','club_ownership_transfers'"
PLAYER=c9000000-0000-4000-8000-00000000a006; REC=c9000000-0000-4000-8000-00000000a003; CED=c9000000-0000-4000-8000-0000000c0001

chk "A0 the three drafts' functions are read (numbered 0136-0138): $(echo "$FNS" | tr -cd , | wc -c | awk '{print $1+1}') names" "$( [ "$(echo "$FNS" | tr -cd , | wc -c)" -ge 20 ] && echo yes)" "yes"
chk "A1 every draft function that is SECURITY DEFINER pins its search_path" \
  "$(q "select coalesce(string_agg(proname, ','), 'none') from pg_proc where proname in ('$FNS') and prosecdef and not coalesce(proconfig::text like '%search_path=%', false)")" "none"
chk "A2 no draft function is executable by anon" \
  "$(q "select coalesce(string_agg(distinct proname, ','), 'none') from pg_proc where proname in ('$FNS') and has_function_privilege('anon', oid, 'execute')")" "none"
chk "A3 no draft function is executable by PUBLIC" \
  "$(q "select coalesce(string_agg(distinct p.proname, ','), 'none') from pg_proc p, aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where p.proname in ('$FNS') and a.grantee = 0 and a.privilege_type = 'EXECUTE'")" "none"
chk "A4 every new table has row level security on" \
  "$(q "select coalesce(string_agg(relname, ','), 'none') from pg_class where relname in ($TABLES) and not relrowsecurity")" "none"
chk "A5 no new table can be read or written directly by anon or authenticated (only through the functions)" \
  "$(q "select coalesce(string_agg(t || ':' || r || ':' || p, ','), 'none') from unnest(array[$TABLES]) t, unnest(array['anon','authenticated']) r, unnest(array['SELECT','INSERT','UPDATE','DELETE']) p where has_table_privilege(r, t, p)")" "none"
chk "A2b the money helpers anyone could have called are closed: record_price_change, expire_ownership_transfers, lock_club_members (no client role)" \
  "$(q "select count(*) from pg_proc p, unnest(array['anon','authenticated']) r where p.proname in ('record_price_change','expire_ownership_transfers','lock_club_members') and has_function_privilege(r, p.oid, 'execute')")" "0"
B1=$(q "select b.id from bookings b cross join lateral booking_money(b.id) m where m.outstanding_cents > 0 limit 1")
chk "A2c anon cannot change what a booking owes (record_price_change refused, amount unchanged)" \
  "$(anon "select record_price_change('$B1', 0, -1000)" | grep -c 'permission denied') $(q "select outstanding_cents > 0 from booking_money('$B1')")" "1 t"
chk "A6 the ledger is append only, even for the table owner path (update refused)" \
  "$(q "update club_ledger set amount_cents = amount_cents + 1 where id = (select min(id) from club_ledger)")" "ERR ledger_append_only"
chk "A6b ...and delete refused" "$(q "delete from club_ledger where id = (select min(id) from club_ledger)")" "ERR ledger_append_only"
q "insert into club_access_log (actor, actor_rank, club_id, action) values (null, 'system', '$CED', 'removed')" >/dev/null
chk "A7 the access log cannot be changed (a row exists; update refused)" \
  "$(q "select count(*) > 0 from club_access_log") $(q "update club_access_log set reason = 'x' where id = (select min(id) from club_access_log)" | grep -c 'ERR')" "t 1"
# each read is selected itself (a stable function in an unused subquery column is never called)
chk "A8 a player: every club read refused (forbidden)" \
  "$(for x in "club_overview('$CED')::text" "(select count(*) from club_customers('$CED'))" "(select count(*) from club_money_day('$CED', current_date))" "club_usage_report('$CED', current_date - 1, current_date)::text" "(select count(*) from my_cash_session('$CED'))"; do as $PLAYER "select $x"; done | sort -u | paste -sd,)" "ERR forbidden"
chk "A9 a player: my_clubs() is empty (no other club's names or roles)" "$(as $PLAYER "select count(*) from my_clubs()")" "0"
# the receptionist's list, then checked by the table owner (the receptionist cannot read bookings directly since M1)
KEYS=$(as $REC "select coalesce(string_agg(quote_literal(customer_key), ','), quote_literal('none')) from club_customers('$CED', null, 500) where kind = 'player'")
chk "A10 customers: only people who booked at THIS club (every player key has a booking at Cedars)" \
  "$(q "select count(*) from unnest(array[$KEYS]) k where not exists (select 1 from bookings b where b.club_id = '$CED' and 'player:' || b.player_id::text = k)") $(q "select count(*) > 0 from unnest(array[$KEYS]) k")" "0 t"
chk "A11 the portal reads never return an email address or an auth field" \
  "$(as $REC "select (club_overview('$CED')::text ~ '@' or (select coalesce(string_agg(c::text, ''), '') from club_customers('$CED', null, 500) c) ~ '[^ ]+@[^ ]+\\.')::text")" "false"
chk "A12 a receptionist cannot read the money report or usage report" \
  "$(as $REC "select count(*) from club_period_report('$CED', current_date, current_date)") $(as $REC "select club_usage_report('$CED', current_date, current_date)")" "ERR forbidden ERR forbidden"
chk "A13 search input is data, not SQL (a quote and a LIKE wildcard)" \
  "$(as $REC "select count(*) from club_customers('$CED', \$\$' or 1=1 --\$\$, 50)") $(as $REC "select count(*) >= 0 from club_customers('$CED', '%_', 50)")" "0 t"
chk "A14 the CSV route escapes formula cells (csvCell prefixes = + - @ tab CR with a quote)" \
  "$(grep -cF '/^[=+\-@\t\r]/' src/lib/club/portal.ts)" "1"

echo; echo "$n checks, $f failed"
[ "$f" = 0 ] && echo "CLUB090 AUDIT: PASS" || { echo "CLUB090 AUDIT: FAIL"; exit 1; }
