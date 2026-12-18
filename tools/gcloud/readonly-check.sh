#!/usr/bin/env bash
# MatchSlot photo screening: ONE read-only check of Google Cloud, for Cloud Shell (campaign WS10).
#
# What Paul does: open Cloud Shell (the >_ icon at the top right of console.cloud.google.com), paste the single line
# from docs/photos/GCLOUD-READONLY-CHECK.md, wait about a minute, and send Main the report it prints (it contains
# project IDs and the billing account ID, which are not secrets; it prints no key, token or e-mail address).
#
# It CHANGES NOTHING. Every gcloud call goes through ro(), which refuses any command whose verb is not one of
# list / describe / get-iam-policy / read-only config queries. It enables no API: a check that would need an API turned
# on is reported as "not readable from here" with the console page to look at instead. It does not repeat any
# configuration Paul has already done; it only reports what is there.
set -u
REPORT=""
say() { REPORT+="$1"$'\n'; echo "$1"; }
ro() {   # run a read-only gcloud command, or refuse before calling gcloud
  local verb="" a
  for a in "$@"; do
    case "$a" in -*) continue;; esac
    case "$a" in   # the first word that is a gcloud verb decides
      list|describe|get-iam-policy|get-value) verb=$a; break;;
      create|delete|update|enable|disable|set|unset|add-iam-policy-binding|remove-iam-policy-binding|set-iam-policy|deploy|link|unlink|undelete|patch|call|activate|login|revoke|import)
        echo "REFUSED (not read-only): gcloud $*" >&2; return 97;;
    esac
  done
  [ -n "$verb" ] || { echo "REFUSED (no read-only verb): gcloud $*" >&2; return 97; }
  gcloud "$@" 2>/dev/null
}
mark() { case "$1" in ok) echo "OK       ";; note) echo "NOTE     ";; att) echo "ATTENTION";; esac; }

say "MatchSlot Google Cloud read-only check — $(date -u '+%Y-%m-%d %H:%M UTC')"

# ------------------------------------------------------------------ projects
projects=$(ro projects list --format="value(projectId,name,projectNumber)")
# 18 Dec: the staging path may live in its own project (GCP-ISOLATION-10DEC: matchslot-photo-staging); prefer it when present
SCREEN=$(echo "$projects" | awk -F'\t' 'tolower($1 $2) ~ /photo-staging|photo staging/ { print $1; exit }')
[ -n "$SCREEN" ] || SCREEN=$(echo "$projects" | awk -F'\t' 'tolower($1 $2) ~ /photo-screening|photo screening/ { print $1; exit }')
SCREEN_NO=$(echo "$projects" | awk -F'\t' -v p="$SCREEN" '$1 == p { print $3 }')
COURT=$(echo "$projects" | awk -F'\t' 'tolower($1 $2) ~ /courtbook|matchslot/ && tolower($1 $2) !~ /photo/ { print $1 }' | tr '\n' ' ')
[ -n "$SCREEN" ] && say "$(mark ok) 1 screening project: $SCREEN (number $SCREEN_NO)" || say "$(mark att) 1 no project named like 'photo-screening' was found: tell Main the project list"
[ -n "$COURT" ] && say "$(mark ok) 2 other MatchSlot/CourtBook project(s): $COURT" || say "$(mark note) 2 no CourtBook/MatchSlot project in this account (fine if it lives elsewhere)"

# ------------------------------------------------------------------ billing
accounts=$(ro billing accounts list --format="value(name,displayName,open)")
say "$(mark note) 3 billing accounts: $(echo "$accounts" | awk -F'\t' '{ sub("billingAccounts/", "", $1); printf "%s (%s, open=%s); ", $1, $2, $3 }')"
if [ -n "$SCREEN" ]; then
  link=$(ro billing projects describe "$SCREEN" --format="value(billingAccountName,billingEnabled)")
  BA=$(echo "$link" | awk '{ sub("billingAccounts/", "", $1); print $1 }')
  say "$( [ -n "$BA" ] && echo "$(mark ok)" || echo "$(mark att)") 4 screening project billing: ${BA:-none} (enabled: $(echo "$link" | awk '{print $2}'))"
  if [ -n "$BA" ]; then
    on=$(ro billing projects list --billing-account="$BA" --format="value(projectId)" | tr '\n' ' ')
    others=$(echo "$on" | tr ' ' '\n' | grep -v "^$SCREEN$" | grep . | tr '\n' ' ')
    [ -z "$others" ] && say "$(mark ok) 5 that billing account pays for the screening project only" \
      || say "$(mark att) 5 that billing account also pays for: $others — tell Main before any further step (runbook 8.5)"
  fi
fi
for p in $COURT; do
  cl=$(ro billing projects describe "$p" --format="value(billingAccountName)" | sed 's#billingAccounts/##')
  if [ -n "${BA:-}" ] && [ "$cl" = "$BA" ]; then say "$(mark att) 6 $p is on the SAME billing account as screening — tell Main (runbook 8.5)"
  else say "$(mark ok) 6 $p billing: ${cl:-none} (not the screening account)"; fi
done

# ------------------------------------------------------------------ budget
if [ -n "${BA:-}" ]; then
  budgets=$(ro billing budgets list --billing-account="$BA" --format="value(displayName,amount.specifiedAmount.units,amount.specifiedAmount.currencyCode,budgetFilter.creditTypesTreatment,budgetFilter.projects,thresholdRules,notificationsRule.pubsubTopic)"); rc=$?
  if [ $rc -ne 0 ] || [ -z "$budgets" ]; then
    say "$(mark note) 7 budgets: not readable from Cloud Shell without turning on an API (not done). Look instead: Billing → Budgets & alerts → the budget → Edit: note the amount, the Savings/Credits boxes, and the thresholds"
  else
    while IFS=$'\t' read -r name units cur credits scope thr topic; do
      [ -z "$name" ] && continue
      cr="credits INCLUDED (the trial credit hides spend: runbook step 1 not done yet)"; [ "$credits" = "EXCLUDE_ALL_CREDITS" ] && cr="credits EXCLUDED (measures cost before credits: step 1 done)"
      say "$(mark note) 7 budget '$name': $units $cur, scope $( [ -n "$scope" ] && echo "$scope" | sed 's#projects/##g' || echo 'ALL projects') ; $cr ; topic: ${topic:-none (step 2.3 not done)}"
      say "         thresholds: $(echo "$thr" | grep -oE "thresholdPercent': [0-9.]+|spendBasis': '[A-Z_]+" | sed "s/thresholdPercent': //; s/spendBasis': '//" | paste -sd' ' -)"
    done <<< "$budgets"
  fi
fi

# ------------------------------------------------------------------ inside the screening project
if [ -n "$SCREEN" ]; then
  svc=$(ro services list --enabled --project="$SCREEN" --format="value(config.name)")
  for s in vision.googleapis.com pubsub.googleapis.com cloudfunctions.googleapis.com iamcredentials.googleapis.com sts.googleapis.com; do
    echo "$svc" | grep -qx "$s" && st="enabled" || st="off"
    # 18 Dec (activation phase): federation needs Vision, STS and IAM Credentials on
    case "$s:$st" in vision.googleapis.com:enabled|sts.googleapis.com:enabled|iamcredentials.googleapis.com:enabled) m=ok; why="";;
      vision.googleapis.com:off|sts.googleapis.com:off|iamcredentials.googleapis.com:off) m=att; why="needed for keyless screening: tell Main";; *) m=note; why="";; esac
    say "$(mark $m) 8 API $s: $st ${why:+— $why}"
  done
  sas=$(ro iam service-accounts list --project="$SCREEN" --format="value(email)")
  say "$(mark note) 9 service accounts: $(echo "$sas" | sed -E 's/@.*//' | paste -sd' ' -)$( [ -z "$sas" ] && echo none)"
  keys=0
  for sa in $sas; do n=$(ro iam service-accounts keys list --iam-account="$sa" --managed-by=user --format="value(name)" | grep -c .); keys=$((keys + n)); done
  [ "$keys" = 0 ] && say "$(mark ok) 10 user-managed service account keys: 0" || say "$(mark att) 10 user-managed service account keys: $keys — tell Main (no key should exist)"
  ak=$(ro services api-keys list --project="$SCREEN" --format="value(uid)"); rc=$?
  if [ $rc -ne 0 ]; then say "$(mark note) 11 API keys: not readable without the API Keys API (not turned on). Look instead: APIs & Services → Credentials → API keys"
  else n=$(echo "$ak" | grep -c .); [ "$n" = 0 ] && say "$(mark ok) 11 API keys: 0" || say "$(mark att) 11 API keys: $n — tell Main"; fi
  pol=$(ro projects get-iam-policy "$SCREEN" --format="value(bindings.role)" | tr ';' '\n' | sort | uniq -c | awk '{printf "%s×%s ", $2, $1}')
  say "$(mark note) 12 roles granted on the screening project: $pol"
  fn=$(ro functions list --project="$SCREEN" --format="value(name)" | sed 's#.*/##' | paste -sd' ' -)
  say "$(mark note) 13 functions: ${fn:-none (runbook step 4 not done)}"
  pools=$(ro iam workload-identity-pools list --location=global --project="$SCREEN" --format="value(name)" | sed 's#.*/##' | paste -sd' ' -)
  say "$(mark note) 14 workload identity pools: ${pools:-none (runbook step 9.2 not done)}"
  # 18 Dec: what the website's federation needs (src/lib/playerPhoto/googleAuth.ts; Vercel OIDC, team issuer). staging-web
  # is a PREVIEW deployment of courtbook-staging, so the token's subject is
  # owner:<team>:project:courtbook-staging:environment:preview. A condition that admits only production refuses it.
  WANT_ENV=preview
  for pool in $pools; do
    provs=$(ro iam workload-identity-pools providers list --workload-identity-pool="$pool" --location=global --project="$SCREEN" \
      --format="value(name,state,oidc.issuerUri,oidc.allowedAudiences,attributeCondition,attributeMapping)")
    [ -z "$provs" ] && say "$(mark att) 16 pool $pool has no provider" && continue
    while IFS=$'\t' read -r pname pstate piss paud pcond pmap; do
      [ -z "$pname" ] && continue
      pid=${pname##*/}
      say "$(mark note) 16 provider $pool/$pid: state $pstate; issuer ${piss:-none}; audiences ${paud:-default}"
      say "         condition: ${pcond:-NONE}"
      say "         mapping: $(echo "$pmap" | tr ';' ' ')"
      case "$piss" in https://oidc.vercel.com/*) say "$(mark ok) 17 issuer is Vercel's team issuer (team ${piss#https://oidc.vercel.com/})";;
        *) say "$(mark att) 17 issuer is not https://oidc.vercel.com/<team>: tell Main";; esac
      if [ -z "$pcond" ]; then say "$(mark att) 18 no attribute condition: any Vercel project of the team could get a token — tell Main"
      elif echo "$pcond" | grep -q "courtbook-staging" && echo "$pcond" | grep -q "$WANT_ENV"; then
        say "$(mark ok) 18 the condition names courtbook-staging and $WANT_ENV (staging-web's environment)"
      elif echo "$pcond" | grep -q "courtbook-staging"; then
        say "$(mark att) 18 the condition names courtbook-staging but not $WANT_ENV: staging-web is a Preview deployment, so its tokens are REFUSED — tell Main"
      else say "$(mark att) 18 the condition does not name courtbook-staging — tell Main"; fi
      [ "$pstate" = ACTIVE ] || say "$(mark att) 19 provider $pid is $pstate, not ACTIVE"
    done <<< "$provs"
  done
  for sa in $sas; do
    case "$sa" in *-compute@developer.gserviceaccount.com|*@cloudservices.gserviceaccount.com) continue;; esac
    users=$(ro iam service-accounts get-iam-policy "$sa" --project="$SCREEN" --format=json | grep -o '"principal[^"]*"' | tr -d '"' | paste -sd' ' -)
    roles=$(ro projects get-iam-policy "$SCREEN" --flatten=bindings --filter="bindings.members:serviceAccount:$sa" --format="value(bindings.role)" | paste -sd' ' -)
    say "$(mark note) 20 service account $sa: project roles [${roles:-none}]; workload identity users [${users:-none}]"
    if [ -n "$users" ]; then
      echo "$roles" | grep -qE 'roles/(owner|editor)' && say "$(mark att) 21 $sa has owner/editor: tell Main (only Service Usage Consumer is needed)" \
        || say "$(mark ok) 21 $sa is the impersonated account; roles: ${roles:-none}"
    fi
  done
  q=$(ro beta quotas preferences list --project="$SCREEN" --format="value(quotaId,quotaConfig.preferredValue)" | grep -i vision); rc=$?
  [ -n "$q" ] && say "$(mark note) 22 Vision quota overrides: $(echo "$q" | tr '\t\n' '= ' )" \
    || say "$(mark note) 22 Vision quotas: not readable from here. Look instead: IAM & Admin → Quotas & system limits → filter 'Cloud Vision API' (Requests per minute should be 10)"
  say "$(mark note) 23 for Vercel (courtbook-staging, Preview, branch staging-web): GCP_PROJECT_NUMBER=$SCREEN_NO, GCP_WORKLOAD_IDENTITY_POOL_ID=<pool above>, GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID=<provider above>, GCP_SERVICE_ACCOUNT_EMAIL=<the account in line 21>"
fi
for p in $COURT; do
  n=$(ro projects get-iam-policy "$p" --format=json | grep -c "billing-cutoff\|photo-screening")
  [ "$n" = 0 ] && say "$(mark ok) 15 $p grants nothing to the screening accounts" || say "$(mark att) 15 $p mentions a screening account $n times — tell Main"
done
say ""
say "Nothing was changed. Send everything above to Main."
