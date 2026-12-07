# Google Cloud: one read-only check (Cloud Shell), rev 2

**What this is.** One paste in Cloud Shell. It compares Google Cloud with the configuration you and ChatGPT verified on 7 Dec, and reports what matches and what differs. **It changes nothing:**
- it only reads (`list`, `describe`, `get-iam-policy`);
- it turns on no API;
- it repeats none of the configuration already done.

**Why rev 2.** The first version (#344) stopped at its budget check. The most likely cause: Google's tool asked, out of sight, whether to turn on the Billing Budget API, and waited for an answer. Rev 2:
- never asks anything;
- gives every read a time limit, and the whole check 10 minutes;
- never reports a read it could not make as "0" or "none". It says **NOT VERIFIED**, says why, and names the console page to look at instead.

You do **not** need to repeat #344's run or any of the individual checks you already did. Run this only when Main asks for a fresh comparison, for example before the cut-off is deployed (runbook §4).

## Steps (about two minutes)

1. Open **console.cloud.google.com**, signed in as yourself.
2. Click the **>_** icon at the top right (**Activate Cloud Shell**). Wait for the prompt.
3. Copy **the whole grey block below**, from the first line to the last. Paste it into Cloud Shell and press **Enter**.
4. If Cloud Shell asks to **Authorize**, click **Authorize**. This lets Cloud Shell read with your account; it changes nothing.
5. Wait for the last line: **"Nothing was changed. Send everything above to Main."** (at most 10 minutes).
6. Copy the report and send it to Main.

**About the report.** It contains project IDs, the project number and the billing account ID. These are not secrets. It shows no key, token or e-mail address.

| Label | Meaning |
|---|---|
| OK | Matches the 7 Dec configuration |
| NOTE | Information, for example "the cut-off is not deployed yet" |
| ATTENTION | Differs from the 7 Dec configuration: tell Main before doing anything else in Google Cloud |
| NOT VERIFIED | This read failed (permission, an API that is off, no answer in time). Nothing is concluded from it. The line names the console page to look at instead. |

The summary at the end counts each label. If anything was not verified, it says **PARTIAL** and lists those items.

```bash
cat > /tmp/matchslot-check.sh <<'MATCHSLOT_CHECK'
#!/usr/bin/env bash
# MatchSlot photo screening: ONE read-only check of Google Cloud, for Cloud Shell (rev 2, 8 Dec; replaces #344's).
#
# Paul pastes the one line from docs/photos/GCLOUD-READONLY-CHECK.md into Cloud Shell and sends the report. It prints
# project IDs, the project number and the billing account ID (not secrets); no key, token or e-mail address.
#
# It CHANGES NOTHING, and compares what it reads with the configuration Paul and ChatGPT verified on 7 Dec (EXPECTED
# below). Rev 2 fixes what stalled and misled rev 1 (#344):
#   * never interactive: CLOUDSDK_CORE_DISABLE_PROMPTS=1, stdin closed. A gcloud call that would offer to enable an API
#     (most likely what stalled rev 1's budget check) fails at once instead;
#   * bounded: every call has a time limit (GC_TIMEOUT seconds, default 40); the one-line paste adds a 10-minute limit;
#   * a read that fails (permission, API off, time limit, anything) is reported NOT VERIFIED with the reason class and
#     where to look in the console. It is never counted as "0", "none" or "not linked";
#   * a summary names every item that was not verified: a partial report says it is partial.
# Every gcloud call goes through ro(), which refuses any verb that is not a read before calling gcloud.
set -u
export CLOUDSDK_CORE_DISABLE_PROMPTS=1
GC_TIMEOUT=${GC_TIMEOUT:-40}
exec </dev/null

# ------------------------------------------------------------------ what was verified on 7 Dec (Paul + ChatGPT)
P=matchslot-photo-screening
PN=176901117926
OTHER_ON_ACCOUNT=project-ffef8a87-d2aa-4660-ab9          # "My First Project": same billing account, NOT in the budget
FIREBASE="matchslot-staging matchslot-production"         # push projects: Spark plan, must have no billing link
BUDGET=0e086c2c-cedd-42fe-b1ea-3771627a86c4
TOPIC=matchslot-budget-alerts
SUB=matchslot-budget-alerts-sub
BUDGET_PUBLISHER=billing-budget-alert@system.gserviceaccount.com
CUTOFF_SA=matchslot-billing-cutoff@$P.iam.gserviceaccount.com
SCREEN_SA=photo-screening-staging@$P.iam.gserviceaccount.com
APIS="vision.googleapis.com cloudbilling.googleapis.com cloudfunctions.googleapis.com cloudbuild.googleapis.com run.googleapis.com artifactregistry.googleapis.com pubsub.googleapis.com eventarc.googleapis.com iamcredentials.googleapis.com sts.googleapis.com"
WIF_ISSUER=https://oidc.vercel.com/paul-bc50
WIF_AUDIENCE=https://vercel.com/paul-bc50
WIF_CONDITION='assertion.sub == "owner:paul-bc50:project:courtbook-staging:environment:preview"'

N_OK=0; N_ATT=0; N_NV=0; NOT_VERIFIED=()
line() { printf '%-12s %s\n' "$1" "$2"; }
ok()  { N_OK=$((N_OK + 1)); line "OK" "$1"; }
att() { N_ATT=$((N_ATT + 1)); line "ATTENTION" "$1"; }
note(){ line "NOTE" "$1"; }
nv()  { N_NV=$((N_NV + 1)); NOT_VERIFIED+=("$1"); line "NOT VERIFIED" "$1 — $2${3:+; look instead: $3}"; }

OUT=""; WHY=""
# ro <gcloud args…>: read-only call, bounded. Sets OUT (stdout) and WHY (a reason class when it failed). Returns its status.
ro() {
  local verb="" a err rc
  for a in "$@"; do
    case "$a" in -*) continue;; esac
    case "$a" in
      list|describe|get-iam-policy|get-value|list-subscriptions) verb=$a; break;;
      create|delete|update|enable|disable|set|unset|add-iam-policy-binding|remove-iam-policy-binding|set-iam-policy|deploy|link|unlink|undelete|patch|call|activate|login|revoke|import|publish|pull|acknowledge|seek)
        OUT=""; WHY="refused: not read-only"; echo "REFUSED (not read-only): gcloud $*" >&2; return 97;;
    esac
  done
  [ -n "$verb" ] || { OUT=""; WHY="refused: no read-only verb"; echo "REFUSED (no read-only verb): gcloud $*" >&2; return 97; }
  err=$(mktemp); OUT=$(timeout "$GC_TIMEOUT" gcloud "$@" 2>"$err"); rc=$?
  WHY=""
  if [ $rc -ne 0 ]; then
    if [ $rc = 124 ]; then WHY="no answer within ${GC_TIMEOUT}s"
    elif grep -qiE "has not been used|is not enabled|SERVICE_DISABLED|API \[.*\] not enabled" "$err"; then WHY="the API this read needs is off (not turned on by this check)"
    elif grep -qiE "PERMISSION_DENIED|does not have permission|403|forbidden" "$err"; then WHY="permission denied to this account"
    elif grep -qiE "NOT_FOUND|404|was not found" "$err"; then WHY="not found"
    else WHY="gcloud failed (exit $rc)"; fi
  fi
  rm -f "$err"; return $rc
}

echo "MatchSlot Google Cloud read-only check, rev 2 — $(date -u '+%Y-%m-%d %H:%M UTC')"
echo "Compares Google Cloud with the configuration verified on 7 Dec. Changes nothing."
echo

# ------------------------------------------------------------------ 1 the project
if ro projects describe "$P" --format="value(projectNumber,lifecycleState)"; then
  [ "$(echo "$OUT" | cut -f1)" = "$PN" ] && ok "1 project $P is number $PN ($(echo "$OUT" | cut -f2))" || att "1 project $P has number '$(echo "$OUT" | cut -f1)', expected $PN"
else nv "1 project $P" "$WHY" "the project picker"; fi

# ------------------------------------------------------------------ 2–4 billing
BA=""
if ro billing projects describe "$P" --format="value(billingAccountName,billingEnabled)"; then
  BA=$(echo "$OUT" | cut -f1 | sed 's#billingAccounts/##'); en=$(echo "$OUT" | cut -f2)
  [ -n "$BA" ] && [ "$en" = True ] && ok "2 $P billing: account $BA, enabled" || att "2 $P billing: account '${BA:-none}', enabled '$en'"
else nv "2 $P billing link" "$WHY" "Billing → Account management"; fi
if [ -n "$BA" ]; then
  if ro billing projects list --billing-account="$BA" --format="value(projectId)"; then
    others=$(echo "$OUT" | grep -v "^$P$" | grep . | tr '\n' ' ')
    unknown=$(echo "$others" | tr ' ' '\n' | grep . | grep -vx "$OTHER_ON_ACCOUNT" | tr '\n' ' ')
    if [ -z "$others" ]; then ok "3 billing account $BA pays for $P only"
    elif [ -z "$unknown" ]; then note "3 billing account $BA also pays for $OTHER_ON_ACCOUNT (My First Project), as known on 7 Dec: outside the budget and outside the cut-off (operational isolation item, runbook §8.5)"
    else att "3 billing account $BA also pays for projects not known on 7 Dec: $unknown"; fi
  else nv "3 projects on billing account $BA" "$WHY" "Billing → Account management → Projects"; fi
fi
for f in $FIREBASE; do
  if ro billing projects describe "$f" --format="value(billingAccountName,billingEnabled)"; then
    fa=$(echo "$OUT" | cut -f1 | sed 's#billingAccounts/##')
    if [ -z "$fa" ]; then ok "4 push project $f has no billing account (Spark): no budget event can touch it"
    elif [ "$fa" = "$BA" ]; then att "4 push project $f is on the SCREENING billing account $fa"
    else att "4 push project $f has billing account $fa (expected none: Spark)"; fi
  else nv "4 billing of push project $f" "$WHY" "Firebase console → $f → Usage and billing"; fi
done

# ------------------------------------------------------------------ 5 the budget (needs the Billing Budget API; not turned on here)
if [ -n "$BA" ]; then
  if ro billing budgets describe "$BUDGET" --billing-account="$BA" \
       --format="value(amount.specifiedAmount.units,amount.specifiedAmount.currencyCode,budgetFilter.projects,budgetFilter.creditTypesTreatment,notificationsRule.pubsubTopic,thresholdRules)"; then
    IFS=$'\t' read -r units cur scope credits topic thr <<< "$OUT"
    [ "$units $cur" = "100 SEK" ] && ok "5a budget $BUDGET: 100 SEK" || att "5a budget amount '$units $cur', expected 100 SEK"
    [ "$(echo "$scope" | tr ';' '\n' | grep . | sort -u | tr '\n' ' ')" = "projects/$PN " ] && ok "5b budget scope: $P only" || att "5b budget scope '$scope', expected projects/$PN only"
    [ "$topic" = "projects/$P/topics/$TOPIC" ] && ok "5c budget publishes to $TOPIC" || att "5c budget topic '${topic:-none}', expected projects/$P/topics/$TOPIC"
    note "5d credits treatment: ${credits:-unknown} (7 Dec: savings excluded); thresholds: $(echo "$thr" | grep -oE "thresholdPercent': [0-9.]+" | sed "s/thresholdPercent': //" | paste -sd' ' -) (expected 0.5 0.9 1.0, actual spend)"
  else nv "5 budget $BUDGET (amount, scope, topic, thresholds)" "$WHY" "Billing → Budgets & alerts → the budget → Edit"; fi
fi

# ------------------------------------------------------------------ 6 Pub/Sub
if ro pubsub topics describe "$TOPIC" --project="$P" --format="value(name)"; then ok "6a topic $TOPIC exists"; else nv "6a topic $TOPIC" "$WHY" "Pub/Sub → Topics"; fi
if ro pubsub topics list-subscriptions "$TOPIC" --project="$P" --format="value(.)"; then
  echo "$OUT" | grep -q "/subscriptions/$SUB$" && ok "6b subscription $SUB is on the topic" || att "6b subscription $SUB not on the topic (found: $(echo "$OUT" | sed 's#.*/##' | paste -sd' ' -))"
else nv "6b subscriptions of $TOPIC" "$WHY" "Pub/Sub → Subscriptions"; fi
if ro pubsub topics get-iam-policy "$TOPIC" --project="$P" --format=json; then
  echo "$OUT" | tr -d ' \n' | grep -q "\"members\":\[[^]]*serviceAccount:$BUDGET_PUBLISHER[^]]*\],\"role\":\"roles/pubsub.publisher\"" \
    && ok "6c the budget service may publish to the topic" || att "6c the budget publisher binding is not as expected"
else nv "6c who may publish to $TOPIC" "$WHY" "Pub/Sub → Topics → $TOPIC → Permissions"; fi

# ------------------------------------------------------------------ 7 APIs
if ro services list --enabled --project="$P" --format="value(config.name)"; then
  missing=""; for s in $APIS; do echo "$OUT" | grep -qx "$s" || missing="$missing $s"; done
  [ -z "$missing" ] && ok "7 the ten APIs enabled on 7 Dec are enabled" || att "7 not enabled:$missing"
  echo "$OUT" | grep -qx aiplatform.googleapis.com && att "7b Vertex AI (aiplatform) is enabled: not part of the design"
else nv "7 enabled APIs" "$WHY" "APIs & Services → Enabled APIs"; fi

# ------------------------------------------------------------------ 8 identities and keys
for sa in $CUTOFF_SA $SCREEN_SA; do
  short=${sa%%@*}
  if ro iam service-accounts describe "$sa" --project="$P" --format="value(disabled)"; then ok "8a service account $short exists"
  else nv "8a service account $short" "$WHY" "IAM & Admin → Service accounts"; continue; fi
  if ro iam service-accounts keys list --iam-account="$sa" --managed-by=user --format="value(name)"; then
    n=$(echo "$OUT" | grep -c .); [ "$n" = 0 ] && ok "8b $short: 0 user-managed keys" || att "8b $short: $n user-managed key(s) (none expected)"
  else nv "8b keys of $short" "$WHY" "IAM & Admin → Service accounts → $short → Keys"; fi
  if ro iam service-accounts get-iam-policy "$sa" --project="$P" --format=json; then
    n=$(echo "$OUT" | grep -c '"members"'); [ "$n" = 0 ] && ok "8c nobody is granted to act as $short" || att "8c $n binding(s) let someone act as $short (7 Dec: none; Vercel impersonation withheld)"
  else nv "8c who may act as $short" "$WHY" "IAM & Admin → Service accounts → $short → Principals with access"; fi
done
if ro projects get-iam-policy "$P" --flatten="bindings[].members" --format="value(bindings.members,bindings.role)"; then
  roles_of() { echo "$OUT" | awk -F'\t' -v m="serviceAccount:$1" '$1 == m { print $2 }' | sort | paste -sd, -; }
  r=$(roles_of "$CUTOFF_SA"); [ "$r" = "roles/billing.projectManager,roles/browser" ] && ok "8d cut-off identity: billing.projectManager + browser on $P only" || att "8d cut-off identity roles '$r'"
  r=$(roles_of "$SCREEN_SA"); [ "$r" = "roles/serviceusage.serviceUsageConsumer" ] && ok "8e screening identity: serviceUsageConsumer only" || att "8e screening identity roles '$r'"
else nv "8d/8e project roles of the two identities" "$WHY" "IAM & Admin → IAM"; fi
if ro services api-keys list --project="$P" --format="value(uid)"; then
  n=$(echo "$OUT" | grep -c .); [ "$n" = 0 ] && ok "8f API keys: 0" || att "8f API keys: $n (none expected)"
else nv "8f API keys" "$WHY" "APIs & Services → Credentials → API keys"; fi

# ------------------------------------------------------------------ 9 keyless federation
if ro iam workload-identity-pools providers describe vercel --workload-identity-pool=vercel --location=global --project="$P" \
     --format="value(state,oidc.issuerUri,oidc.allowedAudiences,attributeCondition,attributeMapping)"; then
  IFS=$'\t' read -r st iss aud cond map <<< "$OUT"
  [ "$st" = ACTIVE ] && [ "$iss" = "$WIF_ISSUER" ] && [ "$aud" = "$WIF_AUDIENCE" ] && ok "9a provider vercel: ACTIVE, issuer and audience as on 7 Dec" || att "9a provider: state '$st', issuer '$iss', audience '$aud'"
  [ "$cond" = "$WIF_CONDITION" ] && ok "9b condition: Preview deployments of courtbook-staging only (any branch: see VISION-AUTH.md)" || att "9b condition is '$cond'"
else nv "9 federation provider vercel/vercel" "$WHY" "IAM & Admin → Workload Identity Federation"; fi

# ------------------------------------------------------------------ 10 the cut-off function (expected: not deployed yet)
if ro functions list --project="$P" --format="value(name,state)"; then
  fn=$(echo "$OUT" | sed 's#.*/##' | paste -sd' ' -)
  [ -z "$fn" ] && note "10 no function deployed: the automatic cut-off is NOT active (runbook §4 not done)" || note "10 functions: $fn"
else nv "10 deployed functions" "$WHY" "Cloud Run → Services"; fi

echo
echo "Summary: $N_OK OK, $N_ATT ATTENTION, $N_NV NOT VERIFIED."
if [ $N_NV -gt 0 ]; then
  echo "This report is PARTIAL. Not verified (a failed read is never taken as 'none'):"
  for x in "${NOT_VERIFIED[@]}"; do echo "  - $x"; done
fi
echo "Nothing was changed. Send everything above to Main."
MATCHSLOT_CHECK
timeout 600 bash /tmp/matchslot-check.sh
```

## What it compares with (7 Dec, verified by Paul and ChatGPT)

| Item | Expected |
|---|---|
| Project | `matchslot-photo-screening`, number 176901117926, free trial, billing enabled |
| Billing account | Also pays for `project-ffef8a87-d2aa-4660-ab9` ("My First Project"). That project is **outside** the budget and **outside** the cut-off. Reported as NOTE, not ATTENTION. Any other project is ATTENTION. |
| Push projects | `matchslot-staging` and `matchslot-production` (Firebase, Spark plan): no billing account, so no budget event or cut-off can affect them |
| Budget | `0e086c2c-…-3771627a86c4`: 100 SEK monthly, the screening project only, alerts at 50/90/100 % of actual spend, publishes to `matchslot-budget-alerts`. Alerts only: **not a cap**. |
| Pub/Sub | Topic `matchslot-budget-alerts`; pull subscription `matchslot-budget-alerts-sub`; `billing-budget-alert@system.gserviceaccount.com` may publish |
| APIs | Vision, Billing, Functions, Build, Run, Artifact Registry, Pub/Sub, Eventarc, IAM Credentials, STS |
| Identities | `matchslot-billing-cutoff`: `billing.projectManager` + `browser`. `photo-screening-staging`: `serviceUsageConsumer`. Both: no user-managed key, nobody allowed to act as them (Vercel impersonation withheld). No API key. |
| Keyless federation | Pool and provider `vercel`, ACTIVE; issuer `https://oidc.vercel.com/paul-bc50`; audience `https://vercel.com/paul-bc50`; condition: Preview deployments of `courtbook-staging` |
| Cut-off function | Not deployed (the automatic cut-off is **not active**) |

## Tested

Offline, with a fake `gcloud`: `bash tools/gcloud/test-readonly-check.sh` (T1–T18). The test covers every read, refused writes, permission and API-off failures, a hanging call, the budget prompt that stopped rev 1, unknown projects, keys and impersonation bindings. It also checks that this page's block is the script, byte for byte.
