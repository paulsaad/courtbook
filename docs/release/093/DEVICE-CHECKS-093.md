# MatchSlot 19 Dec — one device session (Android build 4 + iPhone build 5, after the s12 update)

> **SUPERSEDED 20 Dec 2026** for current instructions by DEVICE-ACCEPTANCE-093.md (A17 short session and iPhone rows). Kept as history; see INDEX-094.md.

Only what is new or corrected. Booking, matchmaking, club and earlier accepted flows are **not** repeated.
Two phones, two accounts: **A** (player who becomes a coach) and **B** (player / client). Write ✔ or ✘ and a screenshot for ✘.

Order with Main: s12 (publish) → §0–§2 → push GO → §3 → follow-up update (Main integrates 5df9b8c5 + Aux 2e4ac00e/d091a47a,
W13, R13) → §0 again, §1 in full, §4. Main runs the website rows (photo on the website, admin readiness) in the same sitting.

## 0. Update installed (both phones)
0.1 Open the app, close it fully, open again. Profile → About this app: new Update ID, Published today, Commit = R12's first 8 characters.

## 1. Profile photo (real screening)
**Which version:** the simplified photo screens (two lines, Add photo, zoom cap) arrive with the **follow-up update**, not with s12.
- Follow-up installed (About this app shows its commit): run 1.1–1.9 as written.
- Only s12 installed: accept the rules dialog when it appears, then run 1.3 and 1.6–1.8 (real upload, refusal, offline, visibility,
  removal); skip 1.1, 1.2, 1.4 and 1.5 until the follow-up.
1.1 B, Profile → tap the avatar. See "Use a photo suitable for everyone to see." and "By adding a photo, you agree to our Photo rules."
1.2 Tap **Photo rules**: the full rules open in place. Tap again: they close.
1.3 Tap **Add photo** → choose a normal photo of yourself → drag/pinch → **Use photo**. See "Saving…", then the sheet closes and the
    new photo shows. No other message.
1.4 Open the sheet again: the two lines are gone; buttons **Change photo** / **Remove photo**.
1.5 Change photo with a heavily zoomed crop (pinch to the maximum). The saved photo is sharp at the size shown.
1.6 Change photo with an unsuitable picture (e.g. a picture of a weapon or a drawing that breaks the rules). See "This photo can't be used.
    Your current photo hasn't changed." and the previous photo stays.
1.7 Airplane mode, Change photo → choose → Use photo: an offline message; the current photo stays. Airplane mode off.
1.8 A sees B's photo where they share a game or lesson. Remove photo (confirm): B shows initials on both phones.
1.9 Repeat 1.1–1.4 on the other platform (iPhone ↔ Android).
1.10 Formats (Paul, 19 Dec, option A). On each phone, save a short **animated GIF** whose first frame is easy to
     recognise (Main's `refuse-gif.gif` works). Add photo → choose it → the crop screen shows a **still** → note
     whether it is the GIF's **first frame** → Use photo → the saved photo is that same still. Then an **iPhone camera
     photo (HEIC)** and a **PNG screenshot**: both crop and save normally. (Evidence: PHOTO-FORMATS-093.md; the
     first frame is claimed only after this passes.)

## 2. Coaching (s12)
2.1 A: Profile → Become a coach → fill and send. Main/admin approves on the website. A gets a notice (and a push, if push is on).
2.2 A: Coach workspace → Clients → add "Test client" → Link code. B: enter the code → linked.
2.3 A: Calendar → new group lesson today (capacity 2), add B. B: Profile → My lessons shows it.
2.4 A: create a second lesson overlapping the first → "This time overlaps another of your lessons."
2.5 A: open the lesson → mark B present → record a payment (cash). Money shows it; the amount paid can't exceed the price.
2.6 B: My lessons → Message the coach → send. A sees the unread mark on the lesson chat; opening it clears the mark.
2.7 A: change the lesson time → B gets "lesson update". A: cancel the lesson → B sees it cancelled.
2.8 B: Home → Find a coach → filter by sport → A is listed (photo, price, hours).

## 3. Push (only after Paul's separate push GO and `push_switch_on`)
3.1 Each phone allows notifications when asked. Settings → Notifications shows Messages, Games, Bookings, Lessons switches.
3.2 App **open**: B sends A a game chat message → in-app banner, no duplicate system notification.
3.3 App **in background**: repeat → one system notification; tap → that chat opens.
3.4 App **closed** (swiped away): repeat → notification; tap → the app opens on that chat.
3.5 Lessons: 2.7 again with B's app closed → "You have a lesson update."; tap → My lessons.
3.6 Bookings: B books and cancels a test court → booking notifications; tap → the booking.
3.7 Turn **Lessons** off on B → repeat 3.5 → no notification (the Bell still shows it).
3.8 Badge: after reading everything, the app icon badge clears (iPhone; Android launcher dot).
3.9 Sign out on B → A sends a message → B's phone gets nothing. Sign in as another account on B → still nothing for the old account.
3.10 Same platform pair reversed (each test once per platform is enough: 3.2–3.4 on both, 3.5–3.9 on one each).

## 4. Corrected defects (in the follow-up update, with Main's 5df9b8c5)
4.1 Lesson chat banner (aux/093-lesson-banner 2e4ac00e): with push on, B has a lesson chat open, A writes in it → **no
    banner** on B, the message appears in the chat. B goes back to My lessons, A writes again → a banner.
4.2 Screen reader (d091a47a): Home → with TalkBack or VoiceOver on, the Find a coach tile reads "Find a coach. Search
    coaches by sport, level, town and price".

## 5. Already proven without a device (no need to repeat)
- Coaching through the app's own calls on a real database (overlap, double tap, capacity, payments above the price,
  stale and simultaneous edits, chat unread, notices): `localdbS12Coaching` 11/11, in CI.
- Poor network, lost answers, account switch during requests, double taps: the existing journeys (poor-network,
  lost-response, recovery, account-binding suites) — unchanged code, green in CI on every candidate.
- Website ↔ app photo contract (route sentences, 640 px, consent): photo suites 187/187 against Main's route.

## Stop rules
- Anything that loses a photo, shows another person's data, or notifies a signed-out account: stop and report.
- A wrong text or layout: note it, continue.
