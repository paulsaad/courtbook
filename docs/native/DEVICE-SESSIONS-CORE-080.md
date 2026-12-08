# 0.8.0 core device acceptance: Session A and Session E (Aux, 8 Dec) — one sitting, about 90 minutes

**Core scope: push OFF, in-app fee payment OFF** (`EXPO_PUBLIC_PUSH` and `EXPO_PUBLIC_FEE_PAYMENTS` unset), photos paused. These stay separately gated, with their own later sessions (`DEVICE-SESSIONS-080.md` B, C, D):
- push;
- payment uncertainty, and every F-* in-app payment row;
- photos.

Check IDs such as B-1 and G-2 keep their exact steps in `DEVICE-ACCEPTANCE-080-FINAL.md`. Rows new for core are written out in full here.

Nothing in this file has been run on a physical phone.

## Before the sitting (each item needs Paul's authorization; none is done)

| # | What | Who | Done when |
|---|---|---|---|
| 1 | Candidate 7 cut from `app/080-p0g` and Main's final backend | Aux, on Paul's word | manifest committed |
| 2 | EAS **staging** build (`app.matchslot.mobile.staging`), internal distribution, both platforms. No OTA. | Paul starts it | install links |
| 3 | Staging database at Main's final migrations, legacy door closed per Main's sequence | Main, on Paul's word | Main's postcheck PASS |
| 4 | Load starting states `booking`, `cancellation`, `account-switching` (06:00–20:00 Beirut, right before the sitting). No payment, push or photo states. | Main | loader prints "verified" |
| 5 | Confirm nobody set `EXPO_PUBLIC_PUSH` or `EXPO_PUBLIC_FEE_PAYMENTS` in the EAS project's environment variables (expo.dev → courtbook → Environment variables). The repository is checked automatically; the dashboard is not. | Paul | screenshot: neither variable listed |

**Phones:**
- Galaxy A17: Alpha `+96171990001`.
- iPhone 11: Bravo `+96171990002`.
- Charlie `+96171990003` for switching.
- Staff `+96171990009` on the website (laptop).

**Evidence:** one screenshot, or a 10-second recording, per row, named `<id>-<A17|iP>.png|mp4`, in one shared folder. Then send me the folder name; I check every file against this list.

**Severity:**
- S1 = a release blocker;
- S2 = fix before the stores;
- S3 = ship with a note.

## Session A: booking and account safety (about 50 min)

Order:
1. 0-1 to 0-4 (install and open);
2. PO-1 to PO-4 (push off);
3. B-1 to B-9 (bookings);
4. A-R1, A-R5, A-1, A-2 (switching);
5. FO-1;
6. A-3, last, on a spare account.

| ID | Phone | Do exactly this | You should see | Sev |
|---|---|---|---|---|
| PO-1 | both | Fresh install. Sign in. Book a court at a pay-at-the-club club (B-2). | **No** "Allow notifications?" question appears, at any point | S1 |
| PO-2 | both | Profile | **No** "Notifications" row (Bell and Messages still work) | S2 |
| PO-3 | A17 | Android Settings → Apps → MatchSlot Staging → Notifications | Off / never asked (Android 13+); nothing from MatchSlot in the shade during the whole sitting | S1 |
| PO-4 | iPhone | iOS Settings → MatchSlot Staging | **No** "Notifications" entry (the app never asked) | S1 |
| A-R1 | A17 + iPhone, both as Alpha | A17: pick a free time at a pay-at-club club → Reserve → airplane mode **at once** → wait 10 s → airplane off. iPhone at the same moment: Bookings, pull to refresh | **One** booking for that time on both phones; the A17 says "couldn't confirm", then shows the booking; never "nothing was booked" while it exists | S1 |
| A-R5 | A17 | Repeat A-R1, but during the 10 s: Profile → Sign out → sign in as Charlie | Charlie sees nothing of Alpha's; signing Alpha in again shows Alpha's booking | S1 |
| FO-1 | A17 | Open a club that takes the fee online (if staging has one) | "Reserve on the website" (or equivalent): **no** in-app Pay anywhere: not on the club, the booking, or a link | S1 |

**Stop at once and send me the evidence if you see:**
- two bookings for one tap;
- an amount you were not shown;
- another account's name, booking, chat or count;
- a Pay button inside the app;
- a notification permission question;
- a crash.

## Session E: remaining core regression (about 40 min)

Order:
1. G-1 to G-6 (games and chat, both phones);
2. N-1 to N-4 (Bell, in-app only: with push off there are no phone notifications, and N-2/N-3 are tapped from the **Bell**);
3. X-1, X-2 (TalkBack, VoiceOver);
4. SN-1.

| ID | Phone | Do exactly this | You should see | Sev |
|---|---|---|---|---|
| SN-1 | A17 | Settings → mobile data → network type 3G (or a weak-signal spot). Open Courts, a club page, Bookings, a game chat; send one message | A "Checked … ago" or "Couldn't refresh" line while reading; never a blank list without a message; the message sent **once** | S2 |
| RS-1 | both | Leave the app in the background for 10 min, come back on Courts | Times refresh on their own; no stale "Checked just now" | S3 |

**Release blockers in E:** G-1 to G-3, N-1 to N-3.

## After the sitting
I compare every file to the rows. Anything S1 that failed: we stop, I reproduce it locally, and we fix it before anything else. If A and E pass, core is device-accepted. Push (B), payment uncertainty (C) and photos (D) stay gated and are scheduled only after their own authorizations.
