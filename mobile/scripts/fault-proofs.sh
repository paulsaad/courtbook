#!/usr/bin/env bash
# Regression-test quality (L47): plant one fault at a time in a protected invariant, run the tests that claim to guard
# it, and require them to FAIL; then restore the file (git checkout). A fault that leaves its tests green is reported
# as UNDETECTED. Local only; touches only the working tree, and refuses to start with uncommitted changes.
#   bash scripts/fault-proofs.sh [name-filter]          (from mobile/)
set -u
cd "$(dirname "$0")/.."
git diff --quiet -- . || { echo "uncommitted changes in mobile/: commit or stash first"; exit 2; }
only=${1:-}
# name ~ file ~ sed expression (must change the file) ~ tests that must fail   (~ because expressions contain |)
FAULTS=(
  "payment-key-reuse~lib/payController.ts~s/if (mine) { mine.requestKey = mine.requestKey ?? fresh;/if (mine) { mine.requestKey = fresh;/; s/      let key = (await this.entry(userId, paymentId))?.requestKey ?? null;/      let key = null as string | null;/~e2e/payments/payments.harness.test.ts"
  "account-cache-clear~lib/session.tsx~s/if (cacheOwnerChanged(previous, next)) { queryClient.clear(); nextCacheGeneration(); }/if (false) { queryClient.clear(); nextCacheGeneration(); }/~__tests__/accountIsolation.test.tsx"
  "read-after-1s~lib/seenTracker.ts~s/export const SEEN_MS = 1_000;/export const SEEN_MS = 0;/~__tests__/seenTracker.test.ts"
  "push-wrong-account~lib/push/payload.ts~s/ || push.p !== signedIn) return { pathname: \"\/\" };/) return { pathname: \"\/\" };/~__tests__/notificationDestinations.test.ts __tests__/pushPayload.test.ts"
  "chat-duplicate-is-sent~lib/chat.ts~s/const dup = (error as { code?: unknown } | null)?.code === \"23505\";/const dup = false;/~__tests__/chat.test.tsx"
  "notifications-offline~app/notifications.tsx~/fetchStatus === \"paused\") return page(<Empty title=\"You.re offline\" body=\"Connect to the internet to see your notification/d~__tests__/routeAudit.test.tsx"
  "club-slots-foreign-court~lib/queries.ts~s/if (rows.some((r) => !byId.has(r.court_id))) {/if (false) {/~__tests__/clubSlotsContract.test.tsx"
  "courts-list-partial-page~lib/courtsList.ts~s/      throw error;                                   \/\/ a failed page fails the read/      return { rows: [...seen.values()], incomplete: false }; \/\/ planted/~__tests__/courtsSummary.test.tsx"
  "booking-price-change-silent~app/booking/[id].tsx~s/{seenPrice !== null \&\& b.price_usd != null/{false \&\& b.price_usd != null/~__tests__/bookingPriceChanged.test.tsx"
  "batch-price-mismatch~lib/queries.ts~s/if (rows.length !== part.length) return null; /if (false) return null; /; s/if (r.court_id !== part\[n\].court || Date.parse(r.start_at) !== Date.parse(part\[n\].start)) return null;//~__tests__/prices.test.tsx"
)
rc=0
for f in "${FAULTS[@]}"; do
  IFS='~' read -r name file expr tests <<<"$f"
  [ -n "$only" ] && [[ "$name" != *"$only"* ]] && continue
  [ -f "$file" ] || { echo "SKIP      $name ($file not in this tree)"; continue; }
  missing=0; for t in $tests; do case "$t" in --*) ;; *) [ -e "$t" ] || missing=1;; esac; done
  [ $missing = 0 ] || { echo "SKIP      $name (its tests are not in this tree)"; continue; }
  before=$(sha256sum "$file"); sed -i "$expr" "$file"
  if [ "$(sha256sum "$file")" = "$before" ]; then echo "NOT-PLANTED $name (expression did not match: update the fault)"; rc=1; continue; fi
  # shellcheck disable=SC2086
  timeout 600 npx jest --silent --forceExit $tests >/tmp/fault-$name.log 2>&1; code=$?
  failed=$(grep -oE "Tests: +[0-9]+ failed" /tmp/fault-$name.log | grep -oE "[0-9]+" | head -1)
  if [ "$code" = 0 ]; then echo "UNDETECTED $name: $tests stayed green"; rc=1
  elif [ -n "$failed" ]; then echo "CAUGHT    $name ($failed failing tests)"
  else echo "ERROR     $name: the tests did not run (see /tmp/fault-$name.log)"; rc=1; fi
  git checkout -q -- "$file"
done
git diff --quiet -- . || { echo "working tree not restored"; exit 3; }
exit $rc
