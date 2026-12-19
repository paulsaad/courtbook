# Final device acceptance — closed-test builds (Galaxy A17 + iPhone 11)

Only what tests can't prove, or what changed since the accepted staging builds. Install: A17 from the Play closed-test
opt-in link; iPhone from TestFlight (internal). Not repeated: booking safety, cancellation, chat, coaching, notifications,
account isolation (passed on staging builds 4/5 and s12.1; the closed-test app runs the same code).

| # | Phone | Do | Expected | ✓/✗ |
|---|---|---|---|---|
| C1 | both | Open the app | Name **MatchSlot** (not Staging), MatchSlot icon; Home loads clubs | |
| C2 | A17 | Sign in with **Continue with Google** | back in the app, signed in | |
| C3 | iPhone | Sign in with **Apple** | signed in | |
| C4 | both | Sign out; **Email me a code** with a new address | the code arrives in under 2 min; new account; 18+ question | |
| C5 | both | **No notification permission prompt** at any point | none (push is off in this app) | |
| D1 | both | Photo → **animated GIF** (`refuse-gif.gif`) | crop shows a **still**; is it the **first frame**? Saved = that still | |
| D2 | iPhone | Photo → recent camera photo (**HEIC**) | upright; saves | |
| D3 | both | First **Take a photo** | camera permission asked **only now**, text "MatchSlot uses the camera only when you choose to take your profile photo." | |
| D4 | one | Deny the camera, tap Take a photo again | "Camera access is off for MatchSlot…"; Choose a photo still works | |
| D5 | both | **Change photo**, then **Remove photo** | new photo; then initials; the other phone agrees after refresh | |
| D6 | one | Profile → Help & Feedback | contact `matchslot.contact@gmail.com`; Report an app problem sends | |
| T1 | A17 | Follow `TESTER-GUIDE-093.md` §3–§5 as a new account | book + cancel at Cedars (demo), ask to join the demo game, open a coach | |

D1–D5 need photo uploads on (`photo_uploads_paused = off`) on staging. Any ✗: send it to Aux; nothing is changed during the session.
