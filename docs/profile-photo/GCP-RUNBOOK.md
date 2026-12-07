# Google Cloud for photo screening: runbook, revision 2 (Main, 7 Dec)

**Authoritative for the Google Cloud configuration.** Revision 2 replaces revision 1 (6 Dec).
- It uses the resources **Paul already created** on 6 Dec. Nothing is recreated to match revision 1's names.
- It adds the hardened cut-off, a reviewed deploy script, the IAM verification, the quota answer, the cost table and the
  incident procedure.
- `VISION-CONFIG.md` and `VISION-AUTH.md` remain the reasoning.

**Status.** Nothing here is authorized except the read-only checks in §1. Every later step is a configuration change
that Paul approves first. No Vision credential, no armed cut-off, no impersonation grant, no photo uploads.

## 0. What exists (from Paul's 6 Dec session; §1 verifies it)

| Resource | Value | Revision 1 name (not recreated) |
|---|---|---|
| Project | `matchslot-photo-screening`, number `176901117926`, free trial (about 3,061 SEK, ends 7 Mar 2027), not upgraded | — |
| Budget | `0e086c2c-cedd-42fe-b1ea-3771627a86c4`. 100 SEK a month, this project only, all services, **credits excluded**. Actual-spend alerts at 50, 90 and 100 %. E-mails to the billing admin and the owner. Topic connected | the 100 % *forecast* alert of revision 1 was not set; optional (§9) |
| Topic | `matchslot-budget-alerts`, with default subscription `matchslot-budget-alerts-sub` | `billing-alerts` |
| Cut-off identity | `matchslot-billing-cutoff@matchslot-photo-screening.iam.gserviceaccount.com`. Project Billing Manager and Browser selected; no keys | `billing-cutoff` + `billing-cutoff-trigger` |
| Cut-off function | **not deployed** (an unsaved console form in `us-central1`, containing Google's sample code, does not exist) | — |
| Federation | pool `vercel`, provider `vercel` (OIDC, issuer `https://oidc.vercel.com/paul-bc50`, audience `https://vercel.com/paul-bc50`), mapping `google.subject = assertion.sub`, condition `assertion.sub == "owner:paul-bc50:project:courtbook-staging:environment:preview"` | — |
| Screening identity | `photo-screening-staging@matchslot-photo-screening.iam.gserviceaccount.com`, Service Usage Consumer requested; no keys. **No impersonation grant yet** | — |
| APIs | Vision, IAM Credentials, STS, Cloud Functions, Cloud Run Admin, Cloud Build, Artifact Registry, Eventarc, Pub/Sub, Logging. Cloud Billing: **to verify** | — |

**Decisions in this revision:**
- **One identity for the cut-off.** The existing account serves as both the function's runtime identity and its trigger
  identity. Its only extra right is `run.invoker` on **that one function**, which the deploy script grants. A second
  account adds nothing: it would hold `run.invoker` on the same function.
- **Region `europe-west1`**, not the `us-central1` of the unsaved form. Both are tier-1 priced, and the function handles
  no personal data. The reason is that every MatchSlot resource is in Europe (Vercel `fra1`, Supabase), so data location
  stays one sentence. The region is a flag in `deploy.sh`.
- **No Token Creator role for the Pub/Sub service agent.** Google requires it only for projects whose Pub/Sub service
  agent was enabled on or before 8 April 2021 (Eventarc documentation, "Roles and permissions"). This project is from
  December 2026. Do **not** use "Grant all".

## 1. Read-only checks (may be run now)

In **Cloud Shell**, from a clone of the repository at the reviewed commit:

```bash
bash ops/gcp/check.sh
```

It prints OK, CHECK or STOP per line and changes nothing. It verifies the project number, its billing link, and which
projects share that billing account (see below). It also checks:
- that each API above is enabled, including Cloud Billing and Cloud Quotas;
- the topic and its subscriptions;
- the budget's amount, currency, topic, scope and credit treatment;
- both identities: no keys, their exact project roles, and who may act as them;
- the federation provider;
- the Vision quotas, with whether each is fixed;
- that no function is deployed.

**Billing isolation (Paul's question).**
- The budget screen listed two projects. That only means both are **visible** under the billing account, not that both
  are **linked**.
- `check.sh` lists the projects actually linked. If the CourtBook project is also linked to the trial account:
  - the cut-off still unlinks **only** `matchslot-photo-screening`. Its target is fixed in code, it must equal the
    project the function runs in, and its identity has billing rights on that project alone (§4);
  - nothing changes CourtBook's link; that needs Paul's explicit decision.

Send Main the output, with the billing account ID. It is not secret.

## 2. The cut-off function (code: `ops/gcp/billing-cutoff`, reviewed in its own PR)

| Guard | Where |
|---|---|
| The target is never taken from the message | `decide.js` |
| Production mode: target exactly `matchslot-photo-screening`; budget id, billing account, **SEK**, **100**, fixed-amount budget, schema `1.0` | `decide.js` |
| The target must equal the project the function runs in (metadata server) | `decide.js`, `index.js` |
| Strict JSON numbers only (no strings, booleans, null, negatives, NaN); strict base64 | `decide.js` |
| Period policy: the current budget period, plus the previous one only in the first 3 days of the next (late reports of real spend). Older and future periods ignored. `RESUME_PERIOD` ignores the period that caused a cut-off, after an authorized recovery | `decide.js` |
| Idempotent: billing already off means no write; duplicates are harmless | `index.js` |
| Never re-enables billing: the only write sets an **empty** billing account (a test checks the source) | `index.js`, `decide.test.js` |
| Transient Google errors and lost answers are rethrown, so Pub/Sub redelivers. Permanent ones (permission, not found) are logged as `error_permanent`, not retried forever | `index.js` |
| Dry run is explicit (`DRY_RUN=true` or `false`, nothing else) | `decide.js` |

Tests: `cd ops/gcp/billing-cutoff && node --test`. 27 tests, covering every case in Paul's §17 list.

**Why "notifications several times a day" matters.**
- Google sends the budget's status several times a day **whatever the spend**, at least once, possibly duplicated or out
  of order (Google documentation, "Set up programmatic notifications").
- So the function judges each message on its own content, and the action is idempotent.

## 3. Identities and roles (verify; change only what differs)

| Identity | Exactly these roles | Where | Why |
|---|---|---|---|
| `matchslot-billing-cutoff@…` | `roles/billing.projectManager` (Project Billing Manager) | project `matchslot-photo-screening` | `resourcemanager.projects.deleteBillingAssignment`: the unlink |
| same | `roles/browser` (Browser) | same project | `resourcemanager.projects.get`, needed by `getProjectBillingInfo` (Cloud Billing access-control table); Project Billing Manager does not include it |
| same | `roles/run.invoker` on the **function only** | the function | the Eventarc trigger delivers to it (granted by `deploy.sh`) |
| `photo-screening-staging@…` | `roles/serviceusage.serviceUsageConsumer` | project | Vision calls charged to this project (quota project) |
| Vercel's workload principal | `roles/iam.workloadIdentityUser` on `photo-screening-staging@…` **only** | that account | **not yet**: §6, after spending protection is armed |

**Never grant:**
- Billing Account Administrator: Google's sample uses it, and it can unlink **any** project on the account;
- Owner or Editor on anything;
- any role on the CourtBook project;
- a service-account key.

To remove an extra role found by `check.sh`:

```bash
gcloud projects remove-iam-policy-binding matchslot-photo-screening \
  --member=serviceAccount:<ACCOUNT> --role=<ROLE>
```

## 4. Deploy in dry-run mode (configuration; needs Paul's approval)

```bash
git clone https://github.com/paulsaad/courtbook && cd courtbook && git checkout <REVIEWED_COMMIT>
gcloud config set project matchslot-photo-screening
bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID>
```

The script stops at the first failed precondition:
- the checkout is exactly the reviewed commit, with no local change;
- the tests pass;
- gcloud points at the right project, and its number matches;
- the identity exists, has no key, and has **exactly** the two roles;
- the topic exists;
- the project is linked to that billing account;
- the budget publishes to the topic, and its amount is `100 SEK`.

It then deploys:
- gen2, Node 22, 256 MiB, 0.167 CPU, 60 s, concurrency 1, 0–1 instances, retry on, no public access;
- env `DRY_RUN=true`;
- the commit as a label.

It never deploys anywhere else. **It replaces the console editor**: no copying of files.

## 5. Dry-run tests (each publishes a synthetic message; billing is not changed)

```bash
P=matchslot-photo-screening; B=0e086c2c-cedd-42fe-b1ea-3771627a86c4; A=<BILLING_ACCOUNT_ID>
now=$(date -u +%Y-%m-01T08:00:00Z)
send() { gcloud pubsub topics publish matchslot-budget-alerts --project=$P \
  --attribute=budgetId=$B,billingAccountId=$A,schemaVersion=1.0 \
  --message="{\"budgetDisplayName\":\"test\",\"costAmount\":$1,\"budgetAmount\":100,\"currencyCode\":\"SEK\",\"costIntervalStart\":\"$now\",\"budgetAmountType\":\"SPECIFIED_AMOUNT\"}"; }
send 10      # expect log: action none, below_budget
send 100     # expect log: result dry_run_would_disable
send 250     # expect log: result dry_run_would_disable
gcloud logging read 'resource.type="cloud_run_revision" AND jsonPayload.component="billing-cutoff"' --project=$P --limit=10 --format=json
```

Pass:
- three log lines with the expected results;
- billing still enabled (`gcloud billing projects describe $P`);
- Google's own status messages produce `none` lines several times a day.

## 6. Real disconnection on a disposable project (drill; prepared, **not authorized tonight**)

**Purpose.** Prove that the permission is enough to unlink a real project, without risking the screening project and
without relaxing production's guards.

**Steps.**
1. Paul creates `matchslot-cutoff-drill-<4–12 lowercase letters or digits>`.
2. Link it to the trial account and enable Cloud Billing and Cloud Functions.
3. Give it a budget of **1 SEK** connected to a topic in that project.
4. Give a dedicated drill identity in it Project Billing Manager and Browser on that project.
5. Deploy from the same commit with drill settings:

   ```
   CUTOFF_MODE=drill
   TARGET_PROJECT=matchslot-cutoff-drill-…
   DRILL_BUDGET_AMOUNT=1
   DRILL_CURRENCY=SEK
   DRY_RUN=false
   ```

6. Publish one message with `costAmount` 2.
7. Expect `billing_disabled`, and billing off for that project only.
8. Delete the drill project.

**Why production is untouched.**
- Drill mode accepts only `matchslot-cutoff-drill-*` targets.
- The function acts only on the project it runs in.
- So a drill deployment cannot touch the real project, and the production checks are unchanged.

## 7. Arm (configuration; needs its own authorization)

```bash
bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID> --arm 'arm billing cut-off on matchslot-photo-screening'
```

- The same preconditions apply, then `DRY_RUN=false`.
- Verify: `send 10` → `none`. **Do not** send ≥ 100 on the real project: §6 proved the unlink.

## 8. Proof that the cut-off cannot affect CourtBook

1. The code: the target is fixed to `matchslot-photo-screening` and must be the function's own project (tests).
2. IAM: the identity holds billing rights on `matchslot-photo-screening` only (`check.sh` prints them).
3. Billing: unlinking one project does not touch any other project's link, even on the same billing account.
4. Read-only confirmation after any cut-off:

   ```bash
   gcloud billing projects describe <COURTBOOK_PROJECT>
   ```

   It must be unchanged.

## 9. Spend before credits, alerts and the default subscription

- The budget already measures **cost before credits** ("credits excluded"). So during the trial it sees the real
  spend, not about 0.
- **100 % forecast alert** (optional): an earlier e-mail when Google *forecasts* 100. The cut-off ignores forecasts by
  design: it acts on actual cost only (`alertThresholdExceeded` and `forecastThresholdExceeded` are not used).
- **Default subscription `matchslot-budget-alerts-sub`.**
  - The Eventarc trigger creates its own subscription.
  - The default one has no reader, so it keeps every status message (several a day) for its retention period, 7 days.
  - It is harmless and costs nothing at this volume, but it is confusing. Proposal: delete it **after** §4, once the
    trigger's own subscription is listed. Not done without Paul's approval.
- **Monitoring.** A log-based alert on `jsonPayload.component="billing-cutoff" AND jsonPayload.result=("billing_disabled" OR "error_permanent" OR "error_transient")`,
  e-mailing Paul. It is free (Cloud Logging and Monitoring free tier).

## 10. Vision quotas: why the console refused, and the commands

**Cause (Google documentation, Cloud Quotas "Known issues").** The console cannot process quota adjustments for a
quota with **no prior usage**. The API and `gcloud` can. Paul's project has never called Vision, so every Vision quota
showed as not adjustable. A quota can also be truly fixed (`isFixed`). `check.sh` prints `isFixed` per quota id, which
settles that.

**Reduction** (a decrease takes effect immediately; it needs `--allow-high-percentage-quota-decrease` because it cuts
more than 10 %, and a contact e-mail). Configuration, not run tonight:

```bash
gcloud beta quotas info list --service=vision.googleapis.com --project=matchslot-photo-screening \
  --format='table(quotaId,isFixed,refreshInterval,dimensionsInfos[0].details.value)'   # read-only: find the ids
gcloud beta quotas preferences create --service=vision.googleapis.com --project=matchslot-photo-screening \
  --preference-id=matchslot-vision-rpm --quota-id=<REQUESTS_PER_MINUTE_QUOTA_ID> --preferred-value=10 \
  --allow-high-percentage-quota-decrease --email=<PAUL_EMAIL> \
  --justification="Cap screening misuse: one image, one feature per request"
```

- Repeat for the SafeSearch-specific per-minute quota, and for every other feature quota we do not use: face, label,
  text, document text, landmark, logo, object localization, web, image properties, crop hints, product search,
  asynchronous batch.
- Set the unused features to the lowest value Google accepts (0 if allowed).
- Verify with `gcloud beta quotas preferences describe` and `gcloud beta quotas info describe`.
- **If a quota is fixed**, it cannot be lowered. The protection is then §11's other layers.

## 11. Cost exposure (Vision SafeSearch, Google's list price)

Price: the first 1,000 units a month are free; after that **$1.50 per 1,000** (units 1,001–5,000,000). A unit is one
image × one feature. Our call is one image, SafeSearch only, so one unit per screening. Conversions use about 10.5 SEK
to the dollar (an assumption; Google bills the trial in SEK).

| Case | Units | Cost |
|---|---|---|
| Pilot, a few hundred screenings a month | under 1,000 | **0** |
| Our application cap, 500 a day, every day | 15,000 a month | about $21 a month (about 220 SEK). The 100 SEK cut-off fires first, at about 7,300 screenings in a month |
| Misuse at default quotas, 1,800 requests a minute × up to 16 images each | up to 28,800 a minute | up to about $43 a minute |
| Misuse at 10 requests a minute × 16 images | 160 a minute | about $0.24 a minute, about $346 a day |
| Misuse at 10 requests a minute × 1 image | 10 a minute | about $21.6 a day |

**During delayed reporting.**
- Budget data can lag hours, up to about a day; Google says the cut-off does not guarantee staying within budget.
- So the overshoot is about the misuse rate × the reporting delay: a few hundred dollars at 10 requests a minute, much
  more at default quotas. **That is why the quota reduction matters.**

**Free trial.**
- Nothing is charged to the card until Paul upgrades. During the trial the worst case is losing the trial credit
  (about 3,061 SEK); Google then stops the project, and screening fails closed.
- **Do not upgrade as a workaround.** Upgrade only when uploads go live, after §10.

**Residual risk after keyless authentication.**
- Only code running in an authorized Vercel deployment can mint a token.
- The application's 500-a-day cap does **not** bind such code if it is compromised: it can call Google directly.
- The bounds are then the Google quotas (§10), the cut-off (§2–§7), and the trial credit.

## 12. When the cut-off fires (incident procedure)

1. **Detection:**
   - the log-based alert e-mail (§9);
   - the budget e-mails;
   - the website's photo upload answers "screening unavailable" (fails closed; nothing is published);
   - `check.sh` shows `billingEnabled False`.
2. **Record:** the log line holds the cost, budget, currency, period and result. Paul copies it into the incident note.
3. **Decide:** is the spend real misuse? Check the Vision request metrics in the console (APIs & Services → Vision →
   Metrics). If yes, stop it first: revoke the impersonation grant (§6 of `VISION-AUTH.md`) and lower the quotas.
4. **Restore billing (Paul only, by hand):**

   ```bash
   gcloud billing projects link matchslot-photo-screening --billing-account=<BILLING_ACCOUNT_ID>
   ```

   The function never re-enables billing.
5. **Avoid an immediate re-cut.** The current period's cost is still ≥ 100 SEK, and Google keeps reporting it. Redeploy
   with that period ignored:

   ```bash
   gcloud functions deploy matchslot-billing-cutoff --gen2 --project=matchslot-photo-screening --region=europe-west1 \
     --update-env-vars=RESUME_PERIOD=<the costIntervalStart from the log line>
   ```

   The cut-off is then off for the rest of that period: the budget e-mails remain. It resumes automatically the next
   period. To keep it on, raise the budget instead. That is a reviewed code change, because production pins 100 SEK.
6. **Verify screening:** one upload on staging is screened and published, and the function logs `resumed_period` lines.
7. **Recreate?** Unlinking billing stops services, and Google may eventually delete resources. Re-deploy the function
   with `deploy.sh` if `gcloud functions describe` shows it missing. The service accounts, pool, provider, topic and
   budget are free resources and survive.

**The 100 SEK budget is not a hard limit.** Reporting delay allows overshoot (§11). The only hard limits are the quotas
and, during the trial, the credit.
