# 0.9.0 push notifications and app-icon badge: qualification, credentials and activation (Aux, 12 Dec; nothing activated)

The app-icon badge is an explicit product requirement (Paul). It rides on push: activating the badge **is** activating
push. Design, code review and platform facts: `BADGE-ACTIVATION-090.md`. This document is the qualification campaign.

**Decisions in force:**
- Samsung: One UI's native badge behaviour, with no custom workaround and no extra dependency.
- Permission asked after the first booking, game post or join, or from Profile → Notifications, with the system
  question shown directly.

## 1. Automated evidence (no device)

| Side | Suites | Result |
|---|---|---|
| App (p8 code) | 15 suites: push device, payload, token proof, taps, tray/badge, lifecycle sequences, register, screens, off, off-screens, diagnostics, `readRules`, `buildGuard`, `otaGuard` | **306/306** (run on #452; re-run in the p8 full suite) |
| Server (Main, #441 6c1b7da5) | `push.sh` 124/124, `push_off.sh` 30/30, `p801.sh` 21/21, `push_controls` all caught, `badge_ws7.sh` 9/9 with control `nosession` caught | Main's delivery report |

## 2. Credential verification (Paul, read-only, expo.dev and Firebase; no change)

| Item | Where | Expected |
|---|---|---|
| iOS push key | expo.dev → courtbook → **Credentials** → iOS → `app.matchslot.mobile.staging` → **Push Notifications** | A push key (APNs .p8) is listed. If none: stop; adding one is a separate authorization |
| iOS profile | same page → Provisioning profile | Ad hoc, with Push Notifications **and** Sign in with Apple (the one iOS #23 used), device iPhone 11 included |
| Android sending key | expo.dev → Credentials → Android → `app.matchslot.mobile.staging` → **FCM V1 service account key** | One key listed (it lets Expo send to Android) |
| Android app file | expo.dev → Environment variables → **development** | `MATCHSLOT_FIREBASE_ANDROID_STAGING` exists as a **file** (google-services.json for `app.matchslot.mobile.staging`; read by `config/firebase.js`) |
| Switch | same environment | `EXPO_PUBLIC_PUSH` **absent** until step 5 below |

Send a screenshot of each row. **Do not open, copy or send any key file.**

## 3. Activation sequence (each step is a separate authorization; none is done)

1. **Icon:** Paul chooses A, B or C (`img/notification-icon-options/`; Aux recommends **C**, the clock ring with its time
   slot). Aux copies it to `mobile/assets/notification-icon.png` in a reviewed PR. It is native, so it ships with a build.
2. **Approval in code:** the same PR sets `release/requirements.json` `"approvedFeatures": { "push": true }`. Without it, the build guard and the update guard refuse any build or update carrying `EXPO_PUBLIC_PUSH`.
3. **Credentials:** §2 complete.
4. **Server (Main):** 0124/0135 present on staging; the push sender configured; `push_delivery` **on for staging only**.
5. **EAS:** `EXPO_PUBLIC_PUSH=1` in environment **development** only.
6. **Build:** staging builds as in `BUILD-PROCEDURE-090.md`. A new native build is needed: the switch and the icon are build-time.
7. **Device qualification:** §4.
8. **Rollback:**
   - Main turns `push_delivery` off: sending and syncs stop at once; Bell and Messages inside the app keep working.
   - Then `EXPO_PUBLIC_PUSH` is removed from EAS for the next build.
   - On a phone, sign out and in to clear a leftover badge.

## 4. Physical-device qualification (Galaxy A17 = Alpha, iPhone 11 = Bravo; second accounts Charlie, Delta)

States:
- **open**: the app is on screen.
- **background**: Home pressed, app not closed.
- **closed**: swiped away from recent apps.

Evidence: a screenshot of the notification and of the home screen icon. Main checks the server's push outbox and device
registrations for each row (read-only).

| Row | Setup | Do | Expected | Blocks |
|---|---|---|---|---|
| PQ-1 | Fresh push build, signed in | Make a booking | The system permission question once; Allow | yes |
| PQ-2 | Both allowed | Bravo sends Alpha a chat message; A17 **open** on Home | No system banner while open (in-app counters update); the Messages count +1 | yes |
| PQ-3 | A17 **background** | Bravo sends a message | A banner with the sender and a short text (no private details beyond the chat's own); the icon badge appears | yes |
| PQ-4 | A17 **closed** | Bravo sends a message; staff cancels one of Alpha's bookings (booking notification) | Two notifications in the tray; badge count follows them (Samsung native) | yes |
| PQ-5 | iPhone closed | Alpha requests to join Bravo's game | Banner "request to join"; icon badge = Bell unread + unread conversations | yes |
| PQ-6 | — | Tap each notification (A17 and iPhone) | Opens the right screen (chat, booking, game); after reading, that item leaves the tray and the badge drops by one at the next sync (within about a minute) | yes |
| PQ-7 | Alpha signed in on **both** phones | Read a chat on the iPhone | The A17's badge drops and its tray entry for that chat goes away within about a minute (cross-device) | yes |
| PQ-8 | — | A17 airplane mode 3 min; Bravo sends 3 messages; airplane off | The notifications arrive (or the newest); the badge reaches the right total; never wrong then corrected the wrong way | yes |
| PQ-9 | — | Sign out Alpha on the A17 | Badge gone; Alpha's notifications removed from the tray; **no further notification for Alpha arrives on the A17** (device unregistered) | yes |
| PQ-10 | After PQ-9 | Sign in **Charlie** on the A17; Bravo messages Alpha | Nothing for Alpha on the A17; Charlie's own count only | yes |
| PQ-11 | Revoked device | Alpha signs in on the A17, then deletes the app (or Main revokes that device registration) | No more notifications reach that phone. Main confirms that the server's registration for it is gone or refused | yes |
| PQ-12 | Permission denied | iPhone: Settings → MatchSlot Staging → Notifications off; Bravo sends | No banner, no badge; inside the app Bell and Messages still count | yes |
| PQ-13 | Permission denied at the question | Fresh install on the A17, deny | No asking again by itself; Profile → Notifications explains how to turn it on | yes |
| PQ-14 | iPhone badges only | Settings → Notifications → Badges off (banners on) | Banners, but no icon number | no |
| PQ-15 | Samsung native | A17: swipe notifications away without opening | Record what the icon shows (native behaviour; not a defect) | no (record) |
| PQ-16 | Read all | Read everything on both phones | Both icons clear | yes |
| PQ-17 | Privacy on the lock screen | Phone locked; Bravo sends | The lock screen shows only what the phone's own setting allows; the app sends no booking codes or payment details | yes |

**Stop conditions:**
- another account's notification or count appears after a switch (PQ-9 to PQ-10);
- a notification arrives after sign-out;
- the badge stays above the in-app total after everything is read.

## 5. What is not covered and why

- Real APNs/FCM delivery timing under load: the pilot's volume is small, and Main's outbox suites cover ordering and retries.
- Android launchers other than One UI: the pilot phones are the A17 and the iPhone 11.
