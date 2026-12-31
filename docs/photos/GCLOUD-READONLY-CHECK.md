# Google Cloud: one read-only check (Cloud Shell)

**What this is.** One paste in Cloud Shell. It reports how the photo-screening setup stands now. **It changes nothing:**
- it reads with `list`, `describe` and `get-iam-policy` only;
- it turns on no API;
- it repeats none of the configuration already done (the project, the free trial, the 100 SEK budget, the alerts).

It replaces step 0 of the runbook (PR #292, "Google Cloud photo screening: exact configuration runbook"). It does not authorize any later step. #306 and #312 are unchanged.

## Steps (about two minutes)

1. Open **console.cloud.google.com**, signed in as yourself.
2. Click the **>_** icon at the top right (**Activate Cloud Shell**). Wait for the prompt.
3. Copy **the whole grey block below**, from the first line to the last. Paste it into Cloud Shell and press **Enter**.
4. If Cloud Shell asks to **Authorize**, click **Authorize**. This lets Cloud Shell read with your account; it changes nothing.
5. Wait for the last line: **"Nothing was changed. Send everything above to Main."**
6. Select the report, copy it, and send it to Main.

**About the report.** It contains project IDs and the billing account ID. These are not secrets. It shows no key, token or e-mail address.

**What each line means.**

| Label | Meaning |
|---|---|
| OK | As expected |
| NOTE | Information, for example a step not done yet |
| ATTENTION | Stop and tell Main before doing anything else in Google Cloud |

Where a check cannot read something without turning on an API, the line says so and names the console page to look at instead. Nothing is turned on.

```bash
cat > /tmp/matchslot-check.sh <<'MATCHSLOT_CHECK'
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
SCREEN=$(echo "$projects" | awk -F'\t' 'tolower($1 $2) ~ /photo-screening|photo screening/ { print $1; exit }')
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
    case "$s:$st" in vision.googleapis.com:enabled) m=att; why="Vision is on: say so to Main (runbook step 9 comes after 1–8)";; vision.googleapis.com:off) m=ok; why="off, as expected before step 9";; *) m=note; why="";; esac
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
fi
for p in $COURT; do
  n=$(ro projects get-iam-policy "$p" --format=json | grep -c "billing-cutoff\|photo-screening")
  [ "$n" = 0 ] && say "$(mark ok) 15 $p grants nothing to the screening accounts" || say "$(mark att) 15 $p mentions a screening account $n times — tell Main"
done
say ""
say "Nothing was changed. Send everything above to Main."
MATCHSLOT_CHECK
bash /tmp/matchslot-check.sh
```

## What it checks

| # | Check | Expected now (7 Dec) |
|---|---|---|
| 1–2 | The screening project and the CourtBook project | both found |
| 3–5 | The trial billing account; the projects it pays for | open; the screening project **only** |
| 6 | CourtBook's billing | not the trial account |
| 7 | The budget: amount, scope, credit treatment, thresholds, Pub/Sub topic | 100 SEK on the screening project. "Credits INCLUDED" and "no topic" mean runbook steps 1 and 2.3 are still to do. If budgets cannot be read from Cloud Shell, the line says where to look |
| 8 | APIs in the screening project | **Vision off** (it comes at step 9) |
| 9–11 | Service accounts, user-managed keys, API keys | **0 keys** |
| 12 | Roles on the screening project | Owner (Paul); nothing unexpected |
| 13–14 | Cut-off function; workload identity pool | none yet (steps 4 and 9.2) |
| 15 | Whether CourtBook grants anything to the screening accounts | nothing |

## How the read-only promise is enforced and tested

- **In the script.** Every call goes through `ro()`. It refuses any command whose verb is not a read (`create`, `delete`, `update`, `enable`, `set`, `add-iam-policy-binding`, `deploy`, `link`, …) before calling `gcloud`.
- **Offline test.** `tools/gcloud/test-readonly-check.sh` replaces `gcloud` with a recorder, with no network and no Google account:
  - T1–T2: all 14 calls are reads, and no write verb reaches `gcloud`.
  - T3–T7: the report reads the fake account correctly.
  - T8: no e-mail address is printed.
  - T9: `ro()` refuses `services enable` and `add-iam-policy-binding`.
