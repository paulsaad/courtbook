# MatchSlot 0.9.0 — device acceptance on Paul's two phones (WS14)

For when the approved update of `cand/090-c3` reaches the **staging** apps:
- Galaxy A17: build Android 4.
- iPhone 11: build iOS 5.

**Nothing here is authorized yet.** The update reaches the phones only after Paul's separate GO for staging s9, the website and OTA publication.

**What you need:**
- both phones on the latest installed staging build, connected to the internet;
- the demo **player**, demo **owner** and demo **manager** accounts from Main's staging setup;
- a second account for the cross-device steps;
- about 60–75 minutes.

**Legend:**
- **PHONE**: only you can check this, on the real phone.
- **AUTO**: already proven automatically (named suite). On the phone, just a glance.

## 1. Update installation (PHONE, both phones)
1. Open MatchSlot Staging. Close it fully (swipe it away). Open it again.
   - You should see the app start normally.
   - Profile → About shows Version **0.9.0**, Channel **staging**, Code **Update** (not "Built-in"), and a Commit line. Tell Aux the Commit value.
2. If the update did not arrive, repeat step 1 once, then tell Aux. Do not reinstall.

## 2. Sign-in and existing sessions
1. **PHONE:** if you were signed in before the update, you are still signed in. Your bookings are still under Bookings.
2. **PHONE:** sign out, then sign in again with the e-mail code. On the iPhone, also try Sign in with Apple.
3. **AUTO:** signing in as a different account never shows the first one's data (`accountIsolation`, `twoSessions`).

## 3. Player booking and cancellation (PHONE, A17 as player)
1. Courts → pick a club, in the list and then on the map. Free times are shown, with prices.
2. Book a free time. You see the price, then a ticket. The booking is under Bookings.
3. Cancel it (within the notice). The time becomes free again on the club's page.
4. Tap Book twice quickly on another time. **Exactly one** booking is made.
   - AUTO: `reserve`, `singleFlight`, plus Main's booking suites.
5. Turn on airplane mode and try to book. You see a clear "No connection" message, not a ticket. Turn airplane mode off.

## 4. Club registration (PHONE, iPhone as a new account)
1. Sign out. First screen → **Club Owner** → create an account. You are a player: no Club workspace in Profile.
   - AUTO: `localdb0150App` "account, application and club ownership stay distinct".
2. Register a club with **test** details. Fill all three parts.
   - The **declaration** box must be ticked to send.
   - Change the address afterwards: the box unticks. Tick it again.
3. Save the draft, close the app, open it again. The draft is still there (Profile → Club applications).
4. **Two phones:** open the same draft on the A17 (same account). Change the name there and save. Save on the iPhone: it says the application changed on another device and shows the new version.
5. Send it. Ask Main or MatchSlot admin to **reject** it with a reason: you see "Not approved" and the reason. No club appears.
6. Send a second one. After **approval**, "Set up your club" opens exactly that club in Club workspace.
7. Register once more as "I manage it with the owner's agreement". On approval, the text says the verified owner owns it and you are its manager.

## 5. Owner and manager permissions (PHONE, both phones)
1. **Owner (A17):** in Club workspace → Settings, you see Courts, Prices, Hours, Club information, Team and **Publish/Hide**.
2. **Manager (iPhone):** the same set-up screens, but **no** Publish/Hide. If you try to hide, it is refused.
3. **Reception** (Main's demo reception account): calendar, walk-ins and bookings only. No set-up changes go through.
   - AUTO: `localdb0150App` "WS4: manager and reception limits".

## 6. Club management and publishing (PHONE, owner)
1. Add a court, set a price, change the hours, then block a court for an hour and reopen it.
2. Club information:
   - cancellation notice: try **169** and see the message "between 0 and 168 hours (7 days)"; set **24** and save;
   - contact phone and e-mail;
   - move the map point.
3. Setup checklist shows everything done → **Publish**. Hide (a reason is required) → Publish again.
4. As the player (A17), the club appears, disappears and reappears in the list.

## 7. Reports and account deletion (PHONE)
1. As the player, open a club → **Info** tab → **Report this club** → choose a reason → Send. You see "Report sent".
   - As the club's own owner, the Report row is not there.
2. **Delete a test account** (create a throwaway player first): Profile → Delete my account → confirm.
   - You are signed out, and the account cannot sign in again.
   - On the iPhone, do one throwaway account made with **Sign in with Apple**.
3. As a **sole owner** of a test club: Delete my account → it says MatchSlot must hand the club over first. You can no longer use the club workspace.
   - AUTO: `localdbStaffDeletion` (14 tests, including the races).

## 8. Cross-device synchronisation (PHONE, same account on both phones)
1. Book on the A17. Within a few seconds (or after pull-to-refresh), it is under Bookings on the iPhone.
2. Cancel on the iPhone. It disappears on the A17.
3. Send a chat message in a game from one phone. It appears on the other, and the unread count clears once read.

## 9. Store screenshots (PHONE)
Follow `store/STORE-LISTING-090.md` §3. Shots 2–8 can be taken now. Shot 1 (Home) waits for the closed-test build.

## Already done automatically (no phone needed)
- Mobile: all suites on `cand/090-c3`, 274 suites. Local-database suites on Main's final 0150–0153: permissions 286, replay, declaration, handovers, booking policy, reports.
- OTA negative controls: 25/25 (database stage, native fingerprint, app identity, push/photos/payments).
- Release contract (release-verify PASS) and native fingerprints equal to the installed builds' (staging `8bc51445`, pilot `76f56534`).
- Planted-fault proofs: 10/10 caught (one stale fault expression repaired first).
