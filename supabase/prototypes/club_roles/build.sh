#!/usr/bin/env bash
# Builds the disposable prototype database proto_club_roles from courtbook_test (the candidate's full migration chain,
# built by supabase/tests/run.sh). Never touches courtbook_test itself, staging or production.
# CONTROL=<name> plants one known fault, to prove the tests catch it (test.sh runs them all).
set -euo pipefail
cd "$(dirname "$0")"
P="sudo -u postgres psql -X -q -v ON_ERROR_STOP=1"
S=$(mktemp); cp schema.sql "$S"; chmod 644 "$S"
case "${CONTROL:-}" in
  "") ;;
  nomin)   sed -i 's/club_rank(p_club) >= p_min/club_rank(p_club) >= 1/; s/rank_of(r) >= p_min/rank_of(r) >= 1/' "$S" ;;  # rank ignored
  silent)  sed -i "/values (auth.uid(), 'admin', p_club, 'admin_access'/d; s/^    insert into club_access_log (actor, actor_rank, club_id, action, reason)$/    null;/" "$S" ;;
  reuse)   sed -i "/raise exception 'invitation_invalid';       -- used by someone else/d" "$S" ;;
  noowner) sed -i "s/    raise exception 'last_owner';/    null;/" "$S" ;;
  nolock)  sed -i 's/profile_id = auth.uid() for share;/profile_id = auth.uid();/' "$S" ;;
  *) echo "unknown CONTROL" >&2; exit 2 ;;
esac
grep -q . "$S"
$P -d postgres -c "drop database if exists proto_club_roles" -c "create database proto_club_roles template courtbook_test" 2>&1 | grep -v NOTICE || true
$P -d proto_club_roles -f "$S" 2>&1 | grep -v 'NOTICE' || true
$P -d proto_club_roles -f rewrite.sql 2>&1 | grep -v 'NOTICE' || true
rm -f "$S"
echo "built proto_club_roles${CONTROL:+ with control $CONTROL}"
