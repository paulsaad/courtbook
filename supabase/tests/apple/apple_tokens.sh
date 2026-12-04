#!/usr/bin/env bash
# Apple token storage and revocation lifecycle (0112), on a scratch copy of the local test database (run.sh builds it).
#   PSQL="sudo -u postgres psql" PG_MODULE=/tmp/pgdeps/node_modules bash supabase/tests/apple/apple_tokens.sh
# CONTROL=nolease    apple_token_claim ignores an existing lease: L2 must fail (two runs revoke the same token).
# CONTROL=noexpiry   apple_token_result keeps retrying past the 72-hour deadline: R3 must fail (retention).
# CONTROL=notrigger  the data step does not make revocation due: D1 must fail.
# CONTROL=grant      the table is readable by signed-in players: G1 must fail.
set -u
cd "$(dirname "$0")/../../.."
PSQL=${PSQL:-psql}
SRC=courtbook_test; DB=courtbook_apple
where=$($PSQL -At -d $SRC -c "select current_database()||'@'||coalesce(host(inet_server_addr()),'local-socket')" 2>/dev/null)
case "$where" in courtbook_test@local-socket|courtbook_test@127.0.0.1|courtbook_test@::1) ;; *) echo "refusing: $where"; exit 2;; esac
$PSQL -q -d postgres -c "drop database if exists $DB" -c "create database $DB template $SRC" >/dev/null || exit 2
trap '$PSQL -q -d postgres -c "drop database if exists $DB" >/dev/null' EXIT
case "${CONTROL:-}" in
  "") ;;
  nolease|noexpiry)
    $PSQL -q -d $DB -v ON_ERROR_STOP=1 -v ctl="$CONTROL" <<'SQL' || exit 2
set zz.ctl = :'ctl';
do $$ declare f text; d text; a text; b text; n int := 0; ctl text := current_setting('zz.ctl'); begin
  for f, a, b in
    select v.f, v.a, v.b from (values
      ('apple_token_claim(uuid,int)', 'and (t.lease_until is null or t.lease_until < now())', '', 'nolease'),
      ('apple_token_claim(uuid,int)', 'for update skip locked', '', 'nolease'),
      ('apple_token_result(uuid,text,text)', '>= t.revoke_deadline then', '>= t.revoke_deadline + interval ''100 years'' then', 'noexpiry'),
      ('apple_token_claim(uuid,int)', 'and t.revoke_deadline > now()', '', 'noexpiry')
    ) v(f, a, b, c) where v.c = ctl
  loop
    d := pg_get_functiondef(f::regprocedure);
    if position(a in d) = 0 then raise exception 'control: % not found in %', a, f; end if;
    execute replace(d, a, b); n := n + 1;
  end loop;
  if n = 0 then raise exception 'control: nothing replaced'; end if;
end $$;
SQL
    echo "CONTROL: $CONTROL";;
  notrigger) $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "drop trigger apple_token_on_closure on account_deletions" >/dev/null || exit 2; echo "CONTROL: notrigger";;
  grant) $PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "grant select on apple_tokens to authenticated; create policy zz on apple_tokens for select to authenticated using (true)" >/dev/null || exit 2; echo "CONTROL: grant";;
  *) echo "unknown CONTROL=$CONTROL"; exit 2;;
esac
sudo -u postgres env PG_MODULE="${PG_MODULE:-/tmp/pgdeps/node_modules}" DB="postgresql:///$DB?host=/var/run/postgresql" node supabase/tests/apple/apple_tokens.mjs
rc=$?
[ -n "${CONTROL:-}" ] && exit $rc
# The undo (local development only): refused while a revocation is due; then drops cleanly; 0112 applies again.
fail=0
chk() { if [ "$2" = 0 ]; then echo "ok    $1"; else echo "FAIL  $1"; fail=1; fi; }
due=$($PSQL -At -d $DB -c "select count(*) from apple_tokens where revoke_after is not null")
ACK="set matchslot.undo_0112 = 'local-development-drops-apple-tokens'"
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -f supabase/rollback/0112_down.sql >/dev/null 2>&1; r=$?
[ $r -ne 0 ] && [ -n "$($PSQL -At -d $DB -c "select to_regclass('public.apple_tokens')")" ]; chk "B0 undo refused without the local-development acknowledgement (as 0111)" $?
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "set matchslot.undo_0112 = 'yes'" -f supabase/rollback/0112_down.sql >/dev/null 2>&1; r=$?
[ $r -ne 0 ]; chk "B0b nor with any other value" $?
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "$ACK" -f supabase/rollback/0112_down.sql >/dev/null 2>&1; r=$?
[ "$due" -gt 0 ] && [ $r -ne 0 ]; chk "B1 undo refused while revocations are due ($due), even acknowledged" $?
$PSQL -q -d $DB -c "delete from apple_tokens where revoke_after is not null" >/dev/null
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -c "$ACK" -f supabase/rollback/0112_down.sql >/dev/null 2>&1; chk "B2 acknowledged, undo succeeds once none are due" $?
[ -z "$($PSQL -At -d $DB -c "select to_regclass('public.apple_tokens')")" ] && [ "$($PSQL -At -d $DB -c "select count(*) from pg_proc where proname like 'apple_token%'")" = 0 ]; chk "B3 nothing of 0112 is left" $?
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0112_apple_token_revocation.sql >/dev/null 2>&1; chk "B4 0112 applies again" $?
$PSQL -q -d $DB -v ON_ERROR_STOP=1 -1 -f supabase/migrations/0112_apple_token_revocation.sql >/dev/null 2>&1; chk "B5 and is idempotent" $?
[ $rc -eq 0 ] && [ $fail -eq 0 ]
