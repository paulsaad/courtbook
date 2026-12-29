#!/usr/bin/env bash
# Applies ONE group of the production rollout (live-steps.sh), unit by unit; stops at the first thing that is not right.
#   live-apply.sh <db> <group>             apply
#   live-apply.sh <db> <group> --preflight read only: the ledger's order, then the first pending unit's preflight
# For every unit: its preflight; its files in ONE transaction together with their lines in release_meta.applied (so the
# list can never disagree with the schema); its postcheck. A unit already in the list is skipped after its last
# neighbour's postcheck, so a group that stopped can be continued after the cause is fixed, never repeated.
# Nothing is ever undone here. Exit 0 only when every unit of the group is in place and checked.
set -uo pipefail
db=${1:?db}; group=${2:?group}; how=${3:-apply}; here=$(cd "$(dirname "$0")" && pwd)
sha=${GITHUB_SHA:-local}; run=${GITHUB_RUN_ID:-local}
q() { psql "$db" -X -q -At -v ON_ERROR_STOP=1 -c "$1"; }
stop() { echo "::error::$1"; exit 1; }
plan=$(bash "$here/live-steps.sh" "$group") || { echo "$plan"; exit 1; }
[[ "$plan" == unit\|* ]] || stop "$group has no units: nothing to do. Nothing applied."
[ "$(q "select to_regclass('staging_meta.applied') is null" 2>/dev/null)" = t ] || stop "the staging marker is present, or the database did not answer: this is not production. Nothing applied."
[ "$(q "select to_regclass('release_meta.applied') is not null")" = t ] || stop "production has no list of applied files yet: run the ledger action first. Nothing applied."

# the order, from the list itself: everything before the group, nothing after it, and of the group only its first units
before=$(bash "$here/live-steps.sh" --before "$group" | LC_ALL=C sort); have=$(q "select name from release_meta.applied order by name collate \"C\"")
mine=$(echo "$plan" | awk -F'|' '$3 == "migrate" { print $4 }' | tr ',' '\n' | sed 's#.*/##')
missing=$(LC_ALL=C comm -23 <(echo "$before") <(echo "$have") | head -3 | paste -sd' ')
[ -z "$missing" ] || stop "an earlier group is not complete (missing: $missing). Groups run only in this order: $(bash "$here/live-steps.sh" --list). Nothing applied."
extra=$(LC_ALL=C comm -13 <({ echo "$before"; echo "$mine"; } | LC_ALL=C sort) <(echo "$have") | head -3 | paste -sd' ')
[ -z "$extra" ] || stop "the list has files that do not belong before the end of $group: $extra. Nothing applied."
seen_gap=0; for f in $mine; do if grep -qxF "$f" <<<"$have"; then [ $seen_gap = 0 ] || stop "the list has $f but not an earlier file of $group. Nothing applied."; else seen_gap=1; fi; done

done_n=0; todo=0; last_post=""
while IFS='|' read -r _ id kind files pre post allow <&3; do
  if [ "$kind" = migrate ]; then
    n=0; k=0; for f in ${files//,/ }; do k=$((k + 1)); grep -qxF "$(basename "$f")" <<<"$have" && n=$((n + 1)); done
    if [ $n = $k ]; then echo "$id: already in place"; done_n=$((done_n + 1)); last_post="$post"; continue; fi
    [ $n = 0 ] || stop "$id: only $n of its $k files are in the list. Stop and report."
  elif bash "$here/live-check.sh" "$db" ${post} >/dev/null 2>&1; then echo "$id: already set"; continue
  elif [ $done_n -gt 0 ]; then stop "$id is no longer set although a later unit is in place. Stop and report."; fi
  todo=$((todo + 1))
  echo "── $id: preflight"
  if [ "$pre" != - ]; then bash "$here/live-check.sh" "$db" ${pre} || stop "$id: the preflight is not clean. $id was NOT applied; the units before it stay in place."; fi
  if [ "$how" = --preflight ]; then echo "$group: the order is right and $id, the next unit, may be applied (read only; nothing changed)"; exit 0; fi
  echo "── $id: applying in one transaction: ${files//,/ }"
  log=$(mktemp)
  # the whole transaction is written to a file first and counted: a stream cut short would COMMIT its first half
  tx=$(mktemp); n=0; k=0
  { echo 'select txid_current() as live_db_txid \gset'; echo '\echo live-db-txid :live_db_txid'; echo "set local lock_timeout = '10s';"; echo "set local statement_timeout = '300s';"; } > "$tx" || stop "$id: no room to prepare. Nothing of $id was applied."
  for f in ${files//,/ }; do
    k=$((k + 1)); [ -s "$f" ] && cat "$f" >> "$tx" && echo >> "$tx" || stop "$id: $f could not be read. Nothing of $id was applied."
    if [ "$kind" = migrate ]; then printf "insert into release_meta.applied (name, sha, run_id) values ('%s', '%s', '%s');\n" "$(basename "$f")" "${sha:0:7}" "$run" >> "$tx" || stop "$id: could not prepare. Nothing of $id was applied."; fi
    n=$((n + $(wc -c < "$f")))
  done
  [ "$(wc -c < "$tx")" -gt "$n" ] || stop "$id: the prepared transaction is incomplete. Nothing of $id was applied."
  psql "$db" -X -v ON_ERROR_STOP=1 -q -1 -f "$tx" > "$log" 2>&1; rc=$?; rm -f "$tx"
  grep -vE '^$|NOTICE: |^live-db-txid' "$log" | cut -c1-400 | head -40
  if [ $rc != 0 ]; then
    # psql failed: an SQL error (rolled back) or a lost connection, possibly after COMMIT. Ask the database, never guess.
    txid=$(sed -n 's/^live-db-txid \([0-9][0-9]*\)$/\1/p' "$log" | head -1); st=
    [ -n "$txid" ] && st=$(q "select txid_status($txid)" 2>/dev/null || true)
    echo "$id: transaction ${txid:-(id not received)}: ${st:-the database did not say}"
    case "$st" in
      aborted) stop "$id failed and was rolled back as a whole: nothing of $id was applied. The units before it stay in place." ;;
      committed) echo "$id IS APPLIED although the confirmation was lost; its postcheck decides:" ;;
      *) stop "$id: the outcome is unknown. Stop. Run the read-only check, then report. Do not run the group again before that." ;;
    esac
  fi
  rm -f "$log"
  echo "── $id: postcheck"
  bash "$here/live-check.sh" "$db" ${post} "$allow" || stop "$id IS APPLIED but its postcheck is not clean. Stop and report. Nothing is undone automatically."
  done_n=$((done_n + 1)); last_post=""
done 3<<<"$plan"
if [ $todo = 0 ]; then
  echo "$group was already complete; its last postcheck again:"; bash "$here/live-check.sh" "$db" ${last_post} || stop "the last postcheck of $group is not clean."
fi
[ "$how" = --preflight ] && { echo "$group is complete: nothing is pending"; exit 0; }
n=$(q "select count(*) from release_meta.applied")
echo "GROUP COMPLETE $group: $n files in production's list, last by number $(q "select max(name collate \"C\") from release_meta.applied")"
