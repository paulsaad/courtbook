# 0.9.0: final staging build and phone acceptance sequence (Aux, 13 Dec)

One sequence, from the frozen tree to the pilot decision. Nothing in it is authorized yet: each **bold sentence** is one
decision of Paul's. Commits: the successor candidate `<P10>` and Main's backend `<BACKEND>` are named in the candidate
record (`CANDIDATE-090-P10.md`); Main and Aux must name the **same** two before step 1.

## 0. Before the freeze: every decision that changes code (corrected 13 Dec afternoon, Paul's item 13)

A decision that changes code after the freeze reopens the freeze. These come first, in this order:

| # | Who | Decision or step | Changes code? |
|---|---|---|---|
| 0.1 | Main | One backend revision: `my_clubs` fix and coach C-1, C-2, C-3 | **done: #461 `a8a690c7`, schema `7fe3137f`** |
| 0.2 | Aux | Integrate 0.1; re-attest from a clean 0135; full matrix; revocation 11/11 | **done: `cand/090-app-p11` `8ed86be5`** (`CANDIDATE-090-P11.md`) |
| 0.3 | Paul | **Fixture-only fault switch**: approved 13 Dec. Already merged in the successor (`aux/090-fixture-fault`); stays subject to independent review | done |
| 0.4 | Paul | **Direction A** (proposed 13 Dec): approve the before/after screenshots. Direction A and club logos are already in p11 for qualification; if not approved, the candidate is `aux/090-p11-wip` (the same backend and fixes, no visual change) | in p11 |
| 0.5 | Paul | **Push and badges: in the pilot (13 Dec)**. Before the build: X1 icon, X2 wording, X3–X5 credentials, then the reviewed PR (icon + `approvedFeatures.push`), X6 `EXPO_PUBLIC_PUSH` in development; Main: channel mapping, sender schedule, X7–X9 (`PUSH-ACTIVATION-SEQUENCE-090.md`) | yes (asset, requirements) |
| 0.6 | Paul | **Club map: kept (13 Dec)**. MapLibre with OpenFreeMap tiles: free, no key | native module already in p11 |
| 0.6b | Paul | **Arabic phones (D8)**: keep the layout left-to-right in this build (recommended: Expo's free `expo-localization` with `supportsRTL: false`, native) or accept a mirrored English app on Arabic-language Android phones | yes, if LTR lock |
| 0.7 | Paul | Brand standard amendment, only if 0.4 includes the smaller Home brand or lighter buttons (the brand test pins "buttons SemiBold") | docs + test |
| 0.8 | Main + Aux | Open **one** final integrated successor draft PR; both name the same app and backend commits | — |

## A. From freeze to installed builds

| # | Who | Step | Pass when | Stop if |
|---|---|---|---|---|
| A1 | Paul | **"I freeze the 0.9.0 scope at cand/090-app-p10 `<P10>` with backend `<BACKEND>`."** | — | Main and Aux name different commits |
| A3 | Main | Promotion PR: the 14 drafts become 0136–0149 with the reviewed bytes; `verify`; CI; merge (Paul's authorization in Main's words) | `PROMOTION 090: VERIFIED`; CI green | any byte differs from the manifest |
| A3b | Main | **Authorized staging backup** immediately before promotion (verified, encrypted; `BACKUP-READINESS-FINAL-13DEC.md`) | backup verify PASS | no verified backup |
| A4 | Main | Staging database to s8, recorded in `deployed-stages.txt` (Paul's authorization per run) | staging stage = s8 | — |
| A4b | Main | **Staging website deployment** of the frozen website tree (the 0.9.0 club workspace on the web needs it; the staging site is still 0.8.0 `62c3fefb`) | staging site shows the frozen commit | — |
| A5 | Main | 0.9.0 fixtures `dfx-090` + `dfx-090-club.1` (Paul's authorization per load) | Main's verify step PASS; he gives Aux the generation, fixture account ids and club slugs | — |
| A6 | Aux | The build commit: the promoted integration commit must carry `<P10>`'s app tree byte for byte; Aux names its branch and sha | `git diff <P10> <build sha> -- mobile` empty | not empty |
| A7 | Paul | expo.dev → courtbook → Environment variables → **development**: `EXPO_PUBLIC_PUSH`, `EXPO_PUBLIC_FEE_PAYMENTS`, `EXPO_PUBLIC_PAYMENT_PAGE_HOSTS`, `EXPO_PUBLIC_E2E` absent; `APP_VARIANT=staging` present. Change nothing | as described | anything else present |
| A8 | Paul | **"I authorize 0.9.0 staging build preflights (checks_only) for Android and iOS from `<branch>` at `<build sha>`."** Actions → mobile-build → Run workflow (app staging, checks_only true), once per platform | every gate step green, from "recorded staging stage" to "numbered migrations" | any red step: send me the link |
| A9 | Paul | **"I authorize a 0.9.0 staging Android build from `<branch>` at `<build sha>`."** (next versionCode 4) | build finished; EAS id and fingerprint recorded | — |
| A10 | Paul | **"I authorize a 0.9.0 staging iOS build from `<branch>` at `<build sha>`."** (next build 5) | build finished; then the `.ipa` privacy-manifest check (`BUILD-PROCEDURE-090.md` §5) | `PrivacyInfo.xcprivacy` missing: store blocker only |
| A11 | Paul | Install on both phones from the build pages | Profile → About: 0.9.0 / runtime 0.9.0 / channel staging / Code: Built-in | anything else |

Push and online payment are **off** in these builds: `approvedFeatures` is absent, and the build and update guards refuse the
switches without it. A staging build cannot reach production: `staging` maps only to environment `eas`, channel
`staging` and the staging database, and the app refuses a project mismatch at start.

## B. Before any 0.9.0 session: 0.8.0 still open

- **D2 (overnight resume) passed on both phones (Paul, 13 Dec): not repeated on the unchanged 0.8.0 code.** It is part of session 1 on 0.9.0 only because the code changed.

- **D1–D4** on the corrected 0.8.0 (session 0 of the morning handover). The real-device defect stays open until you report.
- Do not sign in to any 0.8.0 fixture account: they no longer exist.

## C. Phone sessions on 0.9.0 (in this order; 15–30 minutes each)

Accounts come from the 0.9.0 fixtures (A5). Main checks the database after the sessions marked **DB**.

| # | Priority | Session | Time | Rows | Pass when |
|---|---|---|---|---|---|
| 1 | — | Installed | 10 min | A11 | as A11 |
| 2 | **1 Booking safety** | Reservations that cannot double | 25 min | R1–R6 (`RECOVERY-QUALIFICATION-090.md` §3), double tap, two phones one court | Each time exactly one booking or none, as the app said. **DB** |
| 3 | **1 Booking safety** | Lost answer, deterministic (fixture fault: in the successor) | 20 min | Profile → Test tools → "Answer lost", as a `df09…` fixture player at the fixture club: reserve → "We couldn't confirm your booking yet" → switch Off → the booking appears **once**. Then "Request lost" → "didn't go through" → Reserve again → once. As an ordinary account: "Not applied" and a normal booking | As described. **DB**: one booking per "answer lost" attempt token, none per "request lost" token. Without A2: R1–R6 only |
| 4 | **2 Money** | Receptionist's money | 30 min | F1–F6, F8, R-L1 | as the rows |
| 5 | **2 Money** | Manager and owner money | 20 min | F7, F9, F10, R-O2 | totals equal the website's |
| 6 | **3 Security** | Who sees what | 25 min | C1–C8, R-X1, R-P1, R-L2 | as the rows |
| 7 | **3 Security** | **Closing and suspended staff (new)** | 20 min | With the desk OPEN on a booking and on Customers: (a) Main suspends the receptionist (fixture step) → the next tap is refused and the desk closes; nothing of the club stays readable, not even after going back; (b) the same with an account closure started; (c) a payment collected just before (airplane mode at Collect, then back) stays "not confirmed", never "recorded" or "failed" | as described. **DB**: the payment exists once |
| 8 | **4 Club** | A receptionist's day | 25 min | K1, K3–K7, K9 | as the rows |
| 9 | **4 Club** | Manager and owner | 30 min | K2, R-M1–R-M4, R-O1, R-O3, C2 | as the rows |
| 10 | **4 Club** | Player regressions | 30 min | Group P; D1–D4 again; Cancel gone after the start | as the rows |
| 11 | **5 Notifications and icon badges (pilot requirement; needs §D first)** | iPhone 11 + A17 | 2 × 30 min | PQ-1–PQ-23 (`PUSH-QUALIFICATION-090.md` §4, §6), including the explanation card before the system question, Samsung's native badge, read on one phone → the other follows | as the rows. **Required before the pilot decision** |
| 12 | **6 Map** | The free map (conditional) | 25 min | MAP-1–20 (`DEVICE-ACCEPTANCE-090.md` Group M) | every critical row; otherwise List + Directions (map-off update), the pilot is not delayed |
| 13 | **7 Accessibility** | TalkBack (A17) | 30 min | AX-1–13; nothing reachable behind the age gate and welcome step | as the rows |
| 14 | **7 Accessibility** | VoiceOver (iPhone 11) | 30 min | AX-1–13, TX, SS, KB | as the rows |
| 15 | **7 Presentation** | A new player's first day; long-open screens; cold start | 30 min | morning handover sessions 13–14 | as described |

**Efficient plan (13 Dec).** The 15 sessions fit in five sittings of about 1.5 hours each. Each sitting keeps one set of
accounts signed in on both phones:
- **sitting 1:** sessions 1, 2 and 3 (booking safety);
- **sitting 2:** sessions 4 and 5 (money; then Main checks the database once);
- **sitting 3:** sessions 6 and 7 (security), plus the coach checks from `MOBILE-REGISTER-090.md` §2, which add about 10 minutes;
- **sitting 4:** sessions 8, 9 and 10 (club day and player regressions);
- **sitting 5:** sessions 13, 14 and 15 (accessibility and presentation).

With the 13 Dec scope (push and map in, Direction A proposed), six sittings:
- **sitting 4b (about 1 hour):** session 11, push and badges, including PQ-24, PQ-25 (suspended) and PQ-26 (Android channels);
- **sitting 5:** add session 12 (map: list/map switch, missing points, same place, failure, empty sport, back to the list);
- **sitting 1:** add 10 minutes of visual check: Home brand at normal and largest text (stacked), sports icons, club logos and initials, the workspace overview.

Nothing already passed on unchanged code is repeated, D2 included.

## D. Notifications and icon badges: activation (part of the pilot qualification; nothing activated yet)

1. **Paul chooses the Android notification icon.** Sheet: `docs/native/img/notification-icon-options/notification-icon-alternatives-ABC.png`; **C (clock ring) recommended.** It goes into the push build as a native asset.
2. **The explanation before the system question** is built (`components/PushExplainer.tsx`). It appears only once push is on, at the first booking and when joining a game. Paul reviews its words on the phone in session 11.
3. **Credentials.** iOS: the APNs key, plus Push on the staging profile (already on build #23's profile). Android: the FCM V1 key in EAS and the file variable `MATCHSLOT_FIREBASE_ANDROID_STAGING` (project `matchslot-staging`). Read-only checks first (`PUSH-QUALIFICATION-090.md` §2).
4. **Main readies the server sender;** `push_delivery` stays off until step 6.
5. **Paul authorizes one push build** from the frozen tree with `approvedFeatures` and the EAS variable, separate from the first builds: **"I authorize a 0.9.0 staging push build for <platform> from `<branch>` at `<sha>` with push approved."**
6. Main switches the server sender on for staging; session 11. Rollback: Main switches `push_delivery` off (immediate).

## E. The pilot decision

Ready when sessions 2–11 pass (12 decides the map's form, not the date), B is closed, and Main's database checks agree.
The store submission is a separate track (`STORE-PACKAGE-090.md`).
