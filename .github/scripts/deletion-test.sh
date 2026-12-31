#!/usr/bin/env bash
# deletion_test (staging-db.yml): one throwaway account into the reversible 24 hours, and out again.
# supabase/staging/deletion_test.sql says which account and what is refused.
#   MODE=check|request|keep|remove   ID=<8 characters, from check>   AUTHORIZE=<phrase>   CONFIRM=<ref>  REF  STAGING_REF  DB
# check needs nothing and runs read only. The others need Paul's own GO: the project's ref, the id check printed, and the
# phrase "deletion test <mode> <id> on staging". Values are never echoed back.
set -uo pipefail
no() { echo "::error::$1 Nothing was done."; exit 1; }
[ -n "${REF:-}" ] && [ "$REF" = "${STAGING_REF:-unset}" ] || no "the database is not the staging project."
case "${MODE:-}" in check|request|keep|remove) ;; *) no "evidence must be check, request, keep or remove." ;; esac
ID=${ID:-}; ro="read write"
if [ "$MODE" = check ]; then ID=; ro="read only"
else
  [ "${CONFIRM:-}" = "$REF" ] || no "confirm_ref is not this database's ref."
  [[ "$ID" =~ ^[0-9a-f]{8}$ ]] || no "accounts must be the 8 characters that check printed."
  [ "${AUTHORIZE:-}" = "deletion test $MODE $ID on staging" ] || no "authorize must be exactly: deletion test $MODE $ID on staging."
fi
# set inside the transaction, not as connection options: a pooler may drop those
out=$(psql "$DB" -X -q -At -v ON_ERROR_STOP=1 -v VERBOSITY=terse -1 -c "set transaction $ro" \
  -c "set local dt.mode = '$MODE'" -c "set local dt.id = '$ID'" -f supabase/staging/deletion_test.sql 2>&1); rc=$?
echo "$out" | grep -oE '(NOTICE|ERROR): .*' | sed 's/^NOTICE:  *//; s/^ERROR:  */::error::/'
[ $rc = 0 ] || { echo "$out" | grep -q 'ERROR: ' || echo "::error::the database could not be reached"; exit 1; }
