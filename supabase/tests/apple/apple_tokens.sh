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
