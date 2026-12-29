#!/usr/bin/env bash
# Stage s18 (0175 deleted accounts read nothing; 0176 its hardening, which changes no schema): each undo returns the public
# schema exactly to the stage before it, and the migration then re-applies to the same schema. Beyond the fingerprint (which
# covers schema public only): the gate setting, the publication and schema private. Also runs the four staging checks
# (preflight, postcheck) on a staging-like database, each with a control that must STOP. Local / CI.
#   PSQL="sudo -u postgres psql" bash supabase/tests/closedreads/rollback_s18.sh
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}; DB=rollback_s18; M=supabase/migrations; A=$M/0175_closed_account_reads.sql; H=$M/0176_s18_internal_helper_grants.sql
q() { $PSQL -X -q -At -d $DB -v ON_ERROR_STOP=1 -c "$1"; }
fp() { $PSQL -X -At -d $DB -f supabase/tools/attest/schema_fingerprint.sql 2>/dev/null | grep '^schema ' | cut -d' ' -f2; }
ap() { $PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f "$1" >/dev/null 2>/tmp/rb18.err || { echo "FAIL $1 did not apply"; grep -m3 ERROR /tmp/rb18.err; exit 1; }; }
MADE_ROLE=0
clean() { $PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" >/dev/null 2>&1; [ $MADE_ROLE = 1 ] && $PSQL -X -q -d postgres -c "drop role if exists authenticator" >/dev/null 2>&1; }
$PSQL -X -q -d postgres -c "drop database if exists $DB with (force)" -c "create database $DB" >/dev/null 2>&1 || exit 2
trap clean EXIT
if [ "$($PSQL -X -At -d postgres -c "select count(*) from pg_roles where rolname = 'authenticator'")" = 0 ]; then $PSQL -X -q -d postgres -c "create role authenticator noinherit" >/dev/null || exit 2; MADE_ROLE=1; fi
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -f supabase/tests/supabase_shim.sql >/dev/null || exit 2
q "create publication supabase_realtime" >/dev/null || exit 2   # as hosted: 0122 adds notifications to it
q "create schema staging_meta; create table staging_meta.applied (name text primary key, applied_at timestamptz default now(), sha text)" || exit 2
for f in $(ls $M/*.sql | sort); do case $(basename $f) in 017[5-9]_*) continue;; esac; ap "$f"; q "insert into staging_meta.applied (name) values ('$(basename $f)')"; done
pass=0; fail=0; ok() { if [ "$2" = yes ]; then echo "ok   $1"; pass=$((pass+1)); else echo "FAIL $1 — got: $3"; fail=$((fail+1)); fi; }
extra() { q "select concat_ws(' ', 'gate=' || (select count(*) from pg_db_role_setting s, unnest(s.setconfig) c where s.setrole = 'authenticator'::regrole and s.setdatabase = (select oid from pg_database where datname = current_database()) and c like 'pgrst.db_pre_request=%'), 'publish=' || (select concat_ws('/', pubinsert, pubupdate, pubdelete, pubtruncate) from pg_publication where pubname = 'supabase_realtime'), 'private=' || (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'private'))"; }
stops() { $PSQL -X -At -F '|' -d $DB -v ON_ERROR_STOP=1 -c "set default_transaction_read_only = on" -f "$1" 2>&1 | grep -E '\|' | awk -F'|' '$NF != "OK" { print $1 }' | paste -sd ';' -; }
rows() { $PSQL -X -At -F '|' -d $DB -f "$1" 2>/dev/null | grep -c '|'; }
rec() { q "insert into staging_meta.applied (name) values ('$(basename $1)') on conflict do nothing"; }
unrec() { q "delete from staging_meta.applied where name = '$(basename $1)'"; }
chk() { local s; s=$(stops "$2"); ok "$1: every row OK ($(rows "$2") rows)" "$( [ -z "$s" ] && [ "$(rows "$2")" -ge "$3" ] && echo yes)" "$s"; }

s0=$(fp); x0=$(extra)
chk "0175 preflight at 0174" supabase/live/c090_0175_preflight.sql 10
q "alter table towns disable row level security; alter role authenticator in database $DB set pgrst.db_pre_request = 'public.other'"
s=$(stops supabase/live/c090_0175_preflight.sql); ok "0175 preflight control: a table without row security and an existing pre-request STOP" "$( [[ "$s" == *"row security"* && "$s" == *"pre-request"* ]] && echo yes)" "$s"
q "alter publication supabase_realtime set (publish = 'insert, update')"
s=$(stops supabase/live/c090_0175_preflight.sql); ok "0175 preflight control: a publication the undo would not put back STOPs" "$( [[ "$s" == *"default flags"* ]] && echo yes)" "$s"
q "alter publication supabase_realtime set (publish = 'insert, update, delete, truncate')"
q "alter table towns enable row level security; alter role authenticator in database $DB reset pgrst.db_pre_request"
ap $A; rec $A; s1=$(fp); x1=$(extra)
chk "0175 postcheck after it" supabase/live/c090_0175_postcheck.sql 6
q "create table public.rb18_new (id int); alter table rb18_new enable row level security"
s=$(stops supabase/live/c090_0175_postcheck.sql); ok "0175 postcheck control: a public table without the rule STOPs" "$( [[ "$s" == *"closed-account rule"* ]] && echo yes)" "$s"
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f $H >/dev/null 2>/tmp/rb18h.err; ok "0176 control: refuses while a public table lacks the rule" "$(grep -q '0176: a public table has no closed-account rule' /tmp/rb18h.err && echo yes)" "$(grep -m1 ERROR /tmp/rb18h.err)"
q "drop table rb18_new"
q "revoke execute on function private.request_gate() from public; grant execute on function private.request_gate() to anon, authenticated, service_role"
$PSQL -X -q -d $DB -v ON_ERROR_STOP=1 -1 -f $H >/dev/null 2>/tmp/rb18h.err; ok "0176 control: refuses while an API role (push_sender) may not run the gate" "$(grep -q 'API roles that may not run the gate: push_sender' /tmp/rb18h.err && echo yes)" "$(grep -m1 ERROR /tmp/rb18h.err)"
q "grant execute on function private.request_gate() to public"
chk "0176 preflight" supabase/live/c090_0176_preflight.sql 3
ap $H; rec $H; s2=$(fp); ok "0176 changes no schema" "$( [ "$s2" = "$s1" ] && echo yes)" "$s1 → $s2"
chk "0176 postcheck" supabase/live/c090_0176_postcheck.sql 4
ok "0175 sets the gate, stops deletes, adds three private functions" "$( [ "$x1" = 'gate=1 publish=t/t/f/f private=3' ] && echo yes)" "$x1"
ap supabase/rollback/0176_down.sql; unrec $H; ap supabase/rollback/0175_down.sql; unrec $A
s3=$(fp); x3=$(extra)
ok "undo: the public schema is exactly 0174's ($s0)" "$( [ "$s3" = "$s0" ] && [ "$s1" != "$s0" ] && echo yes)" "$s3"
ok "undo: gate reset, deletes published again, only the emptied gate function kept" "$( [ "$x0" = 'gate=0 publish=t/t/t/t' ] || [ "$x0" = 'gate=0 publish=t/t/t/t private=0' ] && [ "$x3" = 'gate=0 publish=t/t/t/t private=1' ] && echo yes)" "$x0 → $x3"
ok "undo: the kept function lets everyone through" "$( [ "$(q "begin; set local role authenticated; select 'x' || coalesce(private.request_gate()::text, ''); rollback" | head -1)" = x ] && echo yes)" "refused"
ap $A; ap $H; ok "re-applying gives the same schema and settings" "$( [ "$(fp)" = "$s1" ] && [ "$(extra)" = "$x1" ] && echo yes)" "$(fp) $(extra)"
echo "stage s18: schema before $s0 after $s1"
echo "stage s18 rollback and checks: $pass passed, $fail failed"
[ $fail = 0 ]
