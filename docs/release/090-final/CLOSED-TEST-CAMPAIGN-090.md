# MatchSlot 0.9.0 — Google Play closed-testing campaign (WS13)

Prepared by Aux, 16 Dec night. **This is a plan only.** Nothing has been uploaded, no tester has been invited and no external commitment has been made. Every step marked **GO** needs Paul's separate authorization.

## 0. What Google asks (Play Console, personal developer accounts created after 13 Nov 2023)
- The app must run a **closed test** with **at least 12 testers opted in for the last 14 days in a row** before Paul can apply for production access.
- Internal and open testing do not count.
- Our target is **15–20 genuine testers**: if a few uninstall or drop out, the count stays above 12.
- The 14 days count for the **package** `app.matchslot.mobile`. That is why the closed-test build uses the production package on the staging backend (Paul's approved architecture).

## 1. Before day 1 (each a GO)
1. The closed-test build from `aux/090-closedtest` is built and uploaded to the **Closed testing** track.
2. Staging has stage s9 applied and attested (Main's release steps).
3. **Main:** staging auth allows `matchslot://auth-callback`, so Google sign-in works in the closed test (#510, item 1).
4. **Main:** 2–3 demo clubs on staging with courts, prices and opening hours, so there is something to book, plus a reset procedure.
5. Play listing in place (texts and assets from `store/STORE-LISTING-090.md`). Privacy and deletion pages live.
6. A Google Group (for example `matchslot-testers@googlegroups.com`) created by Paul and added as the track's tester list.
7. A feedback form (Google Forms, free) with the questions in §5.

## 2. Recruiting 15–20 testers
**Who:**
- Android phone owners in Lebanon who really play: padel and tennis friends, club regulars;
- 2–4 club owners or managers willing to try the club side.

Family members are fine if they genuinely use the app. Google's rule is "genuine testers": no fake accounts and no tester-exchange groups.

**Message Paul can send (WhatsApp or e-mail):**
> Hi! I'm launching MatchSlot, a free app to book padel/tennis courts and find players in Lebanon. Before it goes public, Google requires a 2-week test with real users. Could you help? It takes 2 minutes to join and a few minutes a week:
> 1. Join this group with your Google account: <group link>
> 2. Open this link on your Android phone and tap "Become a tester": <opt-in link>
> 3. Install MatchSlot from the Play Store and **keep it installed for 14 days**.
> It's a test version: bookings are not real and no one is charged. Thank you!

Keep a simple list: name, Google e-mail, date joined, phone model.

## 3. Instructions for testers (no technical knowledge needed)
- **This is a test version.** Bookings, clubs and games are test data. Nobody pays anything and no club expects you.
- Create an account with your e-mail (you get a code) or Google. Use your real first name and no private details.
- **Please keep the app installed for 14 days**, even if you don't use it every day.
- To report a problem: Profile → Help, or the feedback form link. A screenshot helps a lot. To take one, press Power + Volume down.

## 4. 14-day plan
| Days | Players (all testers) | Club testers |
|---|---|---|
| 1–2 | Sign up; set your name and sports; find a club in the list and on the map | Register a club (test details); wait for MatchSlot's decision |
| 3–4 | Book a court; open My bookings; cancel one booking within the notice | After approval: add courts, prices and opening hours from the phone |
| 5–7 | Start an open game or join one; chat in the game; leave a game | Take a walk-in booking; block a court for an hour, then reopen it |
| 8–10 | Book again from a second phone or after signing out and in; check the booking is there | Change the cancellation notice; publish, hide and republish the club |
| 11–12 | Report a test message or a test club (choose "Something else"); check you get the thank-you | Add a staff member (manager or reception); check what each can and cannot do |
| 13–14 | Answer the feedback form; **day 14 only (optional):** delete your test account from Profile | Answer the feedback form |

**Rules for the period:**
- no new build in the middle unless there is a blocker;
- if a blocker appears, the fix goes out as one new build and the 14-day count is not reset;
- Main resets the demo clubs at most once a week, announced in the group.

## 5. Feedback (Google Form, 6 questions)
1. What did you try? (book / cancel / game / chat / register a club / run a club / report / delete account)
2. Did anything not work? What did you see? (with an optional screenshot upload)
3. Was anything confusing? Where?
4. Phone model and Android version
5. How likely are you to use MatchSlot when it's public? (1–5)
6. Anything else?

## 6. Classifying and fixing issues
| Class | Meaning | Action |
|---|---|---|
| **B: Blocker** | wrong booking, money or privacy shown to the wrong person, crash at start, sign-in impossible | fix at once. One new build, or an update to the `closedtest` channel once that is designed and approved. Full regression before release (jest + localdb suites + OTA negatives + Main's journeys) |
| **M: Major** | a main task fails but there is a workaround | fix in the next planned build; regression for the affected area |
| **m: Minor** | wording, layout, small glitch | backlog for 0.9.x |
| **Q: Question / idea** | not a defect | note it for after launch (no new features in 0.9.0) |

Each issue gets: tester, date, phone, class, steps, screenshot, fix commit, the test that now covers it.

## 7. Production-access readiness checklist (day 15+)
- [ ] ≥ 12 testers opted in for the last 14 consecutive days (Play Console → Closed testing → Testers)
- [ ] No open B or M issue
- [ ] Feedback summary written: what was tested, what was found, what was fixed
- [ ] Store listing, privacy, deletion and support links live; Data safety and content rating filled
- [ ] Production build prepared on the **live** backend: a separate build, never the closed-test binary (see `CLOSED-TEST-TRANSITION-090.md`)
- [ ] Paul applies for production access in Play Console, answering the questions about the test (who tested, how, what changed)
