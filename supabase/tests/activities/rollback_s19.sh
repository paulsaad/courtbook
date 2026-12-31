#!/usr/bin/env bash
# Stage s19 (0177 sport capabilities, 0178 its hardening): from 0176, each file's staging checks (with controls that must
# STOP), the undo back to exactly the schema before, refused once a new sport is on or used, and re-applied. Local / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/activities/rollback_s19.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=rollback_s19; M=supabase/migrations; A=$M/0177_sport_capabilities.sql; H=$M/0178_s19_internal_helper_grants.sql
q() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "$1"; }
fp() { $PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ' | cut -d' ' -f2; }
ap() { $PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$1" >/dev/null 2>/tmp/rb19.err || { echo "FAIL $1 did not apply"; grep -m3 ERROR /tmp/rb19.err; exit 1; }; }
MADE_ROLE=0
clean() { $PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" >/dev/null 2>&1; [ $MADE_ROLE = 1 ] && $PSQL -X -q -d postgres -c "drop role if exists authenticator" >/dev/null 2>&1; }
$PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap clean EXIT
if [ "$($PSQL -X -At -d postgres -c "select count(*) from pg_roles where rolname = 'authenticator'")" = 0 ]; then $PSQL -X -q -d postgres -c "create role authenticator noinherit" >/dev/null || exit 2; MADE_ROLE=1; fi
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
q "create publication supabase_realtime" >/dev/null || exit 2   # as hosted: 0122 adds notifications to it
q "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz default now(), sha text)" || exit 2
for f in $(ls $M/*.sql | sort); do case $(basename $f) in 017[7-9]_*) continue;; esac; ap "$f"; q "insert into staging_meta.applied (name) values ('$(basename $f)')"; done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
stops() { $PSQL -X -At -F '|' -d $DB -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -f "$1" 2>&1 | grep -E '\|' | awk -F'|' '$NF != "OK" { print $1 }' | paste -sd ';' -; }
rows() { $PSQL -X -At -F '|' -d $DB -f "$1" 2>/dev/null | grep -c '|'; }
rec() { q "insert into staging_meta.applied (name) values ('$(basename $1)') on conflict do nothing"; }
unrec() { q "delete from staging_meta.applied where name = '$(basename $1)'"; }
chk() { local s; s=$(stops "$2"); ok "$1: every row OK ($(rows "$2") rows)" "$( [ -z "$s" ] && [ "$(rows "$2")" -ge "$3" ] && echo yes)" "$s"; }

s0=$(fp); cat0=$(q "select md5(string_agg(s::text, chr(10) order by code)) from sports s"); on0=$(q "select string_agg(code, ',' order by code) from sports where active")
L=supabase/live
chk "preflight 0177" $L/c090_0177_preflight.sql 4
q "insert into sports (code, name_en, active) values ('yoga', 'Yoga by hand', false)" >/dev/null; ok "control: a yoga row made by hand STOPs the preflight" "$([ -n "$(stops $L/c090_0177_preflight.sql)" ] && echo yes)" ""; q "delete from sports where code = 'yoga'" >/dev/null
ap $A; rec $A; s1=$(fp); chk "postcheck 0177" $L/c090_0177_postcheck.sql 6
q "update sports set active = true where code = 'skiing'" >/dev/null; ok "control: a new sport switched on STOPs the postcheck" "$([ -n "$(stops $L/c090_0177_postcheck.sql)" ] && echo yes)" ""
ok "undo refused while a new sport is on; nothing changed" "$($PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0177_down.sql 2>&1 | grep -q 'undo refused.*switched on: skiing' && [ "$(fp)" = "$s1" ] && echo yes)" ""
q "update sports set active = false where code = 'skiing'" >/dev/null
q "update sports set has_games = false where code = 'padel'" >/dev/null; ok "undo refused while an existing sport's rule was changed" "$($PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/rollback/0177_down.sql 2>&1 | grep -q 'undo refused.*existing sport' && echo yes)" ""; q "update sports set has_games = true where code = 'padel'" >/dev/null
ok "the sports switched on are the same as before 0177" "$([ "$on0" = "$(q "select string_agg(code, ',' order by code) from sports where active")" ] && echo yes)" ""
chk "preflight 0178" $L/c090_0178_preflight.sql 2; ap $H; rec $H; ok "0178 changes no schema" "$([ "$(fp)" = "$s1" ] && echo yes)" "$(fp)"; chk "postcheck 0178" $L/c090_0178_postcheck.sql 4
q "grant execute on function sport_capable(text, text) to authenticated" >/dev/null; ok "control: 0178 refuses an internal function left open" "$($PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -c "begin; revoke execute on function sport_capable(text, text) from anon; do \$\$ begin if has_function_privilege('authenticated', 'sport_capable(text,text)', 'execute') then raise exception 'open'; end if; end \$\$; commit" 2>&1 | grep -q open && [ -n "$(stops $L/c090_0178_postcheck.sql)" ] && echo yes)" ""; q "revoke execute on function sport_capable(text, text) from authenticated" >/dev/null
ap supabase/rollback/0178_down.sql; unrec $H; ap supabase/rollback/0177_down.sql; unrec $A
ok "undo: exactly the schema and the sports of before" "$([ "$(fp)" = "$s0" ] && [ "$cat0" = "$(q "select md5(string_agg(s::text, chr(10) order by code)) from sports s")" ] && echo yes)" "$(fp)"
ap $A; ap $H; ok "applied again: the same schema" "$([ "$(fp)" = "$s1" ] && echo yes)" "$(fp)"
ap $A; ok "0177 twice: the same schema" "$([ "$(fp)" = "$s1" ] && echo yes)" "$(fp)"
# the one-paste undo for staging's SQL Editor (docs/ops/undo)
U=docs/ops/undo/staging-undo-0178-0177.sql; run() { $PSQL -X -At -q -d $DB -v ON_ERROR_STOP=1 < $U 2>&1; }
ok "one-paste undo: refused at 0176 (nothing to undo)" "$(run | grep -q 'not 0177 or 0178' && [ "$(fp)" = "$s1" ] && echo yes)" ""
rec $A; rec $H; q "insert into staging_meta.applied (name) values ('0179_later.sql')"; ok "one-paste undo: refused once something later is applied" "$(run | grep -q 'not 0177 or 0178' && [ "$(fp)" = "$s1" ] && echo yes)" ""; q "delete from staging_meta.applied where name = '0179_later.sql'"
q "update sports set active = true where code = 'swimming'"; ok "one-paste undo: refused while swimming is on" "$(run | grep -q 'undo refused' && [ "$(fp)" = "$s1" ] && echo yes)" ""; q "update sports set active = false where code = 'swimming'"
R=$(run | tail -1); ok "one-paste undo: exactly 0176 again, schema, sports and list" "$( [ "$R" = 'undone: staging is at 0176_s18_internal_helper_grants.sql' ] && [ "$(fp)" = "$s0" ] && [ "$cat0" = "$(q "select md5(string_agg(s::text, chr(10) order by code)) from sports s")" ] && echo yes)" "$R"
q "alter schema staging_meta rename to not_staging"; ok "one-paste undo: refused on a database that isn't staging" "$(run | grep -q 'not the staging database' && echo yes)" ""
echo "schema before $s0 after $s1"; echo "stage s19: $pass passed, $fail failed"; [ $fail = 0 ]
