# Profile photos without a moderation queue: automatic screening (proposal for review, 4 Dec)

**Status:** proposal only. Nothing is implemented, nothing is configured, and photo uploads stay paused. It is a separate task from the integrated staging release and does not delay it.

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
| A way to report offensive content, and timely responses | Apple 1.2; Google Play UGC (in-app reporting) | The existing in-app report (0082/0101). **Proposed:** a reported photo is hidden from others at once, pending a look (§5.3), so "timely" doesn't depend on someone watching |
| Block abusive users | Apple 1.2; Google Play (1:1 features need blocking) | Existing blocking: a blocked player never sees the photo |
| Users accept terms that forbid objectionable content before creating UGC | Apple reviewers ask for it (forum rejections); Google Play UGC policy | **To check and probably add:** a one-time "photos must follow the community rules" acceptance before the first upload. The community rules already gate the first chat message |
| Moderation proportionate to the UGC | Google Play UGC | A profile photo seen only by game partners is low exposure. Screening plus reports plus admin removal is proportionate |

**Evidence, from search results; to be reconfirmed on the policy pages at submission time:**
- **Apple 1.2:** an app with user-generated content needs a filter for objectionable material, a way to report it with timely responses, and a way to block abusive users.
- **Google Play:** a UGC app needs terms the user accepts before creating content, an in-app way to report, blocking for one-to-one interactions, and moderation suited to the content.
- **Not guaranteed:** App Review is a human judgement. Rejections quoted on Apple's forums sometimes add "act on reports within 24 hours". The auto-hide in §5.3 is what makes that true without daily work.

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
- A Google Cloud budget alert plus an API quota cap (for example 3,000 requests a day) puts a hard ceiling on cost.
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
   - flagged → 422 with the neutral message; provider error or timeout → 503 "try again". Nothing is stored in either case.
2. **Pre-approval retired:**
   - no new rows go to `player_photo_pending`;
   - the admin "Photos to review" page and its backlog line (#208) are hidden;
   - the 0111 functions stay, unused, for one release, then a cleanup migration removes them;
   - the operational-moderator gate (F5) is no longer needed for uploads.
3. **App (Aux):** the upload result becomes immediate ("Photo updated" or the refusal message). The "waiting for review" and pending-replacement UI is removed. A one-time rules acceptance is shown before the first upload, if §2 confirms it is needed.
4. **Configuration:**
   - a Google Cloud project with only the Vision API enabled;
   - a server-side API key restricted to that API (or a service account), in Vercel as `PHOTO_SCREENING_KEY`, staging and production separately;
   - a budget alert and quota cap.
   - Without the key, uploads are refused (fail closed), like the hold.
5. **Monitoring:** a Sentry message `photo: screening unavailable` (fixed text, no image, no user data) on provider failure. An alert like N1 after N failures. Counts of published and refused uploads as a metric, not as records about people.

### 5.3 Reports: no daily attention, still timely (proposed)
When a report names a player who has a photo:
- the photo is **hidden from everyone else at once**;
- the evidence copy is kept with the report, as today;
- Paul gets one email or Sentry notification.

If the report is unfounded, the admin restores it with one action. This makes the response timely without anyone watching.

**Trade-off:** someone can hide another player's photo by reporting them. The harm is small (initials show instead), and repeated false reports are visible in the reports list. Paul decides whether to auto-hide (recommended) or leave hiding manual.

## 6. Retention under this design (supersedes most of `RETENTION-POLICY.md` if adopted)

| Data | Retention |
|---|---|
| A refused upload | **never stored**: it exists only in the request's memory |
| A screening result | not stored per person; aggregate counts only |
| The provider's copy | Google: processed in memory, not persisted (online requests) |
| The approved photo | until the player removes or replaces it, or the account's data step (unchanged) |
| Pending submissions | **none** (no pre-approval), so the 14-day expiry and "a pending replacement must not affect the approved photo" no longer arise |
| Moderation decision records | **none for automatic decisions.** Manual actions on reports keep the existing report rules (180 days after closing, longer only under a documented legal hold) |
| Report evidence copy | unchanged (0082/0101) |
| Backups | proposed 30 days, subject to verifying the actual lifecycle (`RETENTION-POLICY.md` §2) |

**If Paul keeps pre-approval instead,** the final retention policy is the one he set on 4 Dec, ready in `RETENTION-POLICY.md` with these points added:
- unreviewed submissions expire after 14 days, as an expiry and not a rejection;
- an expiry never touches the approved photo;
- the player may resubmit;
- moderation records are kept 90 days, preferably anonymised after account deletion;
- legal holds are documented and restricted.

## 7. Privacy text (to update with the build; ⚖ counsel)
> When you add a profile photo, our server makes a small copy and checks it automatically for content that isn't allowed (for example nudity or violence), using Google Cloud's image-safety service. Google processes the image only to give us the result and doesn't keep it or use it for training. If the check fails, the photo isn't saved. We don't use face recognition. Others can report a photo; a reported photo is hidden while we look at it.

Google becomes a listed processor. The App Store privacy labels need re-checking: the photo is already declared as user content, and the processor is new.

## 8. Effort and order (separate from the staging release)
1. **Review of this proposal** (ChatGPT, Paul).
2. **Main:** the route, the migration, tests, monitoring and docs. About one to two days, plus review.
3. **Aux:** the app upload result and the acceptance screen.
4. **Paul:** the Google Cloud project, key, budget and quota (about 20 minutes, with step-by-step instructions).
5. **Staging calibration** (§4), then device acceptance, then release with a new build.

**The staging release is not delayed.** 0111 still lands in this release with uploads **held**, as planned. Photos stay off until this change is built, accepted and switched on.

## 9. Decisions for Paul
1. **Provider:** Google SafeSearch (recommended), Rekognition with opt-out, or OpenAI (free; 30-day logs).
2. **Auto-hide on report** (§5.3): yes (recommended) or manual.
3. **A one-time rules acceptance before the first upload:** yes (recommended for Google Play) or rely on the terms at sign-up.
4. **Retire pre-approval entirely** (this proposal), or keep it as an option that is off by default.
