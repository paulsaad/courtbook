#!/usr/bin/env bash
# READ-ONLY checks of the photo-screening Google Cloud project (runbook §1). Changes nothing. Run in Cloud Shell, signed
# in as the project owner:   bash ops/gcp/check.sh
# Prints one line per check: OK, CHECK (a person reads it) or STOP (do not continue with the runbook).
set -u
P=matchslot-photo-screening
PN=176901117926
TOPIC=matchslot-budget-alerts
CUTOFF_SA=matchslot-billing-cutoff@$P.iam.gserviceaccount.com
SCREEN_SA=photo-screening-staging@$P.iam.gserviceaccount.com
BUDGET=0e086c2c-cedd-42fe-b1ea-3771627a86c4
say() { printf '%-6s %s\n' "$1" "$2"; }

n=$(gcloud projects describe $P --format='value(projectNumber)' 2>/dev/null)
[ "$n" = "$PN" ] && say OK "project $P is number $PN" || { say STOP "project $P not found or not number $PN (got '$n')"; exit 1; }

acct=$(gcloud billing projects describe $P --format='value(billingAccountName)' 2>/dev/null); en=$(gcloud billing projects describe $P --format='value(billingEnabled)' 2>/dev/null)
say CHECK "billing for $P: account '${acct#billingAccounts/}', enabled $en"
if [ -n "$acct" ]; then
  echo "       projects linked to that billing account (needs Billing Account Viewer; a refusal is not a failure):"
  gcloud billing projects list --billing-account="${acct#billingAccounts/}" --format='value(projectId)' 2>&1 | sed 's/^/         /'
  echo "       -> if anything besides $P is listed (e.g. the CourtBook project), the budget and cut-off still act on $P only,"
  echo "          but a cut-off of $P never touches that other project; it stays linked (runbook §8)."
fi

for api in cloudbilling.googleapis.com vision.googleapis.com iamcredentials.googleapis.com sts.googleapis.com \
           cloudfunctions.googleapis.com run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com \
           eventarc.googleapis.com pubsub.googleapis.com logging.googleapis.com cloudquotas.googleapis.com; do
  gcloud services list --enabled --project=$P --filter="config.name=$api" --format='value(config.name)' 2>/dev/null | grep -qx $api \
    && say OK "API enabled: $api" || say CHECK "API NOT enabled: $api"
done

gcloud pubsub topics describe $TOPIC --project=$P >/dev/null 2>&1 && say OK "topic $TOPIC exists" || say STOP "topic $TOPIC missing"
echo "       subscriptions on the topic:"; gcloud pubsub topics list-subscriptions $TOPIC --project=$P 2>&1 | sed 's/^/         /'

if [ -n "$acct" ]; then
  b=$(gcloud billing budgets describe "$BUDGET" --billing-account="${acct#billingAccounts/}" \
        --format='value(amount.specifiedAmount.units,amount.specifiedAmount.currencyCode,notificationsRule.pubsubTopic,budgetFilter.projects,budgetFilter.creditTypesTreatment)' 2>&1)
  say CHECK "budget $BUDGET: $b"
  echo "       expected: 100, SEK, projects/$P/topics/$TOPIC, projects/$PN, EXCLUDE_ALL_CREDITS"
fi

for sa in $CUTOFF_SA $SCREEN_SA; do
  gcloud iam service-accounts describe $sa --project=$P >/dev/null 2>&1 && say OK "service account $sa exists" || say STOP "service account $sa missing"
  keys=$(gcloud iam service-accounts keys list --iam-account=$sa --managed-by=user --format='value(name)' 2>/dev/null | wc -l)
  [ "$keys" = 0 ] && say OK "  no user-managed keys on $sa" || say STOP "  $keys user-managed key(s) on $sa: delete them (runbook §3)"
  echo "       project roles of $sa:"
  gcloud projects get-iam-policy $P --flatten='bindings[].members' --filter="bindings.members:serviceAccount:$sa" --format='value(bindings.role)' 2>&1 | sed 's/^/         /'
  echo "       who may act as $sa:"
  gcloud iam service-accounts get-iam-policy $sa --project=$P --format='value(bindings.role,bindings.members)' 2>&1 | sed 's/^/         /'
done
echo "       expected: $CUTOFF_SA -> roles/billing.projectManager and roles/browser only; $SCREEN_SA -> roles/serviceusage.serviceUsageConsumer only"

echo "       Workload Identity Federation (pool vercel, provider vercel):"
gcloud iam workload-identity-pools providers describe vercel --workload-identity-pool=vercel --location=global --project=$P \
  --format='value(state,oidc.issuerUri,oidc.allowedAudiences,attributeCondition,attributeMapping)' 2>&1 | sed 's/^/         /'

echo "       Vision quotas (Cloud Quotas API; ids, values, and whether each is fixed):"
gcloud beta quotas info list --service=vision.googleapis.com --project=$P \
  --format='table(quotaId,refreshInterval,isFixed,dimensionsInfos[0].details.value:label=VALUE)' 2>&1 | sed 's/^/         /' | head -40

echo "       Cloud Run functions in the project (none expected before §4):"
gcloud functions list --project=$P --format='value(name,state,environment)' 2>&1 | sed 's/^/         /'
