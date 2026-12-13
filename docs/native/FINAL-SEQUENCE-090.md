# 0.9.0: final staging build and phone acceptance sequence (Aux, 13 Dec)

One sequence, from the frozen tree to the pilot decision. Nothing in it is authorized yet: each **bold sentence** is one
decision of Paul's. Commits: the successor candidate `<P10>` and Main's backend `<BACKEND>` are named in the candidate
record (`CANDIDATE-090-P10.md`); Main and Aux must name the **same** two before step 1.

## A. From freeze to installed builds

| # | Who | Step | Pass when | Stop if |
|---|---|---|---|---|
| A1 | Paul | **"I freeze the 0.9.0 scope at cand/090-app-p10 `<P10>` with backend `<BACKEND>`."** | — | Main and Aux name different commits |
| A2 | Paul | Decide the separate fixture-fault change (`aux/090-fixture-fault`): in or out of the frozen tree (§C, session 3) | — | — |
| A3 | Main | Promotion PR: the 14 drafts become 0136–0149 with the reviewed bytes; `verify`; CI; merge (Paul's authorization in Main's words) | `PROMOTION 090: VERIFIED`; CI green | any byte differs from the manifest |
| A4 | Main | Staging database to s8, recorded in `deployed-stages.txt` (Paul's authorization per run) | staging stage = s8 | — |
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

- **D1–D4** on the corrected 0.8.0 (session 0 of the morning handover). The real-device defect stays open until you report.
- Do not sign in to any 0.8.0 fixture account: they no longer exist.

## C. Phone sessions on 0.9.0 (in this order; 15–30 minutes each)

Accounts come from the 0.9.0 fixtures (A5). Main checks the database after the sessions marked **DB**.

| # | Priority | Session | Time | Rows | Pass when |
|---|---|---|---|---|---|
| 1 | — | Installed | 10 min | A11 | as A11 |
| 2 | **1 Booking safety** | Reservations that cannot double | 25 min | R1–R6 (`RECOVERY-QUALIFICATION-090.md` §3), double tap, two phones one court | Each time exactly one booking or none, as the app said. **DB** |
| 3 | **1 Booking safety** | Lost answer, deterministic (**only if A2 put the fixture fault in**) | 20 min | Profile → Test tools → "Answer lost", as a `df09…` fixture player at the fixture club: reserve → "We couldn't confirm your booking yet" → switch Off → the booking appears **once**. Then "Request lost" → "didn't go through" → Reserve again → once. As an ordinary account: "Not applied" and a normal booking | As described. **DB**: one booking per "answer lost" attempt token, none per "request lost" token. Without A2: R1–R6 only |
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
