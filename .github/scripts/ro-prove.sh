#!/usr/bin/env bash
# ro-prove.sh <db url> : proves, on the real target, that ro-psql sessions are read only (F-RO1; the same proof as
# preflight R2b): transaction_read_only = on, every statement in the same transaction, and a write is refused.
# Prints one line; exit 1 otherwise. Changes nothing (the probe write is refused, and nothing is committed).
set -uo pipefail
db=$1; here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
err=$(mktemp); trap 'rm -f "$err"' EXIT
# 1: the setting; 2: a pause; 3: still the transaction that started before the pause (now() is the transaction's start);
# 4: a write, which must be refused
out=$("$here/ro-psql" "$db" -At -c "select current_setting('transaction_read_only')" -c "select pg_sleep(0.05)" \
        -c "select (now() < statement_timestamp())::text" -c "create temp table ro_probe (x int)" 2>"$err")
ro=$(echo "$out" | sed -n 1p); same=$(echo "$out" | sed -n 3p)
refused=$(grep -c 'read-only transaction' "$err" || true)
if [ "$ro" = on ] && [ "$same" = true ] && [ "$refused" -ge 1 ]; then
  echo "read only: proven (transaction_read_only = on; one transaction across statements; a write was refused)"
else
  echo "::error::Read-only session NOT proven (transaction_read_only = ${ro:-unknown}; one transaction: ${same:-unknown}; write refused: $([ "${refused:-0}" -ge 1 ] && echo yes || echo no)). Nothing was done."
  exit 1
fi
