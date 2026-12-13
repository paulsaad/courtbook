# Push notifications and icon badges for the 0.9.0 pilot: exact sequence (Aux, 13 Dec; nothing activated)

Paul, 13 Dec: icon badges are a pilot requirement, and the explanation card is accepted subject to a wording review.
Badges need push: the number on the icon comes from the server with each notification and each sync. This document
puts in order what is already prepared in `PUSH-QUALIFICATION-090.md` (credentials §2, rows PQ-1 to PQ-23) and
`BADGE-ACTIVATION-090.md`. It also adds PQ-24 and the explanation card.

## 1. Wording of the explanation card (approved by Paul, 13 Dec)

The card appears once, **below the booking details** on the confirmation, after a booking is made or a game is joined.
It appears only if push is on in that build and the phone has not been asked yet:

> **Stay in the loop**
> Get notified about booking updates, game requests and new messages.
> [Enable notifications] [Not now]

- "Enable notifications" opens the phone's own permission question. "Not now" hides the card for good on this phone.
  Nothing is asked before a tap (voluntary).
- Profile → Notifications shows the same sentence, an "Enable notifications" button while the phone has not answered, and
  how to turn notifications on later in the phone's settings.
- Android notification icon: **C** (clock ring with its time slot), approved 13 Dec. Live: `mobile/assets/notification-icon.png`;
  staging: byte-identical copy `mobile/assets/staging/notification-icon.png`; both pinned in `assets/artwork-approvals.json`.
  The launcher icon is unchanged.
- Branch `aux/090-push-approved` (from `aux/090-p11-wip`). Not merged; push stays off (`approvedFeatures.push` unchanged).

## 2. Sequence (each numbered step needs Paul's separate authorization; none is done)

| # | Step | Who | Needs a build? |
|---|---|---|---|
| 1 | Paul picks the Android notification icon (A, B or C; C recommended, not chosen) | Paul | — |
| 2 | Paul approves the card wording (§1), or gives a change | Paul | no (JS) |
| 3 | Read-only credential check (screenshots): APNs key and Ad hoc profile with Push; FCM V1 key; Firebase file in **development**; `EXPO_PUBLIC_PUSH` absent | Paul | — |
| 4 | Any missing credential: add it in expo.dev / Firebase. A separate authorization, no key files sent to Claude | Paul | — |
| 5 | PR: icon C copied to `mobile/assets/notification-icon.png` (done on `aux/090-push-approved`, 13 Dec); `release/requirements.json` `approvedFeatures.push = true` (without it the build and update guards refuse any build carrying the switch) | Aux, reviewed by Main | — |
| 6 | Server on staging: 0124/0135 present (already); push sender configured; `push_delivery` **on for staging only** | Main | — |
| 7 | `EXPO_PUBLIC_PUSH=1` in the EAS **development** environment only | Paul | — |
| 8 | Staging builds as `BUILD-PROCEDURE-090.md`: the switch and the icon are build-time, so a native build is required. **Fold this into the 0.9.0 build** (A8 and A9 in `FINAL-SEQUENCE-090.md`), not a separate one | Aux runs, Paul authorizes | **yes** |
| 9 | Device session 11 (rows below) | Paul | — |
| 10 | Pilot decision: push and badges on for the pilot clubs' players (production comes later, with the live path) | Paul | — |

Rollback at any time: Main turns `push_delivery` off. Notifications and syncs stop at once, and Bell and Messages inside
the app keep working. Then remove `EXPO_PUBLIC_PUSH` for the next build.

**Ordering consequence.** If push is to be in the pilot, steps 1–7 must be done **before** the 0.9.0 freeze and build.
Otherwise a second native build is needed later.

## 3. Paul's test list, mapped to rows (A17 = Alpha, iPhone 11 = Bravo)

| Paul's case | Row(s) | Automated already |
|---|---|---|
| iOS numeric badge | PQ-5, PQ-20, PQ-21 | tray badge tests |
| Samsung launcher | PQ-15 (record One UI's behaviour), PQ-3, PQ-4 | — (native) |
| Read sync across devices | PQ-7, PQ-16, PQ-22 | pushTray, sync tests |
| Account switch | PQ-10 | pushRegisterNow §19, lifecycle sequences |
| Logout | PQ-9 | beforeSignOut / forget tests |
| Stale and out-of-order updates | PQ-22 | tray serialization (R-5.1, R-5.1b) |
| Permission refused | PQ-12, PQ-13 | registerNow "permission turned off" |
| Permission granted later | **PQ-24 (new)**, PQ-23 | **pushRegisterNow PQ-24 (new, 11/11)** |

**PQ-24 (new).**
- Setup: a fresh install on the iPhone, refusing at the permission question.
- Action: iPhone Settings → MatchSlot Staging → Notifications on, then back to the app; Bravo then sends a message.
- Expected:
  - the phone binds without reinstalling (on return to the app);
  - the banner arrives and the badge shows the right number.
- Pass required: yes.

## 4. Pilot scope confirmed (Paul, 13 Dec evening): push and badges in the pilot build

So steps 1–7 above must be done **before the 0.9.0 freeze and build**. Otherwise a second native build is needed.

### 4a. Paul's ten checks: evidence today and the phone row

| Check | Automated evidence (app) | Server side (Main) | Phone row |
|---|---|---|---|
| First permission request | E1–E5: the card asks once, after a booking or a join; "Not now" never asks again | — | PQ-1 |
| Refused, then allowed later | registerNow "permission turned off", **PQ-24** (allowed later in Settings: bound on return, badge set) | — | PQ-12, PQ-13, PQ-23, PQ-24 |
| Foreground, background, closed | onForeground: no banner for the open chat or game, counts re-read; tray and badge tests | — | PQ-2, PQ-3, PQ-4 |
| Correct destination | pushTaps: each kind opens its screen; another account's notification opens Home; a deleted item opens its own "not available" state; taps call no server function | — | PQ-6, PQ-18, PQ-19 |
| Unread badge sync | pushTray: serialized writes, an overtaken generation dropped; sync for another account ignored | badge generation per account (0124) | PQ-7, PQ-16, PQ-20–22 |
| Account switch and logout | §19 (a late "denied" never unbinds the next account); sign-out empties the tray and sets badge 0; forget stored first, sent in the background | the device row is bound to one account; forget by exact secret | PQ-9, PQ-10, PQ-11 |
| Duplicates | rapid or repeated taps navigate once | outbox unique per (device, notice, rev) and (device, conversation, seq); collapse id (iOS) and tag (Android) let the phone replace a repeat. **At least once, never "exactly once"** | PQ-8 (airplane mode, 3 messages) |
| Revoked staff access | No club-workspace event is pushed in 0.9.0: notifications are player notices and chats only. A tap that opens a club screen goes through `requireClub` (I5, I15): nothing of a club without a fresh `my_clubs` | jobs for a **suspended** account are skipped at claim time; a **closing** account's devices are forgotten (0124/0135 triggers) | session 7 + PQ-25 below |
| Android vs iOS | per-platform payload (channel `default` on Android) | — | PQ-14 (iOS badges off), PQ-15 (Samsung: number only while notifications are in the tray) |
| Content privacy | payload carries ids and a short text only; the lock screen follows the phone's setting | 0102: no message text in notices or e-mails | PQ-17 |

**PQ-25 (new): suspended account.**
- Setup: Alpha is signed in on the A17; Main suspends Alpha on staging.
- Action: Bravo sends Alpha a message.
- Expected: no notification while suspended. After the suspension is lifted, the next message arrives.
- Pass required: yes.

### 4b. Everything outside the code that needs a person (none done)

| # | Who | Where | What |
|---|---|---|---|
| X1 | Paul | Android notification icon | choose A, B or C (C recommended) |
| X2 | Paul | the card's wording (§1) | approve or change |
| X3 | Paul | expo.dev → Credentials (iOS staging) | an APNs key is listed, and the Ad hoc profile has Push (screenshot, nothing sent to me) |
| X4 | Paul | expo.dev → Credentials (Android staging) | an FCM V1 service account key is listed |
| X5 | Paul | Firebase console | the staging Android app `app.matchslot.mobile.staging` exists; its google-services file is in the EAS **development** environment as `MATCHSLOT_FIREBASE_ANDROID_STAGING` |
| X6 | Paul | expo.dev → Environment variables → development | add `EXPO_PUBLIC_PUSH=1` (only after the review PR of step 5 is merged) |
| X7 | Paul + Main | Vercel → staging project → environment variables | `PUSH_ENABLED=1`, `EXPO_ACCESS_TOKEN` (an Expo robot token; Paul creates it on expo.dev, Main never sees it), `CRON_SECRET` (exists for deletion-retry) |
| X8 | Main | `vercel.json` | **no schedule calls `/api/internal/push/send` today** (only deletion-retry). Add one for staging, and confirm the Vercel plan allows a schedule every minute or few minutes |
| X9 | Main | staging database | `push_delivery` on for staging only |
| X10 | Paul | GitHub Actions | authorize the 0.9.0 staging builds (A8–A10); push rides in the same builds |
| X11 | Paul | phones | session 11 rows above |

**Defect found (13 Dec evening), Main's side, before X9.**
- The sender sets Android `channelId: "default"` (`src/lib/push/expo.ts`).
- The app creates only `messages`, `games` and `bookings` (`ANDROID_CHANNELS`); the plugin's default channel is `games`.
- On Android 8+ an unknown channel goes to the system fallback ("Miscellaneous"). The phone's per-channel settings in Settings → Notifications → MatchSlot then do nothing, and importance may be lower.
- Fix on the server: map the job kind to its channel. Raised on #461. PQ-26 checks it on the A17.

**PQ-26 (new): A17 channels.**
- Action: Settings → Apps → MatchSlot Staging → Notifications; turn **Messages** off; Bravo sends a message, then requests to join a game.
- Expected: no message notification; the game notification arrives.
- Pass required: yes.

**Production push stays off:** no `EXPO_PUBLIC_PUSH` in the production environment, `PUSH_ENABLED` unset on production, and no production credentials.

## 4c. Behaviour review (13 Dec night): logout, account switch, suspension, permission changes, restart

All of these are local tests that need no outside configuration. All pass in the p11 run (jest 3786/3786).

| Situation | What the app does | Tests |
|---|---|---|
| Logout | The tray is emptied and the badge set to 0 at once. The "forget this phone" request is stored first and sent in the background: sign-out never waits for the network. Offline, it is retried after 2, 8 and 30 s, then at the next launch | pushTray "sign-out"; pushDevice "sign-out stores the forget…", "offline: retries…" |
| Account switch | The new account binds with proof from the previous secret. A late answer for the previous account is dropped. That account's notifications are removed on return to the app; an old one tapped after the switch opens Home | pushLifecycleSequences (A→B, A→B→C), pushRegisterNow §19, pushTaps |
| Suspension | Nothing on the phone: the server skips the suspended account's jobs at claim time. A closing account's devices are forgotten by the server | 0124/0135; phone row PQ-25 |
| Permission refused, then allowed later | Refused: the binding is forgotten and the in-app counters keep working. Allowed later in Settings: the phone binds on its next return to the app, with no reinstall | pushRegisterNow "permission turned off", **PQ-24** |
| Restart | The last written badge generation is remembered, so an old sync cannot overwrite a newer number. A forget that was pending when the app was closed is sent at the next launch. The same account heartbeats without rotating its secret | pushTray "after a restart…", pushDevice "app terminated with a pending forget", "heartbeat without rotation" |
| Push off (today) | No token is fetched and nothing is registered; the card is never shown | pushOff, pushOffScreens, pushExplainer |

No gap needing a new local test was found. Only delivery itself (APNs and FCM), the Samsung launcher and the lock screen need the phones (sitting 5).

## 5. What stays off

No notification is sent by any step before 6. No real users receive push in 0.9.0 without step 10. Nothing in this
document has been done.
