# Device acceptance — first closed-test store binaries (Galaxy A17, iPhone 11)

Only what is new in these binaries: the store identity, native signing, sign-in returns, the closed-test
configuration, the distribution route and permissions. Not repeated (accepted on staging builds 4/5, S12, S12.1):
booking safety, chat, coaching screens, notifications on staging, account isolation.
Answer each row **PASS** or **FAIL**. Any FAIL: send the row number and a redacted screenshot to Aux; nothing is changed
during the session. Rows marked ⓘ need Main to read a log afterwards (he posts the result on #517).
Photo rows need photo uploads on in staging (they are, since AUTH-PH1). Use a **throwaway** account where it says so.

## Galaxy A17 — install from the Play closed-testing link

**Session 20 Dec plan (WP-A14): about 30 minutes, on the build installed from Google Play internal testing (or the
closed-test link if internal testing is skipped). Rows A1–A12, A15, A16 are mandatory; A13–A14 optional.** This is not
another staging cycle: it checks only what differs in the store build (identity, staging backend from the live
package, F1 website origin, no push prompt, camera, legal links). Main checks the server side (booking rows, Sentry) the
same day.

**Stop conditions (report to #517 / Aux at once, do not continue):** the app is named "MatchSlot Staging" or shows a
"test database" row; a notification permission prompt appears; Add photo fails with a network or server error (F1);
a booking shows "Confirmed" but is not in Bookings; the app closes by itself.

| # | Mandatory | Do | Expected | PASS/FAIL |
|---|---|---|---|---|
| A1 | ✔ | Open the **internal-testing join link** (or the closed-test opt-in link) signed in as yourself → Accept / Become a tester → install | Installs from Google Play | |
| A2 | ✔ | Open the app; Play Store → MatchSlot → About this app | Name **MatchSlot** (no "Staging"), the MatchSlot icon; version 0.9.0 | |
| A3 | ✔ | Watch the first minute | **No notification permission prompt**, now or later | |
| A4 | ✔ | Profile → Sign in → **Continue with Google** | Returns to MatchSlot, signed in | |
| A5 | ✔ | Sign out → **Email me a code** with a throwaway address → enter the code | New account; 18+ question; rules | |
| A6 | ✔ | Courts → a "(test)" club → Book → a free time → **Reserve: you pay at the club** → Bookings → Cancel booking | Confirmed; listed; cancelled; the time is free again | |
| A7 | ✔ | Games → a game at a "(test)" club | Opens with players and chat | |
| A8 | ✔ | Home → Find a coach → a test coach | Profile opens; "has not shared a contact number" | |
| A9 | ✔ | Profile → photo → **Add photo** → choose a photo → crop → Use photo | Saved and shown (**this proves the app reaches the staging website**) | |
| A10 | ✔ | First **Take a photo** | Camera permission asked only now, with "MatchSlot uses the camera only when you choose to take your profile photo." | |
| A11 | ✔ | Change photo, then Remove photo | New photo; then initials | |
| A12 | ✔ | Profile → Help & Feedback | Contact `matchslot.contact@gmail.com`; **Report an app problem** sends | |
| A15 | ✔ | Profile → scroll to the bottom links → **Privacy policy**, **Terms of use**, **Deleting your account** | Each opens `matchslot.app/…` in the in-app browser, final text (no "draft") | |
| A16 | ✔ | Close MatchSlot from recent apps, open it again | Still signed in; the cancelled booking (A6) is not upcoming; photo or initials as left | |
| A17b | ✔ | (c5) Sign out → **Continue with Google** → pick the account | Back in the app signed in; **never** a black "Unmatched Route / Page could not be found" screen, even for a moment | |
| A18 | ✔ | (c5) Phone Settings → Date & time → automatic time zone off → choose **India (Kolkata)**; open a club, a booking and a game | A line "Times are Lebanon time (now HH:MM there)" with HH:MM = the clock in Lebanon right now (India is 3½ h ahead in winter), court times unchanged. Set the zone back to automatic: the line disappears | |
| A13 | optional | Choose an **animated GIF** | Crop shows a still; note whether it is the first frame | |
| A14 | optional | Deny the camera, tap Take a photo again | "Camera access is off for MatchSlot…"; Choose a photo still works | |

## iPhone 11 — install from TestFlight (internal)

| # | Mandatory | Do | Expected | PASS/FAIL |
|---|---|---|---|---|
| I1 | ✔ | TestFlight app → MatchSlot → Install | Installs | |
| I2 | ✔ | Open; TestFlight shows the version | Name **MatchSlot**, icon; 0.9.0 (build number shown) | |
| I3 | ✔ | Watch the first minute | **No notification permission prompt** | |
| I4 | ✔ | Profile → Sign in → **Continue with Google** | Returns to MatchSlot (not Safari, not MatchSlot Staging), signed in | |
| I5 | ✔ | Sign out → **Sign in with Apple** | Signed in | |
| I6 | ✔ | Courts → a "(test)" club → reserve → Bookings → cancel | As A6 | |
| I7 | ✔ | Profile → Add photo → a recent camera photo (**HEIC**) → crop → Use photo | Upright; saved and shown | |
| I8 | ✔ | First **Take a photo** | Camera permission asked only now, same text as A10 | |
| I9 | ✔ | Profile → Help & Feedback | As A12 | |
| I10 | ✔ ⓘ | With a **throwaway Apple sign-in** (a second Apple ID, or Hide My Email): Profile → Account and privacy → **Delete my account** → confirm with Apple | Deletion completes; Main confirms on the admin Deletions page that the Apple revocation is done | |
| I11 | optional | Animated GIF; PNG screenshot | Still / saves | |

**Before sending the link to 99tests:** every mandatory row PASS on the A17; the iPhone rows gate TestFlight only.

## Screenshot session (same sitting, after the mandatory rows pass)

Purpose: the store screenshots (STORE-093 §6), from the **closed-test build**, with **synthetic data only**.
Sign in as the **demo reviewer** account (`matchslot.contact+demo-reviewer@…`, password = the staging-db secret; it
owns "Cedars Sports Club (demo)" and is an approved coach). Never a tester account, never a real person's data or photo.
Before each capture: Wi-Fi and battery icons only (no notifications, no other apps), light mode, nothing cut off.

| # | Screen | Path | Notes |
|---|---|---|---|
| S1 | Courts: list or map | Courts | "(test)" and demo clubs only |
| S2 | Club day with free times and prices | Courts → Cedars Sports Club (demo) → Book | a day with free times |
| S3 | Games at your level | Games | the demo padel game visible |
| S4 | Find a coach | Home → Find a coach | |
| S5 | Coach profile | a coach (demo or "(test)") | lessons, prices, qualifications |
| S6 | My lessons / lesson chat | Profile → My lessons → a lesson → Message | demo players only |
| S7 | Coach workspace (Today or Money) | Profile → Coach workspace | |
| S8 | Profile with photo | Profile | an illustrated/consented photo, the simplified photo sheet |

**Android (Galaxy A17):** Power + Volume down; raw 1080×2340 fits Play (2–8 phone screenshots).
**iPhone 11:** Side + Volume up; raw 828×1792 is **not** an accepted App Store size: frame it with
`docs/release/090-final/store/compose_screenshots.py appstore` (1206×2622, an accepted Apple size; scaled 1.457×, ≈6 px brand-green bands, nothing drawn on or cut from the app). TestFlight needs none.
Send the raw files to Aux; Aux checks each for personal data and size before any upload.
