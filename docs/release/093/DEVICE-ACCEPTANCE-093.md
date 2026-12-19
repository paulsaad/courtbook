# Device acceptance — first closed-test store binaries (Galaxy A17, iPhone 11)

Only what is new in these binaries: the store identity, native signing, sign-in returns, the closed-test
configuration, the distribution route and permissions. Not repeated (accepted on staging builds 4/5, S12, S12.1):
booking safety, chat, coaching screens, notifications on staging, account isolation.
Answer each row **PASS** or **FAIL**. Any FAIL: send the row number and a redacted screenshot to Aux; nothing is changed
during the session. Rows marked ⓘ need Main to read a log afterwards (he posts the result on #517).
Photo rows need photo uploads on in staging (they are, since AUTH-PH1). Use a **throwaway** account where it says so.

## Galaxy A17 — install from the Play closed-testing link

| # | Mandatory | Do | Expected | PASS/FAIL |
|---|---|---|---|---|
| A1 | ✔ | Open the opt-in link signed in as yourself → Become a tester → install | Installs from Google Play | |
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
