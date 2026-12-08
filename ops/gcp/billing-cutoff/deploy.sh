#!/usr/bin/env bash
# Deploys the billing cut-off from a REVIEWED commit, in DRY-RUN mode, to matchslot-photo-screening only (runbook §4).
# Run in Cloud Shell, signed in as the project owner, from a clone of the repository:
#   git clone https://github.com/paulsaad/courtbook && cd courtbook && git checkout <REVIEWED_COMMIT>
#   bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID>
# Arming (real disconnection) is a SEPARATE, separately authorized command (runbook §7), accepted only when this same
# commit is already deployed in dry run:
#   bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID> --arm 'arm billing cut-off on matchslot-photo-screening'
# Disarming is the first command again (DRY_RUN=true); it needs no phrase.
# Stops at the first failed precondition. Never deploys anywhere but matchslot-photo-screening. Creates no key.
set -euo pipefail
export CLOUDSDK_CORE_DISABLE_PROMPTS=1   # never wait for an answer nobody sees (rev 1 of the read-only check stalled on one)
exec </dev/null
P=matchslot-photo-screening
REGION=europe-west1
FN=matchslot-billing-cutoff
SA=matchslot-billing-cutoff@$P.iam.gserviceaccount.com
TOPIC=matchslot-budget-alerts
BUDGET=0e086c2c-cedd-42fe-b1ea-3771627a86c4
ARM_PHRASE='arm billing cut-off on matchslot-photo-screening'
die() { echo "STOP: $*" >&2; exit 1; }

[ $# -ge 2 ] || die "usage: deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID> [--arm '<phrase>']"
COMMIT=$1; ACCOUNT=$2; DRY=true
if [ "${3:-}" = "--arm" ]; then [ "${4:-}" = "$ARM_PHRASE" ] || die "arming needs the exact phrase: '$ARM_PHRASE'"; DRY=false; fi

# 1. the source is exactly the reviewed commit, with no local change
cd "$(git rev-parse --show-toplevel)"
FULL=$(git rev-parse --verify --quiet "$COMMIT^{commit}") || die "unknown commit $COMMIT"
[ "$(git rev-parse HEAD)" = "$FULL" ] || die "HEAD is not $COMMIT"
[ -z "$(git status --porcelain -- ops/gcp/billing-cutoff)" ] || die "local changes in ops/gcp/billing-cutoff"
# 2. the tests pass on this machine (no Google call)
( cd ops/gcp/billing-cutoff && node --test >/dev/null ) || die "the function's tests fail"
# 3. we are pointed at the right project, and it is the right one
[ "$(gcloud config get-value project 2>/dev/null)" = "$P" ] || die "gcloud's project is not $P (gcloud config set project $P)"
[ "$(gcloud projects describe $P --format='value(projectNumber)')" = 176901117926 ] || die "project number mismatch"
# 4. the identity, the topic and the budget exist as expected
gcloud iam service-accounts describe "$SA" --project=$P >/dev/null || die "service account $SA missing"
[ "$(gcloud iam service-accounts keys list --iam-account="$SA" --managed-by=user --format='value(name)' | wc -l)" = 0 ] || die "$SA has a user-managed key"
roles=$(gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$SA" --format='value(bindings.role)' | sort | paste -sd,)
[ "$roles" = "roles/billing.projectManager,roles/browser" ] || die "$SA has roles '$roles' (expected exactly roles/billing.projectManager,roles/browser)"
gcloud pubsub topics describe $TOPIC --project=$P >/dev/null || die "topic $TOPIC missing"
[[ "$ACCOUNT" =~ ^[0-9A-F]{6}-[0-9A-F]{6}-[0-9A-F]{6}$ ]] || die "billing account id format"
[ "$(gcloud billing projects describe $P --format='value(billingAccountName)')" = "billingAccounts/$ACCOUNT" ] || die "$P is not linked to $ACCOUNT"
t=$(gcloud billing budgets describe $BUDGET --billing-account="$ACCOUNT" --format='value(notificationsRule.pubsubTopic)')
[ "$t" = "projects/$P/topics/$TOPIC" ] || die "budget $BUDGET does not publish to $TOPIC (got '$t')"
amt=$(gcloud billing budgets describe $BUDGET --billing-account="$ACCOUNT" --format='value(amount.specifiedAmount.units,amount.specifiedAmount.currencyCode)' | tr '\t' ' ')
[ "$amt" = "100 SEK" ] || die "budget amount is '$amt' (expected '100 SEK')"

# 5. arming only from a verified dry run: the function already deployed from THIS commit, in dry run (runbook §7).
#    So the armed code is byte-for-byte the code whose dry run was observed; a different commit is deployed in dry run first.
if [ "$DRY" = false ]; then
  cur=$(gcloud functions describe $FN --gen2 --project=$P --region=$REGION --format=json 2>/dev/null \
        | python3 -c 'import json,sys
try: d=json.load(sys.stdin)
except Exception: d={}
print((d.get("labels") or {}).get("source-commit",""), ((d.get("serviceConfig") or {}).get("environmentVariables") or {}).get("DRY_RUN",""))') \
    || die "cannot read the deployed function"
  [ "$cur" = "$FULL true" ] || die "arming needs $FN already deployed from $FULL in dry run (found: '${cur:-nothing}')"
fi

echo "All preconditions hold. Deploying $FN from $FULL to $P ($REGION), DRY_RUN=$DRY."
gcloud functions deploy $FN --gen2 --project=$P --region=$REGION \
  --runtime=nodejs22 --entry-point=stopBilling --source=ops/gcp/billing-cutoff \
  --trigger-topic=$TOPIC --trigger-service-account="$SA" --retry \
  --service-account="$SA" --no-allow-unauthenticated \
  --memory=256Mi --cpu=0.167 --timeout=60s --concurrency=1 --min-instances=0 --max-instances=1 \
  --set-env-vars="CUTOFF_MODE=production,TARGET_PROJECT=$P,EXPECTED_BUDGET_ID=$BUDGET,EXPECTED_BILLING_ACCOUNT=$ACCOUNT,DRY_RUN=$DRY" \
  --update-labels="source-commit=$FULL"
# the trigger's identity may invoke this one function (nothing else)
gcloud functions add-invoker-policy-binding $FN --project=$P --region=$REGION --member="serviceAccount:$SA" >/dev/null
echo "Deployed. Next: runbook §5 (synthetic messages, dry run) — or, if armed, §7's verification."
