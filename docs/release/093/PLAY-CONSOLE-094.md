# Google Play Console — closed-test pack (Android first; testers from 26 Dec 2026, subject to Google)

For Paul, in Play Console order, with exact text. Nothing here uploads or submits: every upload, release and "Send for
review" is Paul's own action after the build (or Aux's with a separate GO). App: **MatchSlot: Book Courts & Play**,
`app.matchslot.mobile`, created in Play Console with Play App Signing available (S7, 19 Dec). Candidate: **c5 `bc699b09`** (on `release/closedtest`
since 21 Dec, Paul's GO; accepted by Main; frozen; READINESS-094 §12–§15). Earlier text naming `614a0665` means `bc699b09`.

**Status keys:** READY = exact value below, enter any time · OWNER = needs Paul's own entry or choice · AAB = needs the
built file · LEGAL = needs the public legal pages · EXTERNAL = needs information from 99tests or Google · BLOCKED = named
blocker.

Google rules used here were read on Google's help pages on 19–20 Dec 2026 (sources at the end).

## 1. Store settings and app identity
| Field | Value | Status |
|---|---|---|
| App name | `MatchSlot: Book Courts & Play` | READY |
| Default language | English (United States) – en-US | READY |
| App or game | App | READY |
| Free or paid | Free | READY |
| Category | Sports | READY (OWNER confirms) |
| Tags | up to five that Play offers for Sports (e.g. "Tennis", "Sports booking" if offered) | OWNER |
| Contact email | `matchslot.contact@gmail.com` | READY |
| Website | `https://matchslot.app` | LEGAL (enter once the site is public) |
| Phone | leave empty | READY |

## 2. App content (Policy → App content)
| Item | Exact answer | Status |
|---|---|---|
| Privacy policy | `https://matchslot.app/privacy` | LEGAL |
| App access | "All or some functionality is restricted" → instruction name `Reviewer account`; username `matchslot.contact+demo-reviewer@gmail.com`; password = value of the `STAGING_REVIEWER_PASSWORD` secret (typed by Paul into its own field); "Any other information" = STORE-093 §8 notes. The reviewer account is never given to testers | OWNER (password); text READY |
| Ads | "No, my app does not contain ads" | READY (verify_aab: no ad SDK) |
| Content rating | IARC questionnaire per STORE-093 §4: category Social / communication; violence, sexuality, language, controlled substances, gambling: No; users can interact or exchange content: Yes; shares user location with other users: No; digital purchases: No | OWNER (Paul answers the live form; Google issues the rating) |
| Target audience and content | Age groups: **18 and over** only. Unintentionally appealing to children: No | READY |
| News app | No | READY |
| Government app | No | READY |
| Financial features | "My app doesn't provide any financial features" | READY |
| Health | No health features | READY |
| Advertising ID | "No" — the app does not use an advertising ID | READY; confirmed on the AAB (verify_aab: no AD_ID, no ad SDK) |
| Photo and video permissions | Not applicable (no READ_MEDIA_*; system photo picker) | READY; confirmed on the AAB |
| Data safety | Exactly STORE-093 §5b Google table: Name, Email, Phone **required**; Other info (18+ answer; sports/levels) required; Other in-app messages, Photos, Other user-generated content optional; Purchase history yes; User payment info **no**; Crash logs, Diagnostics; Device or other IDs; Approximate location (crash reports); nothing shared; encrypted in transit: yes; deletion request: yes | Draft READY; **submit LEGAL** (must match the published privacy page; Aux compares before Paul submits) |
| Account deletion (inside Data safety) | Delete account URL `https://matchslot.app/delete-account`; in app: Profile → Account and privacy → Delete my account; kept after deletion without the name: bookings, payment records, lessons and lesson chat ("Former member"), reports | LEGAL |

## 3. Main store listing (Grow → Store presence)
| Field | Value | Status |
|---|---|---|
| Short description (80) | `Book courts, find players and coaches in Lebanon, and run your club or lessons.` | READY |
| Full description (4000) | STORE-091 §4 text, as checked claim by claim (no online payment, no player lesson booking, no notifications claim) | READY |
| App icon 512×512 32-bit PNG | `docs/release/090-expanded/play/MatchSlot_Play_Icon_512.png` | READY |
| Feature graphic 1024×500 | `docs/release/090-expanded/play/MatchSlot_Play_Feature_1024x500.png` | READY |
| Phone screenshots (2–8) | captured on the Play-installed build (§4), demo data only, per STORE-093 §6 | AAB |

## 4. Internal testing first (WP-A06; approved in principle by Paul 20 Dec)
Purpose: Paul installs and checks the **actual store-distributed build** before external testers see it.
Google: internal tests take up to 100 testers, may not be subject to Play's standard policy or security reviews, and a
new bundle usually reaches testers within minutes; it can start before app setup is complete (testers may see a
temporary name for up to 48 h). This is Google's description, not a guarantee.

1. Test and release → Testing → **Internal testing** → Testers → create email list `MatchSlot owner` = Paul's Google
   account (+ Main/Aux only if Paul wants) → Save → copy the **join link**. OWNER
2. Create new release → upload the verified `.aab` (sha256 as on #517) → first time: accept **Play App Signing** →
   release name `0.9.0 closedtest (<versionCode>)` → notes STORE-093 §2 → Save → Review → **Start rollout to Internal
   testing**. OWNER + AAB
3. On the A17: open the join link with the same Google account → Accept → install from Play. Expected: "MatchSlot",
   green icon. OWNER
4. Device acceptance (DEVICE-ACCEPTANCE-093 short session §0) and store screenshots (STORE-093 §6). OWNER
4b. **Gate before promoting (all must hold; Aux records each on #517):**
   - the bundle on Play is the verified one: Play Console → Test and release → **App bundle explorer** → the version →
     versionCode equals the EAS build's, and *Downloads → Signed, universal APK* is not needed; the **upload
     certificate** SHA-256 shown under App integrity → App signing equals `verify_aab.py --cert-sha256` (the app signing
     key shown there is Google's and differs by design);
   - Paul's A17 session passed on the Play-installed app, including **A17b** (Google sign-in returns without "Unmatched
     Route") and **A18** (phone set to India: the Lebanon-time line); any S1/S2 stops the promotion (OPS-094 §1);
   - the **pre-launch report** (Release → Testing → Pre-launch report) shows no crash on any device; accessibility and
     screenshot warnings are recorded, not blocking;
   - one test crash/diagnostic event is **not** required: crash reporting is checked by C2 in CI, and the closed-test
     environment label is `closedtest` (READINESS §12.3 C2).
5. **Promote the same release:** Internal testing → Releases → the release → **Promote release → Closed testing**
   (if not offered: Closed testing → Create new release → **Add from library** → the same bundle; no new upload, no
   rebuild). OWNER
- Internal testing does **not** count toward the 14-day closed-test requirement.
- **No second build for the closed track:** promotion re-uses the bundle. A new upload is needed only if the gate above fails; then the fix goes through a successor candidate, Main's acceptance and Paul's GOs as before.
- **Fallback if internal testing is delayed or refused:** skip it; upload the same verified bundle directly to Closed
  testing and send for review; Paul installs as a closed tester (his email on the list) and does the device check while
  Google reviews; screenshots from that install.

## 5. Closed testing (WP-A07)
| Item | Value | Status |
|---|---|---|
| Track | Closed testing → the default track (rename to `99tests` if offered) | OWNER |
| Countries / regions | **India, Lebanon** | READY (OWNER enters) |
| Testers | Email list `99tests closed test` with the testers' Google-account emails (from 99tests), or a Google Group 99tests manages (members must join the group first) | EXTERNAL |
| Feedback URL or email | `matchslot.contact@gmail.com` (shown on the opt-in page) | READY |
| Release | the promoted internal release (same bundle) | AAB |
| Release name / notes | `CLOSED TEST staging - do not promote` / STORE-093 §2 | READY |
| Opt-in link | Shown on the Testers tab once the release is published (after Google's review) → ONBOARDING Part B | BLOCKED until Google publishes |
| Pre-launch report | On, **without sign-in credentials** (Paul, 20 Dec): Google's robot stays signed out and creates no data | READY |
| Never | Promote to Production: the production app is a separate build on the live database | — |

**The requirement for Paul's account (Google, read 20 Dec):** for personal developer accounts created after
13 Nov 2023, a closed test with **at least 12 testers opted in continuously for at least 14 days** before production
access can be requested. Testers who opt out before 14 days do not count; re-opting in restarts their consecutive days.
Paul: confirm on the Dashboard that this card is shown for MatchSlot (it is account-specific). Plan: 15–20 testers so
drop-outs leave ≥ 12 (ONBOARDING A3).

**Production access (later, not before the 14 days):** Dashboard → Apply for production. Google asks about the closed
test (recruitment, whether testers used all features and usage matched expected production use, feedback summary and how
it was collected), the app (audience, value, first-year installs estimate) and production readiness (changes made
from the test, how readiness was judged). Google says review usually takes 7 days or less and may ask for more testing.
Evidence collection: LAUNCH-094 §3.

## 6. Send for review (the last step)
Preconditions, in order: legal pages public → Data safety and privacy URL entered → App content all green → store
listing with screenshots → closed-testing release ready → **Send for review** (Publishing overview). Google decides the
review time; Main's estimate: submit by about 22–23 Dec for 26 Dec.

## 7. After the build: file checks before upload (AAB)
Aux runs `verify_aab.py` (READINESS-094 §15): identity, target API ≥ 36 (Google Play's requirement for new apps since
31 Aug 2026), exact permissions, no AD_ID or ad SDK, channel/runtime, staging-only database, not debuggable, no
cleartext, only the `matchslot` scheme, 16 KB-aligned native libraries, no secrets, upload certificate = EAS's. Exit 0 is
the condition for step 4.2.

## 8. iOS (independent; Android never waits for it)
See IOS-094.md. Nothing in this pack depends on Apple.

## Sources (Google help, read 19–20 Dec 2026)
- App testing requirements for new personal developer accounts: support.google.com/googleplay/android-developer/answer/14151465
- Set up an open, closed or internal test: support.google.com/googleplay/android-developer/answer/9845334
- Target API level requirements: support.google.com/googleplay/android-developer/answer/11926878
- 16 KB page sizes: developer.android.com/guide/practices/page-sizes
