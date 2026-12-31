# MatchSlot 0.8.0 device acceptance (Galaxy A17 + iPhone 11): three levels (K43; 7 Dec 2026, Aux)

**Prerequisites for every level:**
- the 0.8.0 **staging** build installed on both phones;
- Main's 0123–0126 on staging;
- two staging test accounts **A** and **B**;
- the synthetic Batroun club with at least 2 courts;
- one game posted by A.

The tests are grouped so the same data is reused: one booking and one game per session, deleted only at the end.

**Severity:**
- **S1** blocks release (money, booking safety, privacy, a crash);
- **S2** must be fixed before the store;
- **S3** can ship with a note.

**Evidence:** a screenshot, or a 10-second screen recording for timing and keyboard cases, named `<level>-<id>-<phone>.png`.

## Level 1: critical smoke (about 25 minutes per phone)

| ID | Steps | Expected | Evidence | Sev |
|---|---|---|---|---|
| L1-1 | Install, open | MatchSlot splash, then Home with no crash; the STAGING mark is in the header and covers nothing | screenshot of Home | S1 |
| L1-2 | Sign in as A (email code) | Home shows A's name; the Bell and Messages icons are in the header row | screenshot | S1 |
| L1-3 | Courts → Batroun → a free time → Reserve | the panel shows date, start–end, duration, court, price, "pay at the club"; the booking opens and shows **once** in Bookings | screenshots of the panel and Bookings | S1 |
| L1-4 | On the same phone, try to reserve the same court and time again | refused ("no longer free"); no second booking | screenshot | S1 |
| L1-5 | Open the booking → Cancel → Yes, cancel | status Cancelled; the time is free again in Courts | screenshot | S1 |
| L1-6 | Book again; Games → Post a game from that booking (2 players) | the game appears in Find a game for B | screenshot from B | S1 |
| L1-7 | As B: Join; as A: open the chat and send "hi" | B sees "hi" once; the Messages badge on B's Home = 1 and the Bell is unchanged | screenshots | S1 |
| L1-8 | As B: tap the Messages badge → chat | the chat opens directly; the badge clears after the message is seen | recording | S2 |
| L1-9 | Profile → Sign out → sign in as B on A's phone | **nothing of A's** shows: bookings, chat, counts, profile | screenshots of Bookings and Messages | S1 |
| L1-10 | Allow notifications when asked (after a booking); A sends a message while B's app is closed | one push "You have a new message."; tapping it opens **that chat** | recording | S1 (if push is configured) |

## Level 2: full release acceptance (grouped by session)

**Session A: booking and payments wording (A's account)**
- A1: a desk club shows "Pay $30 at the club · free cancellation until …".
- A2: a booking inside the cutoff shows "Cancel booking" with the late-cancellation text ("Less than N h before start. Please tell the club") and "Call club" beside it. (Corrected 12 Dec, WS3: "Call club" only was wrong; cancellation is allowed until the start.)
- A3: changing the date while times load never books the old day.
- A4: largest system font: the panel stays usable and Reserve stays visible.

All S2, except A3, which is S1.

**Session G: games**
- G1: approval game: B asks, A sees the request at the top of the game page and accepts.
- G2: A makes the game private: it leaves Find a game for others.
- G3: the club cancels A's court from the staff calendar: the game shows "court booking cancelled", joins pause, and the organiser gets choices. Link another booking: joining resumes.
- G4: report the game (link at the end of the details) as B: "Report sent".
- G5: block A from a message as B: A's messages are hidden; unblock in Profile → Blocked players.

**Session C: chat**
- C1: keyboard opens: the newest message stays visible above the composer (A17: **edge-to-edge**; iPhone: home indicator).
- C2: scroll up to older messages, then open the keyboard: the list does **not** jump.
- C3: tap a message: actions open (no long press needed).
- C4: airplane mode, then send: "failed"; tap to resend after reconnect: one message.
- C5: 50+ messages: scrolling to the top loads older ones.

**Session N: notifications and counts**
- N1: the Bell and Messages counts are independent: reading chat leaves the Bell unchanged, and the reverse.
- N2: a notice is marked read only after it is shown on screen. Open Activity and close it at once: it stays unread.
- N3: the app icon badge matches Bell + Messages (One UI and iOS).
- N4: Profile → Notifications: turn Messages off; a new message gives no push but still shows in the app.
- N5: deny the permission in the phone's settings: the Notifications screen says so and offers "Open settings".

**Session P: push taps** (only once push is configured on staging)

For each, cold start (app killed), warm start (in the background) and in the foreground:
- a chat message opens **the chat**;
- a join request opens **the game**;
- a booking change opens **the booking**;
- a push for another account (sign out, then tap an old notification) opens **Home**, with nothing shown.

**Session S: small screens and safe areas** (A17 and iPhone 11)
- Tab pages: content never scrolls under the clock (Android).
- Modals fit the screen.
- Long club names wrap.
- Prices of $1,000 or more fit.

**Session X: accessibility**
- TalkBack and VoiceOver on Home, Courts, the club panel, game and chat: every control has a name.
- Time tiles say "selected" or "not free".
- A dialog's focus lands on its title.

**Session D: account deletion** (a spare account only, never a real one)
- Delete account: "Deleting…", then signed out.
- Sign in again with the same email: a fresh account.
- **Apple:** S1–S9 from `docs/m5/apple-sign-in.md`.

## Level 3: stress and edge cases

| ID | Scenario | Expected | Sev |
|---|---|---|---|
| L3-1 | Reserve with the network cut right after the tap (airplane mode), then reconnect and open Bookings | exactly one booking or none; never two; the screen says "couldn't confirm" until checked | S1 |
| L3-2 | Kill the app on the payment-free reservation panel, then reopen | no phantom hold; the pending banner (if any) resolves from the server | S1 |
| L3-3 | Switch A → B while A's Courts and Bookings are loading | B never sees A's data, even briefly | S1 |
| L3-4 | Background the app for 30 minutes, then return | counts and lists refresh; nothing is marked read without being shown | S2 |
| L3-5 | Two phones: A and B tap Join on the last place at the same moment | one gets it; the other sees "just filled up" | S1 |
| L3-6 | Lock the phone with Activity open | nothing is marked read while locked | S2 |
| L3-7 | Chat during a weak signal (walk away from Wi-Fi) | no duplicates; failed messages can be resent | S2 |
| L3-8 | Push arrives while the same chat is open | no tray notification for that chat; the message appears | S3 |
| L3-9 | Photo picker (uploads still off on staging unless authorized): measure the time from tap to preview on the iPhone 11 | record the seconds; compare with the A17 | S3 (evidence for F25) |

**Reporting:**
- One line per failed ID: phone, ID, what was seen, evidence file.
- Everything not listed is assumed passed.
