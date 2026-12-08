# Google Cloud for photo screening: runbook, revision 3 (Main, 8 Dec)

**Authoritative for the Google Cloud configuration.** Revision 2 replaces revision 1 (6 Dec).
- It uses the resources **Paul already created** on 6 Dec. Nothing is recreated to match revision 1's names.
- It adds the hardened cut-off, a reviewed deploy script, the IAM verification, the quota answer, the cost table and the
  incident procedure.
- `VISION-CONFIG.md` and `VISION-AUTH.md` remain the reasoning.

**Status.** Nothing here is authorized except the read-only checks in §1. Every later step is a configuration change
that Paul approves first. No Vision credential, no armed cut-off, no impersonation grant, no photo uploads.

## Revision 4 (9 Dec, WS17): adversarial re-review of the function and the deploy script

Changed (function; still not deployed anywhere):
- **Unknown billing state counts as ON.** Before, an empty answer or a missing `billingEnabled` was read as "already
  off" and the function stopped (fail-open). Now only an explicit `false` stops it; otherwise it writes the unlink,
  which is idempotent.
- **Partial success.** If Google accepts the unlink but its answer still says billing is on, the function logs
  `update_not_effective` and rethrows, so Pub/Sub redelivers and the state is read again.
- **Severity in every log line.** `ERROR` for Google errors, `update_not_effective`, every `config_*` ignore and
  `not_own_project`. A misconfigured armed function ignores every message: without this, the cap would silently not
  exist. `WARNING` for disable decisions; `INFO` otherwise. §9's alert now keys on severity.
- A project **locked** to its billing account answers `FAILED_PRECONDITION`. That is permanent: logged, not retried
  forever (§8.5).

Changed (`deploy.sh`):
- **Arming only from a verified dry run.** `--arm` is accepted only when the function is already deployed from the
  **same full commit** with `DRY_RUN=true`. So the armed code is byte-for-byte the code whose dry run was observed.
- The label is the full commit id; an unknown commit stops the script.
- Disarming is the plain command (dry run); it needs no phrase.

Tests: 56 (46 function + 10 `deploy.sh`, run against a stub `gcloud` in a throwaway repository; no Google call).
Mutation controls: reverting any of the changes above makes tests fail.

Uncovered by tests (needs the §6 drill on a disposable project):
- Google's real answer shapes;
- the real code for a locked project;
- Eventarc's retry timing.

## Revision 3 (8 Dec): what changed

- §0 records the configuration **Paul and ChatGPT verified on 7 Dec**. Do not repeat any of it.
- §1 uses the rev 2 read-only check. `ops/gcp/check.sh` is retired: it could print a failed read as "none".
- §8.5 is new: the shared billing account, the Firebase push projects, and the project billing lock.
- §11 is recomputed with the application cap, and recommends a lower cap (decision G2).
- §13 is new: the minimum remaining manual actions, with links and expected results.
- `deploy.sh` never prompts (`CLOUDSDK_CORE_DISABLE_PROMPTS=1`, stdin closed).
- The cut-off tests are now 35 (concurrency, forged messages, Firebase and other-project isolation, late overspend).

Unchanged:
- the function (`decide.js`, `index.js`);
- the region (`europe-west1`, not yet deployed anywhere);
- every authorization gate. Nothing in this revision changes Google Cloud.

## 0. What exists (verified by Paul and ChatGPT, 7 Dec)

| Resource | Verified 7 Dec |
|---|---|
| Project | `matchslot-photo-screening`, number `176901117926`; free trial active; billing enabled |
| Billing account | Also pays for `project-ffef8a87-d2aa-4660-ab9` ("My First Project", created 6 Dec 2026). Its inventory is **not verified**: the Cloud Asset API is off and was deliberately not turned on. Nothing was deleted or disconnected. |
| Budget | `0e086c2c-cedd-42fe-b1ea-3771627a86c4`, 100 SEK monthly. Scope: `matchslot-photo-screening` only (My First Project explicitly excluded). All services, savings excluded. Actual-spend alerts at 50/90/100 %, e-mailed to billing admins, billing users and project owners. Pub/Sub notifications on. **Alerts only: not a cap.** |
| Pub/Sub | Topic `matchslot-budget-alerts`. Pull subscription `matchslot-budget-alerts-sub`, active and linked. `billing-budget-alert@system.gserviceaccount.com` holds `roles/pubsub.publisher` on the topic. |
| APIs enabled | Vision, Cloud Billing, Cloud Functions, Cloud Build, Cloud Run, Artifact Registry, Pub/Sub, Eventarc, IAM Credentials, STS. Do not enable again. |
| Cut-off identity | `matchslot-billing-cutoff@…`: `roles/billing.projectManager`, `roles/browser` |
| Screening identity | `photo-screening-staging@…`: `roles/serviceusage.serviceUsageConsumer`. No direct bindings. **Vercel is not granted impersonation** (withheld). |
| Keys | The two identities above and the default Compute and App Engine accounts: zero user-managed keys. API keys: zero. |
| Federation | Pool `vercel` and provider `vercel`, both ACTIVE. Issuer `https://oidc.vercel.com/paul-bc50`, audience `https://vercel.com/paul-bc50`, mapping `google.subject = assertion.sub`, condition `assertion.sub == "owner:paul-bc50:project:courtbook-staging:environment:preview"`. |
| Not done | No Cloud Function deployed: **the automatic cut-off is not active**. The Vision quota reduction was not available in the console. Vercel impersonation and environment configuration are withheld. Profile uploads stay paused. |

**#344's report that two CourtBook-related projects have "no billing link" is not evidence.** Its script read billing with errors discarded (`2>/dev/null`), so a refused read printed as "none". Rev 2 reports that case as NOT VERIFIED. Treat those two projects' billing as unverified until a rev 2 run, or the console, shows it.

## 0a. Revision 2's table (6 Dec session, kept for reference)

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
| Transient Google errors and lost answers are rethrown, so Pub/Sub redelivers. Permanent ones (permission, not found, failed precondition such as a billing lock) are logged as `error_permanent`, not retried forever | `index.js` |
| Only an explicit `billingEnabled: false` means off; an unknown state is treated as on (the unlink is idempotent). An unlink whose answer still says on is rethrown (`update_not_effective`) | `index.js` |
| Every log line has a `severity`; misconfiguration and wrong-project ignores are `ERROR` | `index.js` |
| Dry run is explicit (`DRY_RUN=true` or `false`, nothing else) | `decide.js` |

Tests: `cd ops/gcp/billing-cutoff && node --test`. 56 tests: every case in Paul's §17 list, the WS17 adversarial cases, and `deploy.sh` against a stub `gcloud`.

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

- The same preconditions apply.
- Additional precondition: the function must already be deployed from **this same full commit** with `DRY_RUN=true`
  (that is, §4 and §5 were done on this commit). Otherwise the script stops before deploying. A different commit is
  first deployed in dry run and tested (§4–§5), then armed.
- Then `DRY_RUN=false`.
- **Disarm** at any time with the §4 command (no phrase): it redeploys the same commit in dry run.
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

## 8.5 Isolation: the shared billing account, the push projects, the billing lock

**Is the shared billing account a technical blocker? No.**
- The cut-off unlinks **one project** from its billing account (`updateProjectBillingInfo` on `projects/matchslot-photo-screening`). It does not act on the billing account.
- Its target is fixed in the code and must be the project it runs in. Its identity has billing rights on that project only.
- My First Project stays linked whatever the cut-off does (tests: "a message naming another project…", "production settings cannot name…").

**It is an operational isolation requirement** (decision G1 for Paul), for three reasons:
1. My First Project's spend is outside the 100 SEK budget and outside the cut-off. Nothing caps it.
2. During the free trial, both projects draw on the **same** trial credit. If My First Project used it up, Google would close the trial account and stop **both** projects. For screening that fails closed: uploads stop. It costs no money.
3. After an upgrade to a paid account, both projects' charges reach the same card.

**Recommendation.** Before uploads go live, read My First Project's spend in Billing → Reports, grouped by project (read-only; no API needed).
- If it is empty: either unlink it from this billing account, or leave it. That is Paul's choice.
- Do **not** delete it without evidence of what it holds.

**Push projects** `matchslot-staging` and `matchslot-production` (Firebase, Spark plan) have no billing account. No budget event and no cut-off can reach them:
- the budget's scope is the screening project;
- the function acts only on its own project;
- the push projects' FCM and APNs credentials are not in Google Cloud billing.

The rev 2 check reports each push project's billing link (item 4).

**Project billing lock.** Google cannot disable billing on a project that is *locked* to its billing account ("Secure the link between a project and its billing account"). Nobody has locked it, but the lock is not yet verified. Expected: **not locked**. Check it in Billing → Account management → `matchslot-photo-screening`. A locked project would make the cut-off fail as `error_permanent` (logged and alerted, §9), never silently.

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
- **Monitoring.** A log-based alert on `jsonPayload.component="billing-cutoff" AND (severity>=ERROR OR jsonPayload.result="billing_disabled")`,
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

**Recomputed 8 Dec with the application's own cap.**
- `take_photo_screening_unit` (0117) is atomic: one row per UTC day, incremented only while under the cap.
- Today's cap is `SCREENINGS_PER_DAY = 500`. At that cap, a full month is 15,000 units, about $21. That is **above** the budget. So the cut-off is the only bound for honest heavy use, and its notification delay adds to the spend.
- **Decision G2 for Paul: lower the cap to 200 a day.**
  - A full month is then 6,000 units. After the 1,000 free units that is 5,000 × $1.50 / 1,000 = **$7.50**, about 79 SEK at the assumed rate.
  - The application alone then keeps honest use under the 100 SEK budget, with or without the cut-off and whatever the reporting delay.
  - The cut-off and the quotas remain for compromised code. The cap is one constant (`src/app/api/player-photo/route.ts`).
- **100 SEK is not a guaranteed maximum.**
  - The budget only sends alerts.
  - The cut-off acts on Google's delayed cost data. Google: "There's a delay between incurring costs and receiving budget notifications."
  - A compromised Vercel deployment can call Vision directly, outside the application's cap.
- Real money is exposed only after an upgrade to a paid account. During the free trial nothing is charged; the worst case is the trial credit.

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

## 13. Minimum remaining manual actions (8 Dec; none authorized by this document)

Each step needs Paul's separate approval, in this order. Nothing here repeats the 7 Dec configuration.

| # | Action | Where | Expected result |
|---|---|---|---|
| M1 | Confirm the project is **not** locked to its billing account | console.cloud.google.com/billing/projects → `matchslot-photo-screening` | No "locked" indicator |
| M2 | Read My First Project's spend (read-only) | console.cloud.google.com/billing → Reports → group by Project | 0, or a known amount; then decision G1 |
| M3 | (Optional) run the rev 2 read-only check | docs/photos/GCLOUD-READONLY-CHECK.md | 0 ATTENTION. Any NOT VERIFIED item is looked at in the console page it names. |
| M4 | Deploy the cut-off in **dry-run** (§4) | Cloud Shell: `bash ops/gcp/billing-cutoff/deploy.sh <REVIEWED_COMMIT> <BILLING_ACCOUNT_ID>` | "All preconditions hold"; function `matchslot-billing-cutoff` ACTIVE in `europe-west1`, `DRY_RUN=true` |
| M5 | Synthetic dry-run messages (§5) | §5 | Logs `dry_run_would_disable` for the over-budget message and `ignore` for the others; billing still enabled |
| M6 | Lower the Vision quotas (§10) | Cloud Shell `gcloud beta quotas preferences create …` | `preferences describe` shows the new values; fixed quotas are noted |
| M7 | Arm (§7), separately authorized | `deploy.sh … --arm '<phrase>'` | `DRY_RUN=false` |

Not in this list, and still withheld: granting Vercel impersonation, Vercel environment variables, and resuming uploads. Those follow the keyless runbook (VISION-AUTH.md, #312 rev 2) and the upload decision.
