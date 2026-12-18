# Google Cloud Vision (SafeSearch) for photo screening: configuration, quotas and cost controls

> **18 Dec — keyless only. Do not create an API key or a service-account key.** Screening authenticates only through
> Workload Identity Federation (Vercel OIDC → Google STS → one service account). The website reads exactly four non-secret
> settings (`GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`,
> `GCP_SERVICE_ACCOUNT_EMAIL`) and no key of any kind (`src/lib/playerPhoto/googleAuth.ts`). Activation steps:
> `docs/release/092/RELEASE-REGISTER-092.md` §6. Any text below that mentions a key is history, kept for the record.


> **Superseded for authentication (7 Dec).** The website no longer accepts an API key: `PHOTO_SCREENING_KEY` is not
> read anywhere and must not be created. Screening authenticates only through Workload Identity Federation
> (`VISION-AUTH.md` option D; `GCP-RUNBOOK.md` revision 2). The quota, cost and privacy reasoning below still holds;
> the key steps (sections on creating, restricting and rotating a key) do not apply.

Prepared 5 Dec for Paul's **separate authorization**. Nothing here is done. Uploads stay paused until screening is
reviewed, configured and tested, and resuming them is its own approval.

**Recommended instead of the API key (6 Dec): Workload Identity Federation, with no stored credential at all.** See
`VISION-AUTH.md` for the comparison, the exact steps, the costs and SafeSearch's limits. The quota, budget and
kill-switch steps below apply to either choice.

Historical (5 Dec, retired 7 Dec): the code once needed one environment variable, `PHOTO_SCREENING_KEY`, on the **staging** website only. The server
sends one request per upload to `https://vision.googleapis.com/v1/images:annotate`, with one feature
(`SAFE_SEARCH_DETECTION`), a 640 px JPEG copy (never the original), and the key in the `x-goog-api-key` header (never
in a URL). No key, or a key shorter than 20 characters, means "screening unavailable": nothing is sent and nothing is
published (`src/lib/playerPhoto/screening.ts`).

## Cost
- Google's price (checked 5 Dec on cloud.google.com/vision/pricing): SafeSearch is free for the first 1,000 images a
  month, then $1.50 per 1,000.
- Our own cap: at most 500 screenings a day across all users (`take_photo_screening_unit(500)`, a constant in code).
  Worst case at the cap: about 15,000 a month, so about $21 a month. A pilot will most likely stay inside the free 1,000.
- A **leaked key is not bound by our cap**, and (review 5 Dec, verified) **not reliably bound by Google's request
  quota either**: see "What a quota does and does not bound" below.

## Steps (Paul, in the Google Cloud console; each needs authorization)
1. **Project.** Create a new project used only for this: `matchslot-photo-screening-staging`. A separate project keeps
   this key and its bill apart from anything else (Firebase for push later is a different project).
2. **Billing.** Link a billing account. This is the purchase step.
3. **API.** APIs & Services → Library → **Cloud Vision API** → Enable. Enable nothing else.
4. **Key: DO NOT DO (superseded 7 Dec).** ~~APIs & Services → Credentials → Create credentials → API key.~~ Then **Edit API key**:
   - Name: `matchslot-staging-photo-screening`.
   - **API restrictions → Restrict key → Cloud Vision API** only.
   - Application restrictions: leave **None**. Vercel's outgoing addresses are not fixed, so an IP restriction would
     block our own server. This is why step 5 matters.
   - Copy the key once. Do not paste it in chat, email, GitHub or a document.
5. **Quotas (reduce, do not bound, a leaked key's cost).** IAM & Admin → Quotas → filter "Cloud Vision API":
   - **Requests per minute** → Edit → the lowest value the console accepts (target 10; our own traffic is at most 500
     screenings a day).
   - Every **feature quota** listed (label detection, text detection, and any other per-image feature quota shown) and
     the **asynchronous "in processing"** quotas → the lowest value accepted. We use none of them.
   - Record the values the console accepted; Main checks them against the arithmetic below.
6. **Budget alert.** Billing → Budgets & alerts → Create: scope this project, **$10 a month**, alerts at 50%, 90% and
   100% to Paul's email. A budget only warns: it does **not** stop spending.
6b. **The hard bound (decision for Paul): an automatic billing kill switch.** Google documents disabling billing on a
   project when its budget is reached: the budget publishes to a Pub/Sub topic, and a small Cloud Run function removes
   the project's billing account. In a project used only for screening, that stops Vision and nothing else (photo
   uploads then answer "screening unavailable" and nothing unscreened is published). Caveat from Google: notifications
   arrive with a delay, so costs incurred before billing is disabled are still billed. Google's newer per-service
   "spend cap" budgets do **not** cover the Vision API (checked 5 Dec). Main can prepare the function and its exact
   console steps for a separate approval.
7. **Vercel (staging only), superseded:** enter the four `GCP_*` values instead (register §6). Historical text:
   - ~~Key `PHOTO_SCREENING_KEY`, value the key, Sensitive~~ (retired: never create it);
   - Environment: **Preview**, branch **staging-web** only. Never Production, never Development.
   - A variable takes effect at the next deployment of staging-web (with the next authorized deployment; no separate
     redeploy is needed if one is planned).
8. **Tell Main "key added"** (not the key). With uploads still paused, Main checks that an upload still answers
   `uploads_paused` and that nothing reaches Google (Vision API → Metrics shows no requests).

## What a quota does and does not bound (verified 5 Dec against Google's Vision quota page)
- Google counts two kinds of quota: a **request** quota (per call) and **feature** quotas (per image or page). Only some
  features have a feature quota of their own (label and text detection are listed); others, SafeSearch included, are
  limited by the request quota alone.
- One synchronous `images:annotate` request can carry up to **16 images**, each with several features, each billed. An
  asynchronous batch request can carry up to **2,000 images**, limited separately by an "in processing" quota.
- So "10 requests a minute" bounds **our** traffic (one image, one feature per request), but not a stolen key's:
  10 requests × 16 images = 160 images a minute, about 230,000 a day. At SafeSearch's $1.50 per 1,000 that is about
  **$345 a day**; with several billable features per image, a multiple of that; asynchronous batches add more.
- Lowering every quota listed (step 5) reduces this; only the kill switch (6b) stops it, after Google's notification
  delay. Without 6b, the residual risk of a leaked key is real money, and accepting it is Paul's decision.

## After configuration (separate approvals, in this order)
1. Staging screening test with uploads still paused: the route's fail-closed paths and the daily cap (no images of
   people needed; the test images are generated).
2. Resume uploads on staging (`supabase/recovery/0111_resume_photo_uploads.sql`, its own approval), test on the two
   phones: an ordinary photo is published; a refused one shows the server's sentence; removal works.
3. Production: only through a reviewed release, with its own federation (own project, pool, provider and account; no key).

## Rotating or revoking (keyless)
There is no key to rotate. To cut access at once: Google Cloud → IAM & Admin → Workload Identity Federation → the
provider → **Disable** (or remove the service account's Workload Identity User binding). Uploads then answer
"screening unavailable" and nothing unscreened is ever published. To pause uploads without touching Google, run
`supabase/recovery/0111_pause_photo_uploads.sql` on staging.
