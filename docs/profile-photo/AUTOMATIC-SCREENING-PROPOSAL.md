# Profile photos without a moderation queue: automatic screening (design for review, revised 4 Dec after Paul's decisions and ChatGPT's review)

**Status:** design only. Nothing is implemented, nothing is configured, and photo uploads stay paused. It is a separate task from the integrated staging release and does not delay it.

**Decided by Paul (4 Dec, second round):**
1. **Google Cloud Vision SafeSearch**, subject to technical and privacy verification (§3, §10).
2. **Manual pre-approval removed entirely.**
3. **No facial recognition.**
4. **No daily moderation queue.**
5. **No automatic hiding on a single report.** Administrators are **notified** of reported photos, and administrative removal stays (§5.3).
6. **A short, one-time photo rules agreement** before the first upload (§5.5).
7. **The automated-moderation retention policy** (§6; `RETENTION-POLICY.md` version A).
8. **Offline backups: 30 days,** subject to verifying the actual lifecycle.

**ChatGPT's review findings 4–6 (4 Dec), accepted and designed in:**
- §5.2: no bypass of screening by the old publication functions;
- §4: fail closed on any missing, malformed or unknown classification;
- §5.4: enforceable quotas and a stated maximum cost.

**Paul's decision (4 Dec):**
- profile photos stay **optional**;
- there is **no mandatory manual pre-approval** and **no daily queue**;
- there is **no facial verification**;
- players choose, upload, replace and remove their own photo;
- screening is the **simplest automated** check that meets Apple and Google;
- reporting, blocking and admin removal stay, for exceptional cases;
- today's privacy and visibility rules stay. A photo is seen only by the player, and by the organiser and accepted players of a shared game, unless blocked. It never appears in public lists or search.

## 1. The proposal in one paragraph
When a player uploads a photo, the website server already converts it to a small 256 × 256 WebP before saving (`src/app/api/player-photo/route.ts`). The server sends **that converted image** to one automated screening check (recommended: **Google Cloud Vision SafeSearch**, §3).
- **Clearly acceptable:** the photo is published at once, replacing the old one.
- **Flagged:** the upload is refused with a neutral message ("We couldn't use this photo. Please choose another one.") and **nothing is stored**.
- **The check cannot be made** (provider down or slow): the upload is refused ("Please try again in a few minutes") and nothing is stored. The existing approved photo is untouched in every case.

There is no "uncertain → human" path, so there is no queue. A photo that gets through anyway is handled by the existing **report → admin hide** flow, and the player can be **blocked**.

## 2. What Apple and Google require, and how this meets it

| Requirement | Source | How it is met |
|---|---|---|
| A method for filtering objectionable material before it is posted | Apple 1.2 | Automatic screening before publication (§1) |
| A way to report offensive content, and timely responses | Apple 1.2; Google Play UGC (in-app reporting) | The existing in-app report (0082/0101). **Decided:** administrators are notified of each reported photo at once (§5.3) and remove it with the existing action. No auto-hide on a single report |
| Block abusive users | Apple 1.2; Google Play (1:1 features need blocking) | Existing blocking: a blocked player never sees the photo |
| Users accept terms that forbid objectionable content before creating UGC | Apple reviewers ask for it (forum rejections); Google Play UGC policy | **Decided:** a one-time photo rules agreement before the first upload, recorded and enforced by the server (§5.5) |
| Moderation proportionate to the UGC | Google Play UGC | A profile photo seen only by game partners is low exposure. Screening plus reports plus admin removal is proportionate |

**Evidence, from search results; to be reconfirmed on the policy pages at submission time:**
- **Apple 1.2:** an app with user-generated content needs a filter for objectionable material, a way to report it with timely responses, and a way to block abusive users.
- **Google Play:** a UGC app needs terms the user accepts before creating content, an in-app way to report, blocking for one-to-one interactions, and moderation suited to the content.
- **Not guaranteed:** App Review is a human judgement. Rejections quoted on Apple's forums sometimes add "act on reports within 24 hours". With no auto-hide, that depends on the administrator acting on the §5.3 notification. The notification makes the response possible without a daily queue; it does not make it automatic.

## 3. Providers compared (image screening, cost per 1,000 images)

| Provider | Cost per 1,000 images | Free allowance | What happens to the image | Fit |
|---|---|---|---|---|
| **Google Cloud Vision, SafeSearch** (recommended) | **$1.50** | first **1,000 per month** free | online requests processed in memory, not written to disk; content not used to train Vision; covered by the Cloud Data Processing Addendum | adult, racy, violence, medical and spoof scores on a 5-step likelihood scale; one REST call; deterministic thresholds |
| **Amazon Rekognition**, DetectModerationLabels | **$1.00** (first 1 M per month) | AWS free tier for 12 months | **may be stored and used to improve the service unless you opt out** through an AWS Organizations AI-services opt-out policy. The opt-out would be mandatory here | detailed label taxonomy; needs an AWS account and IAM setup |
| **OpenAI**, omni-moderation | **free** | rate-limited by usage tier | the API keeps abuse-monitoring logs for up to 30 days by default. Zero Data Retention needs OpenAI's approval | sexual, violence, self-harm and other categories; images accepted. OpenAI asks developers not to send suspected CSAM to it |
| **Azure AI Content Safety**, image | the paid rate did not render on Azure's page; confirm in the calculator | **5,000 images per month** free | Microsoft's online-services terms (not reviewed here) | severity levels per category |
| **Self-hosted open model** (for example an NSFW classifier in the function) | $0 | — | never leaves our server | lower and unverified accuracy; we own the model and its updates; a larger serverless bundle. **Not recommended** as the only filter |

**Pilot volume:** a few hundred players, each uploading rarely, stays under 1,000 screens a month, so the Google option costs **$0** in practice.
- At 5,000 uploads a month it would be about **$6** (4,000 × $1.50 / 1,000).
- **Budget alerts do not stop spending** (review finding 6). The enforceable limits and the maximum exposure are in §5.4.
- The existing per-account upload limit (`claim_photo_upload`: attempts per hour, counted **before** decoding) also caps abuse.

**Why Google:**
1. The clearest privacy terms of the four: images are processed in memory, not kept, and not used for training.
2. Near-zero cost at our volume.
3. One feature only (**SafeSearch, never face detection**), so no biometric processing.
4. The simplest integration: one HTTPS call with a server-side key.

**Runner-up: Rekognition,** with the AI-services opt-out mandatory. **OpenAI** is free, but keeps face photos in logs for 30 days unless ZDR is approved; that is a weaker privacy story for the same job.

## 4. Decision rule (proposed; tuned on staging before any release)
SafeSearch returns, per category, one of VERY_UNLIKELY, UNLIKELY, POSSIBLE, LIKELY, VERY_LIKELY.

| Category | Refuse at | Why |
|---|---|---|
| adult | **POSSIBLE** or above | strict: nudity has no place on a sports profile |
| violence | **LIKELY** or above | sports photos (boxing, falls) must not trip it |
| racy | **VERY_LIKELY** only | swimwear and sports kit are normal here; "racy" alone fires on beach and gym photos |
| medical, spoof | not used | not objectionable for a profile |

Anything else is published. A refusal never tells the player *which* category fired. This keeps the message neutral and gives nothing to tune against.

**Fail closed (review finding 5).** The photo is published **only** if all of these hold:
- the HTTP answer is 200 and the body parses;
- there is no `error` field (overall or per image);
- `safeSearchAnnotation` is present;
- **each of `adult`, `violence` and `racy` is present and one of the five known values above**;
- each is below its threshold.

Anything else refuses the upload **without changing the current approved photo**:
- a missing field;
- `UNKNOWN` (a value SafeSearch can return);
- a value the code doesn't know;
- malformed JSON;
- a timeout;
- a network error;
- 4xx or 5xx.

The refusal message is "We couldn't check this photo. Please try again later" for an unreadable answer, or the neutral refusal for a flagged one. An unreadable answer is reported to Sentry as `photo: screening unreadable` (fixed text, no image, no user). The decision is one pure function, `screenDecision(httpStatus, body)`, tested case by case (§10).

**Calibration before release:** about 50 permitted sports and portrait photos (team kit, swimwear, gym, tennis whites) and a set of obviously unacceptable test images from a vetted public safety benchmark. Never real users' photos, and never anything illegal. The thresholds are fixed in code, with tests, and the false-refusal rate on the permitted set is recorded.

## 5. Reuse of what exists, and what changes

### 5.1 Kept as is
- **Visibility and privacy (0101):** who can see a photo; blocked players never see it; never public. Unchanged.
- **The upload path:** size cap, rate limit before decode, server-side conversion to a 256 × 256 WebP, closed or suspended accounts refused. Unchanged.
- **Remove photo:** player-initiated, immediate. Unchanged.
- **Reports, evidence copy, admin hide (`moderator_hide_player_photo`) and blocking:** unchanged.
- **The upload kill switch (`photo_uploads_paused`, 0111) and its pause and resume scripts:** reused as the emergency stop.

### 5.2 Changed (one migration after 0114, plus one route, plus the app)
1. **Route `POST /api/player-photo`:**
   - after `processPhoto`, call `screenPhoto(webp)` with a 5-second timeout;
   - then a new **server-only** database function `publish_player_photo(actor, image, w, h)` (service role only; the client can't call it), which writes `player_photos` directly;
   - flagged → 422 with the neutral message; provider error, timeout or unreadable answer → 503 "try again". Nothing is stored in either case.

   **No bypass (review finding 4).** Every other way to publish a photo is closed by the same migration:
   - `set_player_photo` (0101/0111, service role) and `approve_player_photo` (0111, granted to authenticated moderators) are **replaced by versions that only raise `retired`**. They no longer write `player_photos` or `player_photo_pending`. Their grants are revoked from `anon`, `authenticated` and `service_role`.
   - `player_photos` keeps no table rights for any client role (0103). Only the new function and the existing removal and hide functions write it.
   - `publish_player_photo` repeats every refusal the old path had:
     - closed or closing account (`account_closed`);
     - suspended (`suspended`);
     - uploads paused (`uploads_paused`);
     - the photo rules not accepted (`rules_not_accepted`, §5.5).
     It takes the per-player lock, so **concurrent replacements** cannot interleave. The last one to commit wins, with a strictly higher version, and the earlier one never reappears.
   - A static test asserts that `src/` calls `publish_player_photo` from exactly one place: the upload route, after `screenDecision` returned pass.
2. **Pre-approval retired:**
   - no new rows go to `player_photo_pending`;
   - the admin "Photos to review" page and its backlog line (#208) are hidden;
   - the 0111 queue functions are retired with the publication functions above (they raise `retired`); the tables stay empty for one release, then a cleanup migration removes them;
   - the operational-moderator gate (F5) is no longer needed for uploads.
3. **App (Aux):** the upload result becomes immediate ("Photo updated" or the refusal message). The "waiting for review" and pending-replacement UI is removed. The one-time rules agreement (§5.5) is shown before the first upload.
4. **Configuration:**
   - a Google Cloud project with only the Vision API enabled;
   - a server-side API key restricted to that API (or a service account), in Vercel as `PHOTO_SCREENING_KEY`, staging and production separately;
   - the enforceable caps of §5.4, plus a budget alert for information.
   - Without the key, uploads are refused (fail closed), like the hold.
5. **Monitoring:** a Sentry message `photo: screening unavailable` (fixed text, no image, no user data) on provider failure. An alert like N1 after N failures. Counts of published and refused uploads as a metric, not as records about people.

### 5.3 Reports: administrators notified; no auto-hide (decided)
- A report that names a player who **has a photo** sends one Sentry event: `report: photo reported`. It is fixed text with no ids, names or image, so it can never leak data through email.
- A Sentry rule, like N1 (`N7 Photo reported`, member notification, 30-minute action interval), emails the administrators.
- **Nothing is hidden automatically.** The photo stays visible until an administrator acts with the existing `moderator_hide_player_photo`, which keeps the evidence copy and logs the action.
- Reuse: the report flow and the hide action are unchanged. Only the event and its rule are new. The rule is created by Paul when the feature is built, not now.

### 5.4 Cost control that actually stops spending (review finding 6)
Budget alerts only notify. Two **enforced** limits:
1. **In MatchSlot, before any call to Google: a global daily cap.**
   - A database counter (`photo_screening_day`: date, count), incremented atomically by a server-only function before each screening call.
   - Above **500 screenings a day**, uploads are refused ("Photo uploads are busy today. Please try again tomorrow.") and nothing is sent to Google.
   - The per-account limit (`claim_photo_upload`, attempts per hour, counted before decoding) stays in front of it.
2. **In Google Cloud: the Vision API's own request quota,** lowered in the console (APIs & Services → Vision API → Quotas) as a second wall if our key leaked.
   - Set the per-minute quota to **10 requests per minute**.
   - If the console offers a per-day quota, set it to **600 requests a day**. **To verify on the console;** quota names are not confirmed here.

**Maximum exposure:**
- **With MatchSlot's cap working:** 500 a day × 31 days = 15,500 screenings a month. Minus 1,000 free, that is 14,500 × $1.50 / 1,000 = **$21.75 a month** at most.
- **If the key leaked and only Google's per-minute quota held:** 10 × 60 × 24 × 31 = 446,400 requests, so 445,400 × $1.50 / 1,000 = **≈ $668 a month** at most. With a per-day quota of 600 it would be 18,600 requests, so **≈ $26 a month**.
- The key is server-only (Vercel, staging and production separately), restricted to the Vision API, and rotated if exposed.

### 5.5 The one-time photo rules agreement (decided)
- **Shown once before the first upload, on the website and in the app:**
  > Your profile photo must show you and follow the community rules: no nudity or sexual content, no violence, nothing hateful or illegal, no one else's photo. Photos are checked automatically; others can report them, and we remove photos that break the rules.
  >
  > [I agree]
- **Recorded:** `profiles.photo_rules_accepted_at`, set by a function the player calls.
- **Enforced:** `publish_player_photo` refuses without it (`rules_not_accepted`), so a client can't skip it.
- Removing a photo needs no agreement.

## 6. Retention under this design (adopted by Paul, 4 Dec: `RETENTION-POLICY.md` version A)

| Data | Retention |
|---|---|
| A refused upload | **never stored**: it exists only in the request's memory |
| A screening result | not stored per person; aggregate counts only |
| The provider's copy | Google: processed in memory, not persisted (online requests) |
| The approved photo | until the player removes or replaces it, or the account's data step (unchanged) |
| Pending submissions | **none** (no pre-approval), so the 14-day expiry and "a pending replacement must not affect the approved photo" no longer arise |
| Moderation decision records | **none for automatic decisions.** Manual actions on reports keep the existing report rules (180 days after closing, longer only under a documented legal hold) |
| Report evidence copy | unchanged (0082/0101) |
| Backups | **30 days** (decided), subject to verifying the actual lifecycle (`RETENTION-POLICY.md` §D) |

## 7. Privacy text (to update with the build; ⚖ counsel)
> When you add a profile photo, our server makes a small copy and checks it automatically for content that isn't allowed (for example nudity or violence), using Google Cloud's image-safety service. Google processes the image only to give us the result and doesn't keep it or use it for training. If the check fails, the photo isn't saved. We don't use face recognition. Others can report a photo; we review reported photos and remove those that break the rules.

Google becomes a listed processor. The App Store privacy labels need re-checking: the photo is already declared as user content, and the processor is new.

## 8. Effort and order (separate from the staging release)
1. **Review of this proposal** (ChatGPT, Paul).
2. **Main:** the route, the migration, tests, monitoring and docs. About one to two days, plus review.
3. **Aux:** the app upload result and the acceptance screen.
4. **Paul:** the Google Cloud project, key, budget and quota (about 20 minutes, with step-by-step instructions).
5. **Staging calibration** (§4), then device acceptance, then release with a new build.

**The staging release is not delayed.** 0111 still lands in this release with uploads **held**, as planned. Photos stay off until this change is built, accepted and switched on.

## 9. Decided (4 Dec)
1. **Provider:** Google SafeSearch, subject to verification (§10).
2. **No auto-hide;** administrators are notified (§5.3).
3. **One-time rules agreement** (§5.5).
4. **Pre-approval retired entirely.**

Still open:
- the exact numbers for the §5.4 caps (500 a day proposed);
- the wording of §5.5, after legal review. ⚖

## 10. Verification and tests before anything is switched on
**Technical verification (Paul and Main, staging):**
1. **Google Cloud project:** only the Vision API enabled, key restricted to it, quotas set (§5.4), billing account with a budget alert for information.
2. **Calibration (§4):** permitted sports and portrait photos pass; the false-refusal rate is recorded.
3. **Privacy verification:**
   - Google's Vision data-usage FAQ and the Cloud Data Processing Addendum, re-read at the time of setup: online requests processed in memory, not used for training;
   - Google added to the privacy page and the app store privacy answers;
   - only the 256 px server copy is sent, never the original.

**Tests (all automated, written with the build):**
- **`screenDecision`:**
  - every likelihood value per category at and around each threshold;
  - each of `adult`, `violence`, `racy` missing in turn;
  - `UNKNOWN`;
  - an unknown string;
  - an empty body, malformed JSON, an `error` field;
  - HTTP 400, 403, 429, 500 and 503;
  - a timeout.
  Every case except a clean pass refuses.
- **Route:**
  - a pass publishes;
  - each refusal leaves the current approved photo **byte-identical** and stores nothing;
  - the daily cap refuses before any call to Google;
  - no key → refused;
  - paused → refused before screening.
- **Database:**
  - `set_player_photo` and `approve_player_photo` raise `retired` for `anon`, `authenticated` and `service_role` (direct RPC);
  - no client role can write `player_photos`;
  - `publish_player_photo` refuses `anon` and `authenticated`, a closing account, a suspended account, paused uploads and missing rules acceptance;
  - **concurrent replacements:** 20 parallel publishes for one player end with exactly one photo, the highest version, and never a mix;
  - the daily counter is atomic under concurrency (N parallel claims at the cap admit exactly the remainder).
- **Reports:** a report on a player with a photo sends exactly one `report: photo reported` event with no ids, and hides nothing.
- **Static:** one call site for `publish_player_photo`; no `FACE_DETECTION` feature anywhere in the request.
