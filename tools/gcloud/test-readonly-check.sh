#!/usr/bin/env bash
# Offline test of readonly-check.sh with a fake gcloud (no network, no Google account): every call the script makes is
# recorded and must be read-only; the report must say what the fake account holds; ro() must refuse a write.
#   bash tools/gcloud/test-readonly-check.sh
set -u
cd "$(dirname "$0")/../.."
d=$(mktemp -d); status=0; trap 'rm -rf "$d"' EXIT
ok() { echo "ok   $1"; }; bad() { echo "FAIL $1"; [ -n "${2:-}" ] && echo "     $2"; status=1; }
cat > "$d/gcloud" <<'FAKE'
#!/usr/bin/env bash
echo "$*" >> "$GCLOG"
case "$*" in
  "projects list"*) printf 'matchslot-photo-screening\tmatchslot-photo-screening\t111\ncourtbook-prod-1\tcourtbook\t222\n';;
  "billing accounts list"*) printf 'billingAccounts/AAAAAA-BBBBBB-CCCCCC\tMy Billing Account\tTrue\n';;
  "billing projects describe matchslot-photo-screening"*) printf 'billingAccounts/AAAAAA-BBBBBB-CCCCCC\tTrue\n';;
  "billing projects describe courtbook-prod-1"*) printf '\n';;
  "billing projects list"*) printf 'matchslot-photo-screening\n';;
  "billing budgets list"*) printf "MatchSlot screening\t100\tSEK\tINCLUDE_ALL_CREDITS\tprojects/111\t[{'thresholdPercent': 0.5, 'spendBasis': 'CURRENT_SPEND'}, {'thresholdPercent': 0.9}]\t\n";;
  "services list"*) printf 'logging.googleapis.com\npubsub.googleapis.com\n';;
  "iam service-accounts list"*) printf '111-compute@developer.gserviceaccount.com\n';;
  "iam service-accounts keys list"*) printf '';;
  "services api-keys list"*) exit 1;;
  "projects get-iam-policy matchslot-photo-screening"*) printf 'roles/owner;roles/editor\n';;
  "projects get-iam-policy courtbook-prod-1"*) printf '{"bindings": [{"role": "roles/owner"}]}\n';;
  "functions list"*|"iam workload-identity-pools list"*) printf '';;
  *) echo "unexpected: $*" >&2; exit 3;;
esac
FAKE
chmod +x "$d/gcloud"
out=$(GCLOG="$d/log" PATH="$d:$PATH" bash tools/gcloud/readonly-check.sh 2>&1)
calls=$(wc -l < "$d/log")
writes=$(grep -vE '(^| )(list|describe|get-iam-policy|get-value)( |$)' "$d/log" | grep -c .)
[ "$calls" -gt 10 ] && [ "$writes" = 0 ] && ok "T1 $calls gcloud calls, every one list / describe / get-iam-policy" || bad "T1" "$(grep -vE '(list|describe|get-iam-policy)' "$d/log")"
tr ' ' '\n' < "$d/log" | grep -v '^-' | grep -qxE 'create|delete|update|enable|disable|set|add-iam-policy-binding|remove-iam-policy-binding|deploy|link|unlink' && bad "T2 a write verb reached gcloud" || ok "T2 no create / delete / update / enable / set / deploy / link reached gcloud"
echo "$out" | grep -q "OK        1 screening project: matchslot-photo-screening (number 111)" && ok "T3 finds the screening project" || bad "T3" "$out"
echo "$out" | grep -q "OK        5 that billing account pays for the screening project only" && ok "T4 the billing account pays for screening only" || bad "T4"
echo "$out" | grep -q "credits INCLUDED (the trial credit hides spend: runbook step 1 not done yet)" && ok "T5 reports that the budget still counts the trial credit (step 1 pending)" || bad "T5"
echo "$out" | grep -q "OK        8 API vision.googleapis.com: off" && ok "T6 Vision off, as expected" || bad "T6"
echo "$out" | grep -q "NOTE      11 API keys: not readable without the API Keys API" && ok "T7 a check needing an API says where to look instead (no API enabled)" || bad "T7"
echo "$out" | grep -q "@" && bad "T8 an e-mail address is printed" "$(echo "$out" | grep @)" || ok "T8 no e-mail address in the report"
eval "$(sed -n '/^ro() {/,/^}/p' tools/gcloud/readonly-check.sh)"
r1=$(GCLOG="$d/log2" PATH="$d:$PATH" ro services enable vision.googleapis.com --project=x 2>&1); rc1=$?
r2=$(GCLOG="$d/log2" PATH="$d:$PATH" ro projects add-iam-policy-binding x --member=y --role=z 2>&1); rc2=$?
[ $rc1 = 97 ] && [ $rc2 = 97 ] && [ ! -s "$d/log2" ] && ok "T9 ro() refuses 'services enable' and 'add-iam-policy-binding' before calling gcloud" || bad "T9" "$rc1 $rc2 $r1 $r2"
echo; [ $status = 0 ] && echo "GCLOUD READ-ONLY CHECK: PASS" || echo "GCLOUD READ-ONLY CHECK: FAIL"
exit $status
