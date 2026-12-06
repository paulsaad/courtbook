# Google Cloud for photo screening: exact configuration runbook (Main, 6 Dec, late night)

**Authoritative for the Google Cloud configuration.** It replaces the console steps in `VISION-CONFIG.md` (steps 1–6b)
and `VISION-AUTH.md` (option D steps 1–6). Those documents remain the reasoning: options compared, costs, and what
SafeSearch does and does not catch. The 0.8.0 plan (PR #292, §7) points here.

**Status.** Nothing in this document is authorized yet, except the read-only checks in step 0. Each later step is a
configuration change; Paul approves it before running it. No Vision credential, no cut-off, no photo uploads.

**What Paul has already done (6 Dec):**
- the dedicated project `matchslot-photo-screening`;
- the free trial (3,061 SEK, expires 7 Mar 2027) and its billing account, linked to the project;
- a monthly **100 SEK** budget, scoped to that project only;
- e-mail alerts at 50, 90 and 100 % of actual spend.

## 0. Facts this runbook relies on (checked 6 Dec against Google's documentation)

- **A budget is not a spending cap.** It only measures and notifies. Google's notifications arrive with a delay, and
  spending continues until the cut-off acts. Google says the cut-off steps do not guarantee you stay within budget.
- **Google's "spend cap" budgets do not cover Vision.** They exist for Gemini, the Gemini Enterprise Agent Platform,
  Cloud Run and Cloud Run functions only (GA, Nov 2026). The cut-off below remains the protection for Vision.
- **The cut-off unlinks billing from one project.** That stops **every** paid service in that project. Google warns
  resources may eventually be deleted. This project will hold only screening, so that is the intended effect:
  uploads then answer "screening unavailable" and nothing is published.
- **Google's own sample grants the function "Billing Account Administrator" on the billing account. We do not.**
  That role can unlink any project on the account. Ours gets **Project Billing Manager on the screening project only**,
  which holds the one permission needed (`resourcemanager.projects.deleteBillingAssignment`) for that project and no
  other.
- **The free trial is non-billable.** Nothing is charged to the card until Paul upgrades. If the trial ends
  (7 Mar 2027, or the credit is used up) without an upgrade, Google closes the billing account and stops the project.
  Screening then fails closed. Upgrading is a separate decision, needed before uploads go live.
- **During the trial, the credit hides the spend.** With the default budget settings, the trial credit is subtracted
  from every cost, so the budget sees about 0. Neither the alerts nor the cut-off would ever fire, and nothing could
  be tested. Step 1 fixes this: the budget measures cost **before** credits.
- **Vision quotas exist per minute only.** "Requests per minute" (1,800 by default) counts SafeSearch requests.
  There is no daily Vision quota: our database cap (500 screenings a day) is the daily bound. A request can carry
  16 images, so a misuse at 10 requests a minute could still cost about $345 a day in SafeSearch, until the cut-off
  acts. Federation (step 9) makes such a misuse require code running inside our own staging deployment.
- **The 100 SEK amount.** The first 1,000 images a month are free; then $1.50 per 1,000. So 100 SEK (about $10) is
  reached at roughly 7,000 screenings in a month. A pilot needs a few hundred. If legitimate use ever approached that,
  the cut-off would stop screening (fail closed). Raise the budget before raising our daily cap.

## Inputs (none of them is secret; Paul may send them to Main)

| Name | What | Where it comes from |
|---|---|---|
| `PROJECT_ID` | the screening project's **ID** (may differ from its name) | step 0.1 |
| `PROJECT_NUMBER` | its number | step 0.1 |
| `BILLING_ACCOUNT` | the trial billing account ID, `XXXXXX-XXXXXX-XXXXXX` | step 0.2 |
| `COURTBOOK_PROJECT` | the existing CourtBook project's ID | step 0.1 |
| `BUDGET_ID` | the budget's ID | step 2.3 |
| `VERCEL_TEAM` | the Vercel team slug | step 9 |

All commands run in **Cloud Shell**: the `>_` icon at the top right of the Google Cloud console. Paste one block at a
time. Every command names its project explicitly, so the console's selected project does not matter.

## Step 0. Read-only checks (no change; may be run now)

**0.1 Project IDs.**
```bash
gcloud projects list --format="table(projectId, name, projectNumber)"
```
You should see `matchslot-photo-screening` (its ID and number) and the CourtBook project. Note both IDs and the number.

**0.2 Which projects the trial billing account pays for.** Then set the variables used everywhere below. Replace the
values in capitals.
```bash
gcloud billing accounts list
export PROJECT_ID=THE_SCREENING_PROJECT_ID
export PROJECT_NUMBER=ITS_NUMBER
export BILLING_ACCOUNT=THE_ACCOUNT_ID
export COURTBOOK_PROJECT=THE_COURTBOOK_PROJECT_ID
export REGION=europe-west1
gcloud billing projects list --billing-account="$BILLING_ACCOUNT" --format="table(projectId, billingEnabled)"
gcloud billing projects describe "$COURTBOOK_PROJECT" --format="value(billingAccountName, billingEnabled)"
```
You should see:
- the trial account, **open**;
- under it, **only** the screening project, `billingEnabled True`;
- for CourtBook, either an empty billing account with `False`, or a **different** account.

**If CourtBook is linked to the same billing account, stop and tell Main.** The design still cannot touch it (see
step 8), but Main then adds one more safeguard first: the billing-link lock in 8.5.

Cloud Shell forgets the variables when it closes. Re-run the `export` lines before each later step.

## Step 1. Make the budget measure cost before credits (configuration)

Console → **Billing** → **Budgets & alerts** → the 100 SEK budget → **Edit**.

1. **Scope:**
   - Projects: **only** the screening project.
   - Services: **all services**, so the cut-off function's own tiny cost counts too.
   - **Savings** (older consoles: **Credits**): **untick every box**, including the free-trial or promotional credit.
     The progress bar should now show the cost before credits.
2. **Amount:** keep **100 SEK**, "Specified amount", monthly.
3. **Actions:**
   - Keep 50 %, 90 % and 100 % on **Actual**.
   - Add **100 % on Forecasted**: an early e-mail when the month is heading over the amount.
   - Keep "Email alerts to billing admins and users".
   - Leave "Connect a Pub/Sub topic" for step 2.3.
4. **Save.**

## Step 2. Topic and connection (configuration)

**2.1 APIs** (in the screening project only):
```bash
gcloud services enable cloudbilling.googleapis.com pubsub.googleapis.com cloudfunctions.googleapis.com \
  run.googleapis.com cloudbuild.googleapis.com artifactregistry.googleapis.com eventarc.googleapis.com \
  logging.googleapis.com --project="$PROJECT_ID"
```
You should see "Operation … finished successfully".

**2.2 Topic:**
```bash
gcloud pubsub topics create billing-alerts --project="$PROJECT_ID"
```
You should see "Created topic [projects/…/topics/billing-alerts]".

**2.3 Connect it to the budget.**
1. Edit the budget → **Actions** → tick **Connect a Pub/Sub topic to this budget**.
2. Choose the screening project, then `billing-alerts`. If the console offers to grant the budget permission to
   publish, accept.
3. Save, then reopen the budget: **Manage notifications** shows the **budget ID**.
4. In Cloud Shell:
   ```bash
   export BUDGET_ID=THE_BUDGET_ID
   ```

## Step 3. The two service accounts and their only roles (configuration)

```bash
gcloud iam service-accounts create billing-cutoff \
  --display-name="Billing cut-off (photo screening only)" --project="$PROJECT_ID"
gcloud iam service-accounts create billing-cutoff-trigger \
  --display-name="Billing cut-off trigger" --project="$PROJECT_ID"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:billing-cutoff@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role=roles/billing.projectManager --condition=None
```
You should see two "Created service account" lines and the updated policy.

**Grant nothing else to either account.** In particular:
- no role on the billing account;
- no role on the CourtBook project;
- no Owner or Editor;
- no keys.

## Step 4. Deploy the function, in dry-run mode (configuration)

The code is in the public repository at a fixed commit. It has been reviewed and tested, and has never been deployed:
`ops/gcp/billing-cutoff/` (`decide.js`, `index.js`, 10 tests).

What it does with each message:
- **another budget's ID:** ignored;
- **cost below the amount:** nothing;
- **cost at or above the amount:** unlinks billing from `TARGET_PROJECT`. That project is fixed at deployment and is
  **never** read from the message;
- **`DRY_RUN=true`:** it only logs what it would do.

```bash
cd ~ && rm -rf courtbook && git clone -q https://github.com/paulsaad/courtbook.git && cd courtbook \
  && git checkout -q d9865b8684f40229752e2539685e608c49af108c && git log -1 --format=%H
```
You should see exactly `d9865b8684f40229752e2539685e608c49af108c`. If not, stop.

```bash
gcloud functions deploy billing-cutoff --project="$PROJECT_ID" --region="$REGION" --gen2 --runtime=nodejs22 \
  --source=ops/gcp/billing-cutoff --entry-point=stopBilling --trigger-topic=billing-alerts \
  --service-account="billing-cutoff@${PROJECT_ID}.iam.gserviceaccount.com" \
  --trigger-service-account="billing-cutoff-trigger@${PROJECT_ID}.iam.gserviceaccount.com" \
  --max-instances=1 --memory=256Mi --timeout=60s \
  --set-env-vars="TARGET_PROJECT=${PROJECT_ID},EXPECTED_BUDGET_ID=${BUDGET_ID},DRY_RUN=true"
gcloud functions add-invoker-policy-binding billing-cutoff --region="$REGION" --project="$PROJECT_ID" \
  --member="serviceAccount:billing-cutoff-trigger@${PROJECT_ID}.iam.gserviceaccount.com"
```
You should see `state: ACTIVE` after a few minutes.

If the deploy fails, send Main the **last error line**. Do not grant roles to fix it. New projects sometimes need a
build permission, and Main will name the exact one.

## Step 5. Tests in dry-run mode (each publishes a synthetic message; nothing is changed)

After each test, wait about a minute, then read the log:
```bash
gcloud functions logs read billing-cutoff --region="$REGION" --project="$PROJECT_ID" --limit=5
```

| Test | Command | Log should show |
|---|---|---|
| T1 over budget | `gcloud pubsub topics publish billing-alerts --project="$PROJECT_ID" --attribute="budgetId=${BUDGET_ID},schemaVersion=1.0" --message='{"budgetDisplayName":"TEST","costAmount":150,"budgetAmount":100,"currencyCode":"SEK","costIntervalStart":"2026-12-01T00:00:00Z","budgetAmountType":"SPECIFIED_AMOUNT"}'` | `"result":"dry_run_would_disable"` with your project ID |
| T2 another budget | the same, with `budgetId=not-ours` | `"why":"other_budget"` |
| T3 below budget | the same as T1 with `"costAmount":10` | `"why":"below_budget"` |
| T4 real messages | nothing to send: wait some hours | entries with `"why":"below_budget"` and a cost near 0. These come from **Google's budget itself**, which proves the chain budget → topic → function |

After T1:
```bash
gcloud billing projects describe "$PROJECT_ID" --format="value(billingEnabled)"
```
It must still say `True`.

## Step 6. The real cut-off, on a throwaway project (configuration; proves the permission is enough)

This proves the one thing a dry run cannot: that Project Billing Manager on the project alone is enough to unlink it.
It runs on a separate, empty project, so the screening project is never cut off by a test.

```bash
export REAL_PROJECT_ID="$PROJECT_ID"
export PROJECT_ID="matchslot-cutoff-test-$((RANDOM % 9000 + 1000))"
gcloud projects create "$PROJECT_ID" --name="cut-off test (delete after)"
gcloud billing projects link "$PROJECT_ID" --billing-account="$BILLING_ACCOUNT"
export BUDGET_ID=T5-synthetic
```

Then repeat **2.1, 2.2, 3 and 4** exactly as written, with two changes:
- skip 2.3 (no real budget is needed);
- in the deploy line, write `DRY_RUN=false` instead of `DRY_RUN=true`.

Then publish T1, read the log, and check every project:
```bash
gcloud billing projects describe "$PROJECT_ID" --format="value(billingEnabled)"
gcloud billing projects describe "$REAL_PROJECT_ID" --format="value(billingEnabled)"
gcloud billing projects describe "$COURTBOOK_PROJECT" --format="value(billingAccountName, billingEnabled)"
```
Expected:
- the log shows `"result":"billing_disabled"`;
- the test project: **False**;
- the screening project: still **True**;
- CourtBook: **unchanged** from step 0.2.

Then remove the test project and restore the variables:
```bash
gcloud projects delete "$PROJECT_ID"
export PROJECT_ID="$REAL_PROJECT_ID"
```

**If the log shows `PERMISSION_DENIED` instead:** send Main the line. The fallback is **Billing Account User** on
the billing account. That role can only **link** projects; combined with Project Billing Manager on the screening
project alone, it still cannot change any other project. **Never** Billing Account Administrator.

## Step 7. Arm it (configuration)

Re-run the step 4 deploy block for the screening project (variables restored, `BUDGET_ID` = the real budget ID), with
`DRY_RUN=false`. Then repeat **T3** only: the log shows `below_budget`.

Do **not** repeat T1 once armed: it would really cut off the screening project.

## Step 8. Proof that the cut-off cannot affect CourtBook (read-only checks)

| # | Check | Expected |
|---|---|---|
| 8.1 | `gcloud billing projects list --billing-account="$BILLING_ACCOUNT"` | only the screening project (step 0.2) |
| 8.2 | `gcloud projects get-iam-policy "$COURTBOOK_PROJECT" --format=json \| grep -c "billing-cutoff\|photo-screening"` | `0` |
| 8.3 | `gcloud billing accounts get-iam-policy "$BILLING_ACCOUNT" --format=json \| grep -c "billing-cutoff\|photo-screening"` | `0` |
| 8.4 | Console → **IAM & Admin → Policy Troubleshooter**:<br>• principal `billing-cutoff@<PROJECT_ID>.iam.gserviceaccount.com`;<br>• resource `//cloudresourcemanager.googleapis.com/projects/<COURTBOOK_PROJECT>`;<br>• permission `resourcemanager.projects.deleteBillingAssignment` | **access denied** |
| 8.5 | **Only if CourtBook shares the billing account (0.2):** Billing → Account management → CourtBook → **lock the billing link**. A locked link cannot be removed by anyone until it is unlocked | the lock icon shown |
| 8.6 | `gcloud functions describe billing-cutoff --region="$REGION" --project="$PROJECT_ID" --format="value(serviceConfig.environmentVariables)"` | `TARGET_PROJECT` is the screening project; `DRY_RUN` is `false` |

Why this holds:
- The function's identity has **one** role, Project Billing Manager, on **one** project (8.2–8.4).
- Its code acts only on `TARGET_PROJECT`, fixed at deployment (8.6).
- The budget watches only the screening project.
- So no message, and no bug in the code, can change billing on CourtBook.

## Step 9. Vision API, quotas and credentials (configuration; after steps 1–8)

**9.1 Enable Vision, then lower its quotas at once.** Quotas can only be lowered once the API is enabled. With no
credential yet, nothing can call it except Paul's own account.
```bash
gcloud services enable vision.googleapis.com --project="$PROJECT_ID"
```
Then: Console → **IAM & Admin → Quotas & system limits** → filter **Service: Cloud Vision API**. For each row below,
tick it → **Edit quotas** → new value → **Submit**. The free trial forbids raising quotas, not lowering them.

| Quota | Default | New value |
|---|---|---|
| Requests per minute (except request types listed below) | 1,800 | **10**, or the lowest accepted |
| Any "per minute per user" variant, if listed | — | **10** |
| Label detection requests per minute | 1,800 | **0**, or the lowest accepted |
| Text detection requests per minute | 1,800 | **0**, or the lowest accepted |
| Asynchronous image annotation: images in processing | 8,000 | **0**, or the lowest accepted |
| Asynchronous document text detection: pages in processing | 10,000 | **0**, or the lowest accepted |
| Celebrity recognition requests per minute | 0 | leave at 0 |

Send Main the values the console accepted.

**9.2 Credentials: Workload Identity Federation, with no key anywhere** (`VISION-AUTH.md` option D, the recommended
choice). Find the team slug in Vercel: Team Settings → General → **Team URL** (the part after `vercel.com/`).
```bash
export VERCEL_TEAM=THE_TEAM_SLUG
export SUBJECT="owner:${VERCEL_TEAM}:project:courtbook-staging:environment:preview"
gcloud services enable iamcredentials.googleapis.com sts.googleapis.com --project="$PROJECT_ID"
gcloud iam workload-identity-pools create vercel --location=global --display-name="Vercel" --project="$PROJECT_ID"
gcloud iam workload-identity-pools providers create-oidc vercel --location=global --workload-identity-pool=vercel \
  --issuer-uri="https://oidc.vercel.com/${VERCEL_TEAM}" --allowed-audiences="https://vercel.com/${VERCEL_TEAM}" \
  --attribute-mapping="google.subject=assertion.sub" \
  --attribute-condition="assertion.sub == '${SUBJECT}'" --project="$PROJECT_ID"
gcloud iam service-accounts create photo-screening-staging \
  --display-name="Photo screening (staging)" --project="$PROJECT_ID"
gcloud projects add-iam-policy-binding "$PROJECT_ID" \
  --member="serviceAccount:photo-screening-staging@${PROJECT_ID}.iam.gserviceaccount.com" \
  --role=roles/serviceusage.serviceUsageConsumer --condition=None
gcloud iam service-accounts add-iam-policy-binding \
  "photo-screening-staging@${PROJECT_ID}.iam.gserviceaccount.com" --project="$PROJECT_ID" \
  --role=roles/iam.workloadIdentityUser \
  --member="principal://iam.googleapis.com/projects/${PROJECT_NUMBER}/locations/global/workloadIdentityPools/vercel/subject/${SUBJECT}"
```

**9.3 Proof that no stored credential exists (read-only):**
```bash
gcloud iam service-accounts keys list --iam-account="photo-screening-staging@${PROJECT_ID}.iam.gserviceaccount.com" --managed-by=user
gcloud iam service-accounts keys list --iam-account="billing-cutoff@${PROJECT_ID}.iam.gserviceaccount.com" --managed-by=user
gcloud services api-keys list --project="$PROJECT_ID"
```
Each should list **0 items**.

**Fallback, only if federation cannot be made to work** (`VISION-CONFIG.md` step 4):
- an API key restricted to the **Cloud Vision API** only;
- stored only as a Sensitive Vercel variable for `staging-web` Preview;
- never pasted in chat.

An IP restriction is not possible, because Vercel has no fixed addresses. That is why federation is preferred.

The Vercel side (OIDC issuer mode, the four `GCP_*` variables on `staging-web` only) is **staging configuration**, a
separate approval: plan §7, F3.

## Step 10. Watching spend before credits, during the trial

| What | Where | Shows |
|---|---|---|
| The budget (after step 1) | Billing → Budgets & alerts | the month's cost **before** credits against 100 SEK. Alerts and the cut-off act on this figure, so they work during the trial |
| Cost by service and SKU | Billing → **Reports** → Projects: the screening project → **Savings/Credits: untick all** → Group by: SKU | what each item would cost without the trial credit |
| Vision requests (minutes, not hours) | APIs & Services → **Cloud Vision API → Metrics** | requests, errors, latency; **by credential** once federation is used. While uploads are paused this must stay at **0** |
| The cut-off's decisions | `gcloud functions logs read billing-cutoff …` (step 5) | each budget message and what was done |

Optional:
- a Cloud Monitoring alert on the Vision request count (for example, more than 600 in a day), which arrives in
  minutes rather than with billing's delay;
- Main prepares its exact steps if wanted.

## Who holds what, when done

| Principal | Role | On |
|---|---|---|
| Paul | Owner; Billing Account Administrator (the trial's creator) | the screening project; the trial billing account |
| `billing-cutoff@…` (function) | **Project Billing Manager** | the screening project only |
| `billing-cutoff-trigger@…` | **Cloud Run Invoker** | the `billing-cutoff` function only |
| Google's budget service | Pub/Sub Publisher (granted by the console at 2.3) | the `billing-alerts` topic |
| `photo-screening-staging@…` | **Service Usage Consumer** | the screening project only |
| Vercel `courtbook-staging` Preview deployments | **Workload Identity User** | the `photo-screening-staging` account only |

No service account key and no API key exist.

The project's default compute service account may exist with Editor. It is confined to the screening project, is not
used to run anything here, and is left alone: removing it can break builds.

## Re-enabling after a cut-off (Paul)

1. Find out why it fired: the function log (step 5), Vision metrics by credential, and Sentry codes.
2. Fix the cause.
3. Re-link billing: Billing → **Account management** → link the screening project.
4. Keep uploads paused until a staging test upload passes.

Google warns that resources may have been deleted meanwhile. If the function is gone, repeat step 4.
