#!/usr/bin/env bash
# Offline test of readonly-check.sh rev 2 with a fake gcloud (no network, no Google account). Proves:
#   every call is a read; writes are refused before gcloud; a matching account reads OK throughout; a failed read
#   (permission, API off, time limit) is NOT VERIFIED and never "0"/"none"; a call that would prompt cannot stall the
#   run; an unknown project on the billing account, a key, a binding or a wrong budget is ATTENTION; the report is
#   marked partial and names what it did not verify; no e-mail address is printed; the doc carries this exact script.
#   bash tools/gcloud/test-readonly-check.sh
set -u
cd "$(dirname "$0")/../.."
d=$(mktemp -d); status=0; trap 'rm -rf "$d"' EXIT
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
cat > "$d/gcloud" <<'FAKE'
#!/usr/bin/env bash
# FAULTS: space-separated words naming what this fake does wrong; each "case" below checks for its word
echo "$*" >> "$GCLOG"
f() { case " ${FAULTS:-} " in *" $1 "*) return 0;; esac; return 1; }
case "$*" in
  "projects describe matchslot-photo-screening"*) printf '176901117926\tACTIVE\n';;
  "billing projects describe matchslot-photo-screening"*) f billing_denied && { echo "ERROR: (gcloud) PERMISSION_DENIED: x" >&2; exit 1; }; printf 'billingAccounts/0AAAAA-BBBBBB-CCCCCC\tTrue\n';;
  "billing projects list"*) f extra_project && { printf 'matchslot-photo-screening\nproject-ffef8a87-d2aa-4660-ab9\nsomething-else\n'; exit; }
                            printf 'matchslot-photo-screening\nproject-ffef8a87-d2aa-4660-ab9\n';;
  "billing projects describe matchslot-staging"*|"billing projects describe matchslot-production"*) printf '\tFalse\n';;
  "billing budgets describe"*)
    # rev 1 stalled here: without CLOUDSDK_CORE_DISABLE_PROMPTS gcloud offers to enable the API and waits for "y"
    if f budget_api_off; then
      if [ "${CLOUDSDK_CORE_DISABLE_PROMPTS:-}" != 1 ]; then read -r -t 300 _; fi
      echo "ERROR: API [billingbudgets.googleapis.com] not enabled on project [x]." >&2; exit 1; fi
    f budget_wrong && { printf "100\tUSD\tprojects/176901117926\tEXCLUDE_ALL_CREDITS\tprojects/matchslot-photo-screening/topics/matchslot-budget-alerts\t[]\n"; exit; }
    printf "100\tSEK\tprojects/176901117926\tINCLUDE_SPECIFIED_CREDITS\tprojects/matchslot-photo-screening/topics/matchslot-budget-alerts\t[{'thresholdPercent': 0.5}, {'thresholdPercent': 0.9}, {'thresholdPercent': 1.0}]\n";;
  "pubsub topics describe"*) printf 'projects/matchslot-photo-screening/topics/matchslot-budget-alerts\n';;
  "pubsub topics list-subscriptions"*) printf 'projects/matchslot-photo-screening/subscriptions/matchslot-budget-alerts-sub\n';;
  "pubsub topics get-iam-policy"*) printf '{"bindings": [{"members": ["serviceAccount:billing-budget-alert@system.gserviceaccount.com"], "role": "roles/pubsub.publisher"}]}\n';;
  "services list"*) f slow_services && sleep 30
    printf 'vision.googleapis.com\ncloudbilling.googleapis.com\ncloudfunctions.googleapis.com\ncloudbuild.googleapis.com\nrun.googleapis.com\nartifactregistry.googleapis.com\npubsub.googleapis.com\neventarc.googleapis.com\niamcredentials.googleapis.com\nsts.googleapis.com\n';;
  "iam service-accounts describe"*) printf 'False\n';;
  "iam service-accounts keys list"*) f keys_denied && { echo "ERROR: PERMISSION_DENIED" >&2; exit 1; }
    f a_key && [[ "$*" == *billing-cutoff* ]] && { printf 'projects/p/serviceAccounts/x/keys/abc\n'; exit; }; printf '';;
  "iam service-accounts get-iam-policy"*) f impersonation && [[ "$*" == *photo-screening* ]] && { printf '{"bindings": [{"members": ["principal://x"], "role": "roles/iam.workloadIdentityUser"}]}\n'; exit; }; printf '{}\n';;
  "projects get-iam-policy"*) printf 'serviceAccount:matchslot-billing-cutoff@matchslot-photo-screening.iam.gserviceaccount.com\troles/billing.projectManager\nserviceAccount:matchslot-billing-cutoff@matchslot-photo-screening.iam.gserviceaccount.com\troles/browser\nserviceAccount:photo-screening-staging@matchslot-photo-screening.iam.gserviceaccount.com\troles/serviceusage.serviceUsageConsumer\nuser:someone@example.com\troles/owner\n';;
  "services api-keys list"*) f apikeys_off && { echo "ERROR: API [apikeys.googleapis.com] not enabled" >&2; exit 1; }; printf '';;
  "iam workload-identity-pools providers describe"*) printf 'ACTIVE\thttps://oidc.vercel.com/paul-bc50\thttps://vercel.com/paul-bc50\tassertion.sub == "owner:paul-bc50:project:courtbook-staging:environment:preview"\tgoogle.subject=assertion.sub\n';;
  "functions list"*) printf '';;
  *) echo "unexpected: $*" >&2; exit 3;;
esac
FAKE
chmod +x "$d/gcloud"
run() { GCLOG="$d/log" FAULTS="$1" GC_TIMEOUT="${2:-5}" PATH="$d:$PATH" timeout 120 bash tools/gcloud/readonly-check.sh 2>&1; }

: > "$d/log"; out=$(run "")
calls=$(wc -l < "$d/log"); writes=$(grep -vE '(^| )(list|describe|get-iam-policy|get-value|list-subscriptions)( |$)' "$d/log" | grep -c .)
[ "$calls" -gt 15 ] && [ "$writes" = 0 ] && ok "T1 $calls gcloud calls, every one a read" || bad "T1" "$(grep -vE '(list|describe|get-iam-policy)' "$d/log")"
[ "$(echo "$out" | grep -c '^ATTENTION\|^NOT VERIFIED')" = 0 ] && echo "$out" | grep -q "Summary: .* OK, 0 ATTENTION, 0 NOT VERIFIED" \
  && ok "T2 the account as verified on 7 Dec: no ATTENTION, nothing unverified" || bad "T2" "$(echo "$out" | grep -E '^ATTENTION|^NOT VERIFIED')"
echo "$out" | grep -q "^NOTE .*also pays for project-ffef8a87-d2aa-4660-ab9 (My First Project)" && ok "T3 My First Project on the same account is reported as known (NOTE), not as unexpected" || bad "T3"
echo "$out" | grep -q "^OK .*push project matchslot-staging has no billing account (Spark)" && ok "T4 push projects: no billing link, so no budget event can touch them" || bad "T4"
echo "$out" | grep -q "no function deployed: the automatic cut-off is NOT active" && ok "T5 says plainly that the cut-off is not active" || bad "T5"
echo "$out" | grep -q "@" && bad "T6 an e-mail address is printed" "$(echo "$out" | grep @)" || ok "T6 no e-mail address in the report"

# failed reads are never zero / none
out=$(run "billing_denied keys_denied apikeys_off")
echo "$out" | grep -q "^NOT VERIFIED 2 .*billing link — permission denied" && ! echo "$out" | grep -qE "^(OK|ATTENTION) +2 " \
  && ok "T7 billing link unreadable: NOT VERIFIED (permission), never 'none' or 'not linked'" || bad "T7" "$(echo "$out" | grep ' 2 ')"
echo "$out" | grep -q "^NOT VERIFIED 8b keys of matchslot-billing-cutoff — permission denied" && ! echo "$out" | grep -q "0 user-managed keys" \
  && ok "T8 keys unreadable: NOT VERIFIED, never '0 keys'" || bad "T8" "$(echo "$out" | grep 8b)"
echo "$out" | grep -q "^NOT VERIFIED 8f API keys — the API this read needs is off" && ok "T9 API keys with the API off: NOT VERIFIED, says the API is off (not turned on)" || bad "T9"
echo "$out" | grep -q "This report is PARTIAL" && echo "$out" | grep -q "^  - 2 matchslot-photo-screening billing link" \
  && ok "T10 the summary says PARTIAL and lists each unverified item" || bad "T10" "$(echo "$out" | tail -8)"

# the budget read that stalled rev 1: with the API off it must fail at once, not wait for a "y"
t0=$(date +%s); out=$(run "budget_api_off"); t=$(( $(date +%s) - t0 ))
[ $t -lt 60 ] && echo "$out" | grep -q "^NOT VERIFIED 5 budget .* — the API this read needs is off" \
  && ok "T11 the budget read with its API off: NOT VERIFIED in ${t}s (no prompt, no stall; rev 1 waited for an answer)" || bad "T11" "${t}s $(echo "$out" | grep ' 5 ')"
t0=$(date +%s); out=$(run "slow_services" 2); t=$(( $(date +%s) - t0 ))
[ $t -lt 25 ] && echo "$out" | grep -q "^NOT VERIFIED 7 enabled APIs — no answer within 2s" && ok "T12 a call that hangs is cut at its time limit and reported NOT VERIFIED" || bad "T12" "${t}s"

# what must stop Paul
out=$(run "extra_project budget_wrong a_key impersonation")
echo "$out" | grep -q "^ATTENTION .*also pays for projects not known on 7 Dec: something-else" && ok "T13 an unknown project on the billing account: ATTENTION" || bad "T13"
echo "$out" | grep -q "^ATTENTION .*5a budget amount '100 USD', expected 100 SEK" && ok "T14 a budget in the wrong currency: ATTENTION" || bad "T14"
echo "$out" | grep -q "^ATTENTION .*8b matchslot-billing-cutoff: 1 user-managed key" && ok "T15 a user-managed key: ATTENTION" || bad "T15"
echo "$out" | grep -q "^ATTENTION .*8c 1 binding(s) let someone act as photo-screening-staging" && ok "T16 someone allowed to act as the screening identity: ATTENTION" || bad "T16"

# ro() refuses writes before calling gcloud
eval "$(sed -n '/^ro() {/,/^}/p' tools/gcloud/readonly-check.sh)"
: > "$d/log2"
for cmd in "services enable vision.googleapis.com --project=x" "projects add-iam-policy-binding x --member=y --role=z" "billing projects unlink x" "pubsub topics publish t --message=m" "functions deploy f"; do
  GCLOG="$d/log2" PATH="$d:$PATH" ro $cmd 2>/dev/null; [ $? = 97 ] || bad "T17 not refused: $cmd"
done
[ ! -s "$d/log2" ] && ok "T17 ro() refuses enable / add-iam-policy-binding / unlink / publish / deploy before calling gcloud" || bad "T17" "$(cat "$d/log2")"

# the document carries exactly this script
doc=docs/photos/GCLOUD-READONLY-CHECK.md
emb=$(awk '/<<.MATCHSLOT_CHECK.$/{f=1; next} /^MATCHSLOT_CHECK$/{f=0} f' "$doc")
[ "$emb" = "$(cat tools/gcloud/readonly-check.sh)" ] && ok "T18 the paste block in $doc is this script, unchanged" || bad "T18 the document's copy differs from tools/gcloud/readonly-check.sh"

echo; [ $status = 0 ] && echo "GCLOUD READ-ONLY CHECK: PASS" || echo "GCLOUD READ-ONLY CHECK: FAIL"
exit $status
