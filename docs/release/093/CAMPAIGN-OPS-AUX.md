# Closed-test campaign: Aux operations (A1, A3, A4, A9). 25 Dec
State: Android versionCode 2 (c6) + c6.1 OTA submitted by Paul to Play closed testing, India and Lebanon. Google's checks are running.
Frozen: `release/closedtest` `1fd2cae6`, staging candidate `a9737e4b`. Nothing here is executed without the GO named in each step.

## A1. Google Play review findings: response procedure
**Rule while the review runs:** change nothing. No Console edits, no OTA, no build. Each edit to a reviewed field resubmits the change set.

**First step on any finding:** read Play Console → Publishing overview / Inbox / Policy status. Copy the exact policy name and the text Google quotes. Classify it with the table below, then reply on #517 with the class.

| Area | Typical finding | Fix | New build? |
|---|---|---|---|
| Reviewer access | "could not log in" / "credentials not provided" | App content → App access: check the e-mail, password and instructions (the password sign-in link is at the bottom of Sign in). R1 passed 25 Dec, so first check for a typo or a reset password | **No** (Console) |
| Authentication | the reviewer stuck at Google sign-in | the instructions say to use the password link, not Google | No |
| Data safety | "declared data does not match app behaviour or privacy policy" | compare with STORE-093 §5b and `matchslot.app/privacy`; correct the form, or the policy (Main, `GO AUTH-LEGAL-WEB`) | No |
| Account deletion | URL unreachable, or no in-app path | `https://matchslot.app/delete-account` is public (since 22 Dec); in-app path Profile → Account and privacy → Delete my account. Re-enter the URL | No |
| Permissions | camera without a reason; photo/video permission policy | c6 asks for camera only on Take a photo and uses the system photo picker (no READ_MEDIA_*). Reply with that explanation | No. **Yes** only if Google insists a permission must go from the manifest |
| Target API / SDK | below the required level | c6 targets API 36 | Only if the requirement changed: **yes** (new versionCode; GO needed) |
| Store metadata | misleading title or description, screenshots not showing the app, "Lebanon" claims | edit the listing; screenshots must be real app captures with test data | No |
| Content rating / audience | inconsistent rating, children | IARC answers as STORE-093 §4; audience 18+ | No |
| Launch / crash | "app crashes on launch", "broken functionality" | read the pre-launch report and Sentry `closedtest` (A3 §1). A crash in c6's JS can be fixed by an OTA on `closedtest` (GO); a native crash needs a build | Depends: **JS → OTA**, **native → build** |
| User-generated content | no report or block | report and block exist on every message, player, game, coach and club; say where | No |
| Deceptive behaviour / test data | "app does not work, test data" | the closed track is meant for testers; the description says what's real | No |

**A new build is genuinely needed only if one of these holds:**
- the fix touches the manifest, native code, SDK level or signing;
- or Google rejects the binary itself.

Then: a fix on `release/closedtest`, Main's acceptance, Paul's `GO build closedtest android`, a new versionCode 3, and an upload with Paul's GO. Everything else is a Console correction Paul makes, or an OTA with his GO.

## A3. Incident diagnosis (closed-test app)
**First on every report:** get the Profile → About values (Version, Runtime, Channel, Code, Update, Commit), the phone model, the Android version and the time (Lebanon).
- The in-app **Help & Feedback → Report an app problem** attaches these automatically (`feedbackContext`).
- Sentry events carry `release = app.matchslot.mobile@0.9.0+2`, `environment` closedtest, tag `update_id`.

| Symptom | Check first | Device-specific | Backend | Misunderstanding |
|---|---|---|---|---|
| Install / launch fails | Play shows "not available"? Is the tester opted in with the same Google account as Play? Android ≥ the minimum SDK? | the app crashes before the first screen on one model → Sentry native crash, model list | — | not opted in; a different Play account; the link opened in a desktop browser |
| Google sign-in fails | the exact message; does e-mail code work for the same person? | Play services outdated; no Google account on the phone | OAuth client or Supabase provider settings (Main reads logs); "Too many requests" | cancelled the Google sheet; work account blocked by its admin |
| E-mail code fails | the time of request, the inbox and spam; "Too many requests" | — | hourly limit 30 (project-wide); Resend delivery (Main reads logs) | used an old code; requested twice (only the newest works) |
| Unexpected sign-out | did it happen after an update or after a few days unused? | battery optimisation clearing storage; app data cleared | refresh token revoked, account closed | signed out from another device |
| Wrong OTA | About shows **Code: Built-in** after 2 opens, or an Update ID other than `01a2a4ff-c3ff-…` | no network on first open | none: the channel serves only c6.1 | opened once only (the update starts on the next open) |
| Crash / freeze | Sentry `closedtest`: stack, update_id, model | one model, or low memory | a server answer the app didn't expect (Sentry breadcrumb shows the RPC) | — |
| Photo upload fails | About shows Update `01a2a4ff…` (the fix)? The exact message | camera or picker permission denied; huge panorama | uploads paused (`photo_status`), screening refusal | the photo is "pending approval", not failed |
| Booking / cancellation error | club, court, time, the message | — | database refusal (Main: logs; `test_conflicts` with GO) | the slot was taken by a planned pair (T07+T08 day 3, T09+T01 day 8); past the club's cut-off (6/12/24 h) |
| Chat / game | which game, joined or not | — | RLS refusal (Main) | left the game (chat closes, K-1); the game has started or is full |
| Club / coach workspace | testers have no staff role: the desk is not part of their test | — | — | expected: testers don't get club access. Coaches can't be messaged (decision C1) |

**Privacy-safe reports (agreed with Main's operations doc):**
- Testers use the form or Help & Feedback. No real phone numbers, names, codes or notifications in screenshots.
- Aux and Main quote tester codes (T01–T15), never e-mails or names, on #517.
- Sentry has no session or installation ids (M5).
- A report containing personal data is summarised on #517 without that data. Paul deletes the original from the form.

## A4. Release protection and rollback decision
**What a tester runs:**

| Item | Where |
|---|---|
| Native build | About → Version `0.9.0 (build 2)`; Sentry `dist` = 2 |
| Runtime | About → Runtime `0.9.0` |
| Channel | About → Channel `closedtest` |
| Update ID | About → Update `01a2a4ff-c3ff-7a03-822f-2decd8a86dc5` (Android), group `26b7c8f4…` |
| Source commit | About → Commit `1fd2cae6` (the update's commit); Built-in = c6 `1f2adc83` |

**Separation from the staging release:**
- The staging app is `app.matchslot.mobile.staging` on channel `staging`; the testers' app is `app.matchslot.mobile` on channel `closedtest`.
- `mobile-update.yml` publishes to `closedtest` only from `release/closedtest`.
- `a9737e4b`'s closed-test fingerprints (`461f3fbb`) differ from c6's (`d86296ce`).
- So nothing from the bilingual line can reach testers.

**Decision procedure (each action needs Paul's GO; nothing runs on a hypothetical):**
1. Confirm the issue on more than one tester, or on Paul's phone, with the About values. Class E/S/W per Main's operations doc.
2. **Rollback (`rollback-to-built-in`, closedtest, android):** only for an E caused by c6.1's code.
   - **Warning:** built-in c6 has the **broken photo upload**. A rollback restores that defect.
   - So rollback is right only if c6.1 is worse than the photo defect (for example a crash on start).
   - Phrase for Paul: `GO ROLLBACK closedtest android to built-in`.
   - Correction to Main's operations doc: rollback is an OTA operation, so it needs Paul's GO; Aux prepares it, it is not done "at once".
3. **Forward fix (preferred):**
   - a fix on `release/closedtest` (Main and Aux review), int merged if needed;
   - Main runs `stage_attest`;
   - Aux runs the free check;
   - Paul: `GO OTA closedtest <sha>`.
   - Possible only when the fingerprint still equals c6's (JS-only).
   - **Since int = `5c04bff9` (25 Dec):** every later staging-db run attests a commit that is not in `release/closedtest`. Before a closed-test update, B′ needs two fast-forward commits on `release/closedtest`, each under Paul's GO:
     1. `git merge -s ours` of int at the attested commit, so the history contains it and the c6.1 tree stays byte-identical;
     2. a record-only commit naming that run.
     Then the fix, the free check, and the GO. Main agreed with the `-s ours` approach on #517.
4. **Server fix (S):** a migration with Paul's GO; the app is untouched.
5. **Native defect:** a new build (A1 last rule).

## A9. iOS: what remains (assessment only)
| Stage | Have | Missing |
|---|---|---|
| Internal TestFlight | c6 iOS build `54b9f3e0` (0.9.0 (1)), installed on the iPhone 11. The c6.1 update reaches it (photos confirmed). Sign in with Apple is present (`lib/appleAuth.ts`, required by guideline 4.8 because Google sign-in is offered) | nothing for internal use |
| External TestFlight (up to 10,000 testers by link or e-mail) | the same build can be used | Beta App Review (first build of a version): Test Information (beta description, feedback e-mail, **sign-in account and notes**, STORE-093 §8), export compliance answer (uses only standard encryption, so exempt), a test group, then **Submit for Review**. Plus a tester plan (iOS testers from 99tests or others) and a decision whether iOS testers use the same staging data |
| App Store (public) | icon, privacy manifest (13 types), reviewer account | production database and website (not staging), the production build (`production` profile, store distribution), App Privacy questionnaire, 6.9″ screenshots (1320×2868), age rating, description, keywords, support and privacy URLs, review notes, Sign in with Apple verified on production, account deletion in app (present) and Apple token revocation (`appleDeletionNative`) checked on production, pricing and availability, and the legal pages final for production |

**Evidence still missing for any public release (both stores):**
- a production `stage_attest` and production legal pages;
- a production build pair with an artifact check;
- a production phone pass;
- Paul's approval of production data handling (privacy register, counsel questions in the PRIVACY OPS PLAN).

## A7. Website ↔ app parity (club management), reviewed 25 Dec
| Behaviour | Website | App (`a9737e4b`) | Server | Verdict |
|---|---|---|---|---|
| Cancel after check-in: who | manager, owner | manager, owner; receptionist told to ask | `club_member_can(club, 2)` | same |
| Cancellation reasons | 5 codes | the same 5, order and words (test reads both) | `cancel_after_arrival_reason_codes()` | same |
| Cancel after check-in, after the end | offered | offered | allowed | same |
| Refund shown | from the answer | `refund_due_cents` from the answer only | refund in the same transaction | same |
| Ended, not checked in: cancel or move | offered | **not offered** (Paul, 24 Dec: keep the no-show procedure) | allowed | intentional difference; Paul's rule |
| Ended, not checked in: **Mark no-show** | offered (`started && !arrived`) | **not offered** (`!ended` in `checkIn.ts`) | `mark_no_show` allows (start only) | **defect A7-1**: the app leaves no action at all. Fixed on `aux/110-noshow-after-end` `fb01444d` (jest 4591/0); not in the frozen candidate |
| Duplicate walk-in protection | court + time check (`desk_walk_in_landed`) | request id + `desk_request_outcome` (stronger; Paul) | exclusion constraint | intentional difference |
| Cancelled bookings in the list | yes | yes (G3) | `desk_cancelled_bookings` | same |
| Player preview in settings | yes | yes (G5) | `club_setup_preview` | same |
| Coaching | — | unchanged (0 coach or lesson files differ from `fb849d26`) | — | same |
| Owner money corrections (G2) | yes | not in the app | — | **website-only by decision** (after the campaign) |
| Permanent club closure (G6) | yes | not in the app | — | **website-only by decision** (Paul) |
