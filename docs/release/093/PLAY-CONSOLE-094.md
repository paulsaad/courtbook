# Google Play Console — closed-test submission pack (Android first; target testers 26 Dec 2026)

For Paul, in Play Console order. **Do now** = can be completed today, before any build exists. **After build** = needs
the `.aab`. **Blocked** = waits for a named item. Long texts are in STORE-093 (section given); answers are final unless
marked. Nothing here submits anything: "Send for review" is Paul's own action, after the build.

App: **MatchSlot: Book Courts & Play**, package `app.matchslot.mobile` (created, Play App Signing available; S7 confirmed
19 Dec). Candidate build: `614a0665` (pending Main's acceptance and Paul's GO; READINESS-094 §12).

## 0. A faster route to the device check and screenshots (proposal)
Play's **Internal testing** track needs no Google review and is usually available within minutes of upload (Google's
timing; verify in the console). Upload the same `.aab` there first:
1. Internal testing → testers = Paul (+ Main/Aux accounts if wanted) → install from the opt-in link.
2. Paul's A17 acceptance (DEVICE-ACCEPTANCE-093) and the **store screenshots** (STORE-093 §6) on the real store build.
3. Then **promote the same release** to Closed testing and send for review.
Internal testing does **not** count toward the 14-day closed-test rule; it only removes the wait for screenshots and the
device check. If Paul prefers, upload straight to Closed testing; screenshots then come from the installed review build.

## 1. Dashboard → "Set up your app" (App content). All **do now** unless marked
| Item | Answer | Source |
|---|---|---|
| **Privacy policy** | `https://matchslot.app/privacy` | **Blocked**: legal pages must be public first (S3). Enter once live |
| **App access** | "All or some functionality is restricted" → add instructions: username `matchslot.contact+demo-reviewer@gmail.com`, password = the `STAGING_REVIEWER_PASSWORD` value (in its own field), notes = STORE-093 §8 | Reviewer only; **never** in tester material |
| **Ads** | No, my app does not contain ads | no ad SDK in the app |
| **Content rating** (IARC questionnaire) | STORE-093 §4: category social/communication; violence, sexuality, language, drugs, gambling: No; users interact: Yes; location shared with users: No; digital purchases: No | STORE-093 §4 |
| **Target audience and content** | **18 and over** only. Appeals to children: No | Paul's 18+ decision; enforced in app and database |
| **News app** | No | — |
| **Data safety** | Exactly STORE-093 §5b (Google table): Name, Email, Phone **required**; Other info required; messages, photos, other UGC optional; Purchase history yes; User payment info **no**; crash logs/diagnostics; device IDs; approximate location; encrypted in transit: Yes; deletion: Yes, in app and `https://matchslot.app/delete-account` | **Do now as draft**; submit only after the privacy page is public and matches (Aux checks) |
| **Advertising ID** | **No** (the app does not use the advertising ID) | Confirmed at the artifact check: `AD_ID` absent from the merged `.aab` manifest (§4) |
| **Government app** | No | — |
| **Financial features** | "My app doesn't provide any financial features" | MatchSlot processes no payments (STORE-093 §5b) |
| **Health apps** | No health features | — |
| **Photo and video permissions** | Not applicable (no READ_MEDIA_*; system photo picker) | STORE-093 §3 |
| **Account deletion** (inside Data safety) | URL `https://matchslot.app/delete-account`; in-app Profile → Account and privacy → Delete my account; data kept after deletion without the name: bookings, payment records, lessons and lesson chat ("Former member"), reports | STORE-093 §5b; must equal the published page |

## 2. Grow → Store presence → Main store listing (**do now**)
| Field | Value | Source |
|---|---|---|
| App name | `MatchSlot: Book Courts & Play` | STORE-093 §1 |
| Short description | `Book courts, find players and coaches in Lebanon, and run your club or lessons.` | STORE-093 §2 |
| Full description | STORE-091 §4 text | STORE-093 §2 |
| App icon | `docs/release/090-expanded/play/MatchSlot_Play_Icon_512.png` (512×512, 32-bit) | STORE-093 §7 |
| Feature graphic | `docs/release/090-expanded/play/MatchSlot_Play_Feature_1024x500.png` | STORE-093 §7 |
| Phone screenshots (2–8) | **After build**: from the installed store build (route §0), with demo data only | STORE-093 §6 |

**Store settings:** category **Sports**; contact email `matchslot.contact@gmail.com`; website optional
(`https://matchslot.app` once live); phone: leave empty.

## 3. Test and release → Testing → Closed testing (**do now** except the release)
| Item | Value |
|---|---|
| Track | Closed testing (default "Alpha" track or a new one named `99tests`) |
| Countries / regions | **India, Lebanon** |
| Testers | **Email list** with the testers' Google-account emails from 99tests (or a Google Group 99tests manages). Feedback URL/email: `matchslot.contact@gmail.com` |
| Release name | `CLOSED TEST staging - do not promote` |
| Release notes (en-US) | STORE-093 §2 "Release notes" |
| Opt-in link | Appears after the track is set up; copy into ONBOARDING Part B (`<OPT-IN LINK>`) |
| **Pre-launch report** (Release → Testing → Pre-launch report → Settings) | Keep on, **without sign-in credentials** (the robot stays signed out, so it creates no bookings or games on staging). Paul's call |
| **Never** | promote this release to Production; the production app is a separate build on the live database |

## 4. After the build: upload and checks
1. Aux verifies the `.aab` first with `python3 -I mobile/scripts/release/verify_aab.py <file.aab>` (branch
   `aux/094-aab-verify` `31c0bdcd`; exit 0 = upload allowed) plus the READINESS-094 §2 artifact check, covering:
   - `targetSdkVersion` = **36** (Google requires API 36 for new apps since 31 Aug 2026; the React Native 0.88 default is 36);
   - merged permissions = INTERNET, VIBRATE, ACCESS_COARSE_LOCATION, POST_NOTIFICATIONS, CAMERA; **no `AD_ID`**,
     READ_MEDIA_*, RECORD_AUDIO, FINE or BACKGROUND location;
   - commit 614a0665, profile/channel `closedtest`, runtime 0.9.0, fingerprint `d86296ce…`.
   - the JS bundle names the staging database only; expo-updates update URL is the project's;
   - Data safety: every permission that implies a row (CAMERA → Photos, COARSE location → Approximate location) is declared.
   The script was tested on synthetic bundles; its first real run is read line by line against the EAS build page.
2. Paul: upload (STORE-093 §10 Android steps 1–4); first upload accepts **Play App Signing** (EAS key = upload key).
3. Internal testing (§0) → A17 check → screenshots → promote to Closed testing.
4. Dashboard shows every App content item complete → **Send for review** (Paul).

## 5. What blocks "Send for review", in order
1. Legal pages public (privacy, terms, delete-account) and Data safety matching them.
2. Main's ACCEPT of 614a0665 → Paul's GO for release/closedtest → checks-only → build GO → fresh attestation → build.
3. Artifact check (§4) → upload → screenshots.

## 6. iOS (independent; Android never waits for it)
The Android build checks only Android signing credentials; Apple items gate iOS only. Open for iOS, in parallel:
App Store Connect App Privacy (STORE-093 §5b Apple table), age rating (§4), TestFlight Test Information (§2, §8),
Apple token revocation credentials on the server (needed before external TestFlight/App Review; not for internal
TestFlight), checks-only iOS, a separate build GO, and an attestation within 24 h of that build.
