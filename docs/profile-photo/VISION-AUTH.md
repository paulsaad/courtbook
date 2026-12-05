# Photo screening: how the website authenticates to Google Vision, cost protection, and SafeSearch's limits

Prepared 6 Dec (overnight) for Paul's decision. **Nothing is configured, bought or created.** Uploads stay paused.
This complements `VISION-CONFIG.md` (the API-key steps, quotas and the arithmetic of a leaked key).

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
  `staging-web` only, and the daily caps (section 3) still apply to every caller because they live in the database.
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

### D: the code change (prepared after Paul's choice; not written tonight)
- `screening.ts`: if the four variables are present, take the Vercel OIDC token from the request
  (`x-vercel-oidc-token`, via `@vercel/oidc`), exchange it at Google STS, impersonate the service account
  (`generateAccessToken`, scope `cloud-platform`, lifetime 3600 s), cache it ≤ 50 min, call Vision with
  `Authorization: Bearer`. Otherwise, the API key path unchanged. Neither configured: `not_configured` (unchanged).
- Tests: token cached and reused; expiry refresh; STS 4xx/5xx, IAM 4xx/5xx, timeouts, malformed answers → refusal
  with nothing published and nothing logged except an outcome code; the static guard extended (Google's token and IAM
  hosts reachable only from `screening.ts`).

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
