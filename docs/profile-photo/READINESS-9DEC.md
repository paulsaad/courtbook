# Profile photos, 9 Dec (WS18–WS20): spending exposure, keyless isolation, moderation readiness and guide

Status: documents only. **Uploads stay paused.** No Google Cloud, Vercel or Vision change. No facial recognition or
face detection is introduced or proposed.

Sources:
- `GCP-RUNBOOK.md` revision 4 (on #364, §2–§13);
- #360 (keyless, Preview-scope residual);
- `POLICY-COVERAGE.md`;
- `SCREENING-BUILD-STATUS.md`;
- `src/lib/playerPhoto/screening.ts`;
- `src/app/api/player-photo/route.ts`;
- 0117.

## WS18. Spending exposure and hard-cap alternatives

**Assumptions (each one changes the numbers):**
- SafeSearch list price: $1.50 per 1,000 units after 1,000 free a month.
- One upload = one image × one feature = one unit; no retry.
- About 10.5 SEK to the dollar.
- Budget notifications can lag hours, up to about a day (Google).
- The project is on the free trial until Paul upgrades.
- The application cap today is `SCREENINGS_PER_DAY = 500` (decision G2 proposes 200).

**Layers, from hardest to softest:**

| # | Layer | Binds honest use | Binds compromised code | Real-time | State |
|---|---|---|---|---|---|
| 1 | Free trial (no paid account) | Yes | Yes: at most the trial credit; Google then stops the project; screening fails closed | Yes | In force |
| 2 | Vision quotas (requests per minute, per feature) | Yes | **Yes**: enforced by Google per request | Yes | Not yet lowered: runbook §10 (the console refuses for an unused quota; `gcloud` works) |
| 3 | Application cap (`take_photo_screening_unit`, atomic per UTC day) | Yes | **No**: code holding a token can call Vision directly | Yes | Built (0117) |
| 4 | Billing cut-off (budget → Pub/Sub → unlink) | Yes, after a delay | Yes, after a delay | **No** | Not deployed (#364, arming needs dry run first) |
| 5 | Budget alerts by e-mail | No (alerts only) | No | No | Configured (7 Dec) |

**Exposure with each layer missing (paid account assumed):**
- Without quotas, the per-minute misuse rate is Google's default: up to about $43 a minute (§11). The cut-off's delay then
  decides the loss.
- With 10 requests a minute: about $21.6 a day for one image per request, about $346 a day for sixteen. The cut-off ends
  it within its delay.
- Honest use at cap 200: at most $7.50 a month, under the budget without the cut-off.

**Hard-cap alternatives:**

| Option | What it gives | Cost / limit |
|---|---|---|
| H1. Stay on the free trial for the pilot | A real money ceiling (the credit) | The trial ends after its period; then H2–H4 must already be in place |
| H2. Lower the Vision quotas to the pilot rate (e.g. 10 requests/min for SafeSearch, the lowest accepted for every unused feature) | The only real-time bound on compromised code | `gcloud` only; check `isFixed`; a decrease is immediate |
| H3. Cap 200 (G2) | Honest use under budget without relying on the cut-off | Fewer screenings a day: 200 uploads |
| H4. Screening behind a dedicated identity used by one server function only (Preview deployments cannot mint) | Narrows who can spend (WS19) | A separate Vercel project, or a production-only condition |
| H5. A per-day quota, if Vision exposes one | A daily hard bound | Not confirmed to exist for Vision; read `gcloud beta quotas info list` (§10) |

**Recommendation:**
- Before any upgrade to a paid account: H2 and H3 applied, and the cut-off deployed in dry run and then armed (#364).
- H4 before the public launch.
- Each step is an external action for Paul; none was done tonight.

## WS19. Keyless authentication isolation (#360)

**Built (draft).** The route obtains a short-lived Google token through workload identity federation from the Vercel OIDC token. No key exists. `auth_config_invalid` fails closed with no key fallback (`screening.ts`).

**Boundary today (#360 correction).** Who can mint a token is decided by the provider's attribute condition. As
configured on 7 Dec, it admits deployments of the Vercel project `courtbook-staging`, **all environments**. So any
Preview deployment, from any branch, can mint a token and call Vision directly, outside the application cap.

| Option | Who can mint | Effect on exposure | Change needed (not authorized) |
|---|---|---|---|
| K1. Keep (all environments of `courtbook-staging`) | Every Preview and Production deployment of that project | Bound only by quotas, cut-off, trial | None |
| K2. Production-only condition (`environment == "production"`) | Only the production deployment of that project | A branch Preview can no longer spend | One attribute condition in the provider |
| K3. A separate Vercel project for screening only | Only that project's production deployment, which contains only the screening function | Smallest code surface with Vision rights | A new Vercel project and route |
| K4. Federation + IAM condition on the service account binding | As K2, enforced at the binding as well | Defence in depth | One binding condition |

Recommendation: **K2 + K4** before uploads go live; K3 if the website's other code ever handles untrusted builds.

**Test to run at configuration** (read-only, Paul):
- a Preview deployment's token is refused by the provider;
- the production deployment's is accepted.

Never with a key.

## WS20. Photo moderation readiness

**Lifecycle (as built, 0117):**
1. **Rules.** The one-time rules agreement is recorded by the server; an upload without it gets 403.
2. **Claim.** `claim_photo_screening` refuses closed, suspended or paused accounts, and enforces the per-account limit.
3. **Screening copy.** Decoded and re-encoded in memory; EXIF dropped; the same crop as the stored photo.
4. **Daily cap.** `take_photo_screening_unit`, atomic.
5. **SafeSearch.** One image, one feature. It refuses at:
   - `adult` POSSIBLE or above;
   - `violence` LIKELY or above;
   - `racy` VERY_LIKELY.

   Anything unreadable or unavailable refuses (fail closed).
6. **Publish** with the ticket (`publish_player_photo`, the only publication path). Visible only to the player and to
   players of a shared game. Never across a block. Never for a closing account.
7. **After publication:**
   - reports: every admin is notified on the first report about a photo, and nothing is hidden automatically;
   - admin removal keeps an evidence copy and logs the action;
   - blocking.
8. **Deletion** at the account's data step. A legal hold keeps the photo hidden.

**SafeSearch limits (provider documentation; stated to players and App Review):**
- **Not covered:** no hate-symbol category, no political content, no text-in-image reading. Those rely on reports and removal (decided A, 5 Dec).
- **Likelihoods, not certainties.** Calibration on staging (step 5 of the deployment order) records the permitted and
  refused sets before uploads open.
  - False refusals: swimwear or sport kit can reach `racy` (refused only at VERY_LIKELY), and boxing or martial arts can reach `violence` (refused at LIKELY).
  - False passes are possible at every threshold.
- **Identity:** nothing verifies identity, and none is introduced. Impersonation is handled through reports.
- `medical` and `spoof` are not used.

**Readiness checklist (all open; uploads stay paused until each is done):**

| # | Item | Owner | State |
|---|---|---|---|
| R1 | Quotas lowered (WS18 H2) | Paul | Open |
| R2 | Cut-off deployed in dry run, synthetic tests, then armed (#364) | Paul | Open |
| R3 | Federation narrowed (WS19 K2/K4) | Paul | Open |
| R4 | Cap decision G2 | Paul | Open |
| R5 | App rules screen and immediate result (Aux, `API-CONTRACT.md`) | Aux | Per the 0.8.0 plan |
| R6 | Admin pages: hide the retired "Photos to review" queue; link `photo_reported` notices to Reports | Main | Open (`SCREENING-BUILD-STATUS.md` "Not built" 2) |
| R7 | Calibration on staging with uploads on for the test only, then off | Paul + Main | Open |
| R8 | Moderator guide current (below), and `MODERATION.md` marked as the retired pre-approval process | Main | Done 10 Dec |

**Finding F-20 (documentation; no product change). Resolved 10 Dec:** the ordinary-photo policy was already approved; `MODERATION.md` is now marked superseded. `MODERATION.md` still describes the 0111 pre-approval queue:
- every photo checked by a moderator before publication;
- "no automatic image analysis";
- the decline reason `not_a_portrait` (objects, animals, logos).

0117 retired that queue. `POLICY-COVERAGE.md` (5 Dec) allows ordinary photos such as sports, cars, animals, landscapes and logos. Two documents state conflicting rules.

Proposal:
- mark `MODERATION.md` as superseded by 0117;
- use the guide below for reports.

Paul confirms that "ordinary photos are allowed" is the approved policy. This document does not change any policy.

### Moderator guide (after publication, reports only)

1. **Where.** Admin → Reports. A `photo_reported` notice reaches every admin on the first report about a photo.
2. **Judge the picture, not the person.** Remove only for the prohibited categories:
   - explicit or nude content;
   - hateful imagery (symbols, slogans);
   - graphic violence;
   - political propaganda.

   Ordinary photos stay (approved policy: animals, logos, cars and sports included).
3. **Never decide on identity**, and never decline because you think the photo shows someone else. Impersonation is a report about the account, handled under the reports process.
4. **Removal** keeps the evidence copy and logs who removed it.
5. **Evidence:**
   - view it only from the report;
   - do not download or forward it;
   - it is kept and released under the retention rules (`MODERATION.md` "Records", subject to legal review).
6. **Your own photo or report:** you cannot act on it; another admin does.
7. **Unsure:** leave the report open and ask Paul. Nothing is hidden automatically meanwhile; the exposure is game partners only.
