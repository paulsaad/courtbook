# Photo screening: how the website authenticates to Google Vision, cost protection, and SafeSearch's limits

> **18 Dec — keyless only. Do not create an API key or a service-account key.** Screening authenticates only through
> Workload Identity Federation (Vercel OIDC → Google STS → one service account). The website reads exactly four non-secret
> settings (`GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID`, `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`,
> `GCP_SERVICE_ACCOUNT_EMAIL`) and no key of any kind (`src/lib/playerPhoto/googleAuth.ts`). Activation steps:
> `docs/release/092/RELEASE-REGISTER-092.md` §6. Any text below that mentions a key is history, kept for the record.


Prepared 6 Dec (overnight); revised 6 Dec after Paul's decision to develop option D (draft code below). **Nothing is configured, bought or created.** Uploads stay paused.
This complements `VISION-CONFIG.md` (quotas, cost and, as history only, the retired API-key arithmetic).

## 1. The four ways to authenticate, compared

| | A. API key (current code) | B. Service-account JSON key | C. Short-lived tokens minted by a separate service | **D. Vercel OIDC → Google Workload Identity Federation** |
|---|---|---|---|---|
| What is stored in Vercel | a long-lived secret | a long-lived private key | a long-lived credential for the minting service | **nothing secret**: five IDs (project number, pool, provider, service-account email, team slug) |
| If Vercel's variables leak | the key works from anywhere until revoked | the key works from anywhere, for every API the account may call | the minting credential works from anywhere | **useless**: a Google token can only be obtained with a token Vercel signs for a running `courtbook-staging` deployment |
| Lifetime of what is used per call | unlimited | unlimited | ~1 h | **≤ 1 h** Google access token; Vercel's own token lives ≤ 2 h |
| Restricting who can use it | API restriction (Vision only); no IP restriction possible (Vercel has no fixed addresses) | IAM | IAM | IAM **plus** an attribute condition on the token's subject: `owner:<team>:project:courtbook-staging:environment:preview` |
| Google's own guidance | acceptable for simple APIs | discouraged; organisations often block key creation | needs B or similar underneath | **recommended for workloads outside Google Cloud** |
| Code change | none | small | large (a second service) | **one file** (`screening.ts`: get a token, send `Authorization: Bearer`), plus tests |
| Console steps | 8 (`VISION-CONFIG.md`) | 8 | many | ~12 (below) |

C is dismissed: it moves the long-lived secret somewhere else instead of removing it. B is strictly worse than A or D.

## 2. Recommendation: D (Workload Identity Federation), with every cost protection in section 3

Why D: it removes the one risk that the quotas cannot bound, a stolen long-lived credential. With D, spending money
on our Vision project requires running code **inside** a `courtbook-staging` Preview deployment: push access to the
repository or the Vercel team, or code execution in our own function. Anyone with that already controls the staging
database and every secret there, so the Vision bill is then the lesser harm, and it stops when the code is removed
(tokens expire within an hour).

**Residual risks of D, stated plainly:**
- **Every Preview deployment of `courtbook-staging` can obtain a token**, not only `staging-web`: Vercel's token names
  the project and environment, **not the branch**. Only people with push access can create a Preview deployment
  (Vercel does not build fork pull requests without authorization). Mitigation: the IDs are set as variables for
  `staging-web` only. **Correction (8 Dec):** the daily caps (section 3) bind only callers that go through our upload
  route, because the route takes the unit from the database before it calls Vision. Code running in *any* Preview
  deployment of `courtbook-staging` (any branch) can mint a token and call Vision directly, outside the caps. What
  bounds that case: Google's own quotas (runbook §10), the budget cut-off (runbook §2–§7, after its delay) and,
  during the free trial, the trial credit. Narrower alternatives, if wanted: a separate Vercel project used only for
  screening (the subject names the project), or a Production-only condition once production has its own Google
  project. Neither is configured; both are a decision for Paul.
- **Verified 7 Dec** (Paul and ChatGPT): pool and provider `vercel` ACTIVE; issuer `https://oidc.vercel.com/paul-bc50`;
  audience `https://vercel.com/paul-bc50`; mapping `google.subject = assertion.sub`; condition
  `assertion.sub == "owner:paul-bc50:project:courtbook-staging:environment:preview"`. The screening identity has no
  direct bindings: **Vercel is not yet allowed to impersonate it**, and no Vercel variable is set. Steps 7–8 below are
  therefore still pending, and still need Paul's approval.
- Google's budget notifications arrive with a delay, so the kill switch acts after some spend (section 3, item 7).
- Two extra HTTPS calls per new token (Google STS, then IAM Credentials). The token is cached in the function's memory
  for up to 50 minutes; on a cold start the upload waits for both, with their own 3-second timeout. A failure is
  "screening unavailable": nothing is published (fail closed, unchanged).

**Production** later uses its own Google project, its own pool and a condition with `environment:production`.

### D: the configuration, when authorized (Paul; each step is a configuration change)

Google Cloud console, in the project used only for screening (`VISION-CONFIG.md` step 1):
1. Billing linked, **Cloud Vision API** enabled, plus **IAM Service Account Credentials API** and **Security Token
   Service API** (needed for the token exchange). Enable nothing else.
2. **IAM & Admin → Workload Identity Federation → Create pool**: name `vercel`, ID `vercel`.
3. **Add provider**: OpenID Connect, ID `vercel`, issuer `https://oidc.vercel.com/<team-slug>`, audience
   `https://vercel.com/<team-slug>`.
   - Attribute mapping: `google.subject = assertion.sub`.
   - **Attribute condition:** `assertion.sub == "owner:<team-slug>:project:courtbook-staging:environment:preview"`.
     This is what stops any other Vercel project, team or environment.
4. **IAM & Admin → Service Accounts → Create**: `photo-screening-staging`. Grant it, on this project only,
   **Service Usage Consumer** (`roles/serviceusage.serviceUsageConsumer`): lets its calls be counted against this
   project's quota. No other role. (If the staging test shows Vision refusing with a permission error, Main reports the
   exact message before anything else is granted.)
5. On that service account → **Permissions → Grant access**: principal
   `principal://iam.googleapis.com/projects/<project-number>/locations/global/workloadIdentityPools/vercel/subject/owner:<team-slug>:project:courtbook-staging:environment:preview`,
   role **Workload Identity User**. Nothing else may impersonate it.
6. **No keys** on the service account. If the console offers "Create key", do not.

Vercel:
7. Project **courtbook-staging** → **Settings → Security → Secure backend access with OIDC federation**: issuer mode
   **Team**.
8. Environment variables, **Preview, branch `staging-web` only**, not marked secret (none of them is):
   `GCP_PROJECT_NUMBER`, `GCP_WORKLOAD_IDENTITY_POOL_ID` (`vercel`), `GCP_WORKLOAD_IDENTITY_POOL_PROVIDER_ID`
   (`vercel`), `GCP_SERVICE_ACCOUNT_EMAIL`. No `PHOTO_SCREENING_KEY`.

Then sections 3 (quotas, budget, kill switch) and the staging test in section 5.

### D: the code (draft, written 6 Dec after Paul's go-ahead; nothing configured)
- `src/lib/playerPhoto/googleAuth.ts`: the upload request's Vercel OIDC token (`x-vercel-oidc-token`) → Google STS
  token exchange → `generateAccessToken` for the one service account (1 h) → cached in memory ≤ 50 min, never with
  less than 5 min of life left. 3 s timeouts; no retry; nothing logged.
- `screening.ts`: when the four `GCP_*` settings are all present and well-formed, Vision is called with
  `Authorization: Bearer`, and **never** with the API key even if one is set. **Federation is selected as soon as any
  one of the four is set**; a partial or malformed set then refuses every photo (`auth_config_invalid`, fail closed)
  and never falls back to the key (review of #288). None of the four set: `not_configured` (the key path was removed on 7 Dec; no key is read). Any federation failure: `unavailable`
  `auth_<reason>`, Vision is not called, the photo is refused (fail closed), Sentry gets the code only.
- Tests (`googleAuth.test.ts`, 13): the exact STS and IAM requests; reuse and renewal of the token; every failure
  path (refused, unavailable, unreadable, thrown, hung); no Vercel token; the key never sent when federation is set up;
  static guards (STS and IAM hosts only in `googleAuth.ts`, Vision only in `screening.ts`, the Vercel token read only by
  the upload route).
- To verify at configuration (cannot be tested without Google): that Vercel sets `x-vercel-oidc-token` on the upload
  route's requests on `staging-web` (Vercel documents it for functions once OIDC is enabled), and that Vision accepts
  the service account with Service Usage Consumer only (D step 4).

## 3. Cost protections (all options; D needs every one except the key restriction)

| # | Protection | Exists? | What it bounds |
|---|---|---|---|
| 1 | One image × one feature per request (`SAFE_SEARCH_DETECTION`), enforced and tested | **yes** (code) | our own cost per upload: 1 unit |
| 2 | Per-account limit: 10 uploads an hour (`claim_photo_upload`) | **yes** (0101) | one account's traffic |
| 3 | Global cap: 500 screenings a day (`take_photo_screening_unit`), taken **before** the call | **yes** (0117) | our total: ≤ 15,000 a month |
| 4 | Size: the copy sent is ≤ 640 px; uploads ≤ 4 MB before decoding; formats JPEG/PNG/WebP only | **yes** (code) | latency; nothing billed per byte |
| 5 | No retry inside a screening; a failure refuses | **yes** (code) | duplicate billing |
| 6 | Quotas lowered: requests per minute to the lowest accepted value, every feature and async quota to the lowest | config (`VISION-CONFIG.md` step 5) | a misuse's rate |
| 7 | Budget **$10/month**, alerts 50/90/100% to Paul | config | warning only |
| 8 | **Kill switch**: budget → Pub/Sub → a small function that removes the project's billing account | config (needs approval to create) | stops all spend, after Google's notification delay |
| 9 | Reactivation | procedure | re-link billing by hand after a review of why the switch fired; uploads answer "screening unavailable" meanwhile |
| 10 | Dedupe by image hash | **not proposed** | same image re-sent: already bounded by 2 and 3; storing hashes of personal photos adds privacy cost for no real saving |

**Costs:**
- **Normal (pilot):** a few hundred screenings a month → **$0** (the first 1,000 units each month are free).
- **Normal ceiling (our own cap):** 15,000 a month → 14,000 billed × $1.50 per 1,000 → **about $21 a month**.
- **Worst case with D:** an attacker inside our deployment, at our quota (item 6). If the console accepts 10 requests a
  minute: 10 × 16 images × the most expensive feature mix ≈ $0.014 per image → **about $3,200 a day** until the kill
  switch acts; SafeSearch only, **about $345 a day**. With the default quota (1,800 requests a minute) it would be
  ~180 times more, which is why item 6 is mandatory.
- **Worst case with A:** the same figures, but reachable by **anyone who obtains the key**, from anywhere, with no
  deployment needed. That is the difference.

### Federation is not a billing guarantee (ChatGPT, 6 Dec: agreed)
Federation removes the stealable credential. It does not stop spending by anything that can run code in our
deployment, and it does not cap Google's bill. Spending is bounded, in order, by:
1. **Application limits (in force, in the database, applied to every caller before Google is called):** 10 uploads an
   hour per account (`claim_photo_upload`); 500 screenings a day in total (`take_photo_screening_unit`, taken before
   the call; a refusal says "busy" and reports `photoScreeningCapReached`); one image × one feature per request; no
   retries; uploads paused by one switch (`photo_uploads_paused`).
2. **Google quotas** lowered to the minimum (item 6 above): bounds the rate of anything that bypasses our code.
3. **Budget alerts** (item 7): tell Paul.
4. **The kill switch** (below): the secondary safeguard that stops spending when the others fail.

### Billing kill switch: design (secondary safeguard; not created)
Google's documented pattern ("disable billing with budget notifications"), restricted to the screening project:
- **Budget** on the screening project only: $10 a month; thresholds 50 %, 90 %, 100 % (email to Paul) and a
  **programmatic notification** to a Pub/Sub topic `billing-alerts`.
- **Function** (Cloud Run functions, 2nd gen, Node), triggered by that topic. On a message whose `costAmount` ≥
  `budgetAmount`, it calls Cloud Billing `projects.updateBillingInfo` with an empty `billingAccountName` for **this
  project only** (the project id is a fixed constant in the function, never read from the message). Below the
  amount it does nothing. Idempotent: a project already without billing is left as it is.
- **Its identity:** a dedicated service account with **Project Billing Manager on this project only** (not on the
  billing account; it can unlink this project and nothing else). No key; no other role.
- **Effect:** Vision stops answering for this project; uploads answer "screening unavailable" and nothing is
  published (fail closed). Other Google services are unaffected (this project hosts nothing else).
- **Delay, stated plainly:** Google sends budget notifications several times a day, not in real time, so spend
  continues until the next notification. Items 1 and 2 bound that window (at our own cap: ~$0.75 a day).
- **Test before relying on it:** publish a synthetic message with `costAmount` above `budgetAmount` to the topic
  (Google's documented test) **on a throwaway project first**, then confirm the screening project's billing is not
  touched by a message for another project.
- **Reactivation (Paul):** find why it fired (Sentry codes, Google's metrics by caller); fix; re-link billing by hand
  (Billing → Account management → link the project); keep uploads paused until a test upload passes.
- **Cost:** inside the free tiers at this volume (one function, a few messages a month). It is still a cloud
  resource: created only with Paul's approval.

## 4. What SafeSearch does and does not do

Google's SafeSearch returns a likelihood (very unlikely … very likely) for five categories: **adult, spoof, medical,
violence, racy**. We refuse at adult ≥ possible, violence ≥ likely, racy ≥ very likely; spoof and medical are ignored
(`screening.ts`).

It does **not** detect:
- hate symbols, offensive gestures, or words written in the image (slurs, phone numbers, links, advertising);
- someone else's photo, a celebrity, a stolen picture, or an AI-generated face (no identity check of any kind);
- a minor (no age estimation; the 18+ rule is enforced at sign-up, not by the photo);
- drugs, weapons shown without violence, or other policy breaches outside its five categories;
- context: a beach or swimming photo may be scored racy (false refusal); a boxing or martial-arts photo may be scored
  violence; some explicit content will be scored below threshold (false pass).

So screening is a **first filter, not moderation**. The remaining layers stay mandatory: player reports, admin removal
(0111 tools), suspension, and the rule that an unscreened image is never shown as published.

## 5. Test fixtures (non-personal) and the staging test

`node scripts/photo-screening-fixtures.mjs` generates, locally and without downloading anything: an abstract court,
a gradient and flat shapes (expected: published), a 4000 × 3000 image (exercises the 640 px copy), random bytes named
`.jpg` and a GIF (refused before any call to Google). No person, face, text or real place.

The "flagged" path is **not** tested with images; it is covered by recorded Google answers in
`src/lib/playerPhoto/screening.test.ts` (every threshold, every malformed answer, fail closed).

Staging test (after configuration and its own authorization; uploads still paused first):
1. Uploads paused: an upload answers `uploads_paused`; Google's metrics show **no** request.
2. After the separate resume approval: the three `pass-*` images are published; the two `refuse-*` files are refused
   with no Google request; the daily counter moved by exactly 3 (4 with `pass-large`).
3. Break the configuration on purpose (D: remove `GCP_SERVICE_ACCOUNT_EMAIL` for one deployment; A: a wrong key):
   uploads answer "screening unavailable" and nothing is published.
