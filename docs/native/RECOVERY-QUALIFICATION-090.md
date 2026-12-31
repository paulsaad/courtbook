# 0.9.0 booking recovery: lost answer, exactly once (Aux, 13 Dec)

The physical "interrupted reservation" sitting of 12 Dec (rows 8.1–8.2) was **inconclusive**. A booking resulted, but nothing
showed that the server's answer was actually lost. Timing airplane mode by hand cannot make that happen reliably. The proof
is therefore automated and deterministic. The phone sitting checks what Paul can see.

## 1. Automated proof (deterministic)

`mobile/e2e/journeys/lost-response.journey.tsx`. It runs the app's own reservation store and its real calls against the
real local database at the 0.9.0 stage (`090s8`). The "network" lets the request reach the database or not, and always hides
the answer. **Every verdict is read from the database's own rows**: bookings by player and by the attempt's token.

| Case | What happens | Required result (database) | Result |
|---|---|---|---|
| L1 | Server commits, answer lost, app open | App shows "We couldn't confirm your booking yet", **not** booked; then finds it: booked | 1 row, the attempt's token | PASS |
| L2 | Server does not commit, answer lost | "No booking found yet. Making sure…" before 30 s; then "didn't go through"; retry sends the **same** token | 0 rows, then exactly 1 | PASS |
| L3 | App killed during the reservation (it committed) | Restart reads the saved attempt and finds the booking | 1 row | PASS |
| L4 | App restarted; the old request commits late | An early "not found" is not believed; the late booking is found | 1 row | PASS |
| L5 | Network down during the check, then back | No verdict while offline (never "didn't go through" from silence); booked when back | 1 row | PASS |
| L6 | Price raised from $30 to $40 after the commit | Booked at the accepted **$30**; a replay returns the same booking at $30 | 1 row at $30 | PASS |
| L7 | Quote stale before it reached the server (expired quote) | "The price changed", nothing booked | 0 rows | PASS |
| L8 | Another player takes the slot during recovery | Not booked; the retry is refused | Player 0 rows; slot exactly 1 (the other player's) | PASS |
| L9 | Account switch while the attempt is pending | B never sees or resolves A's attempt; B can book its own; A's is resolved when A returns | A 1, B 1 (B's own slot) | PASS |
| L10 | Reserve tapped 5 more times during recovery | Blocked in the app (nothing more sent); 6 concurrent replays at the server | Exactly 1 row | PASS |

Hold expiry for an online-payment booking during recovery ("ended") is covered in `e2e/payments-db/recovery.journey.tsx`.
Online payment is off for the pilot.

**Controls** (`e2e/journeys/lost-response-run.sh`). Each one breaks one rule of `lib/pendingReservation.ts` in place, runs the
journey, and restores the file (checked by hash):

| Control | Broken rule | Must fail | Result |
|---|---|---|---|
| C1 | "Not found" believed before the quiet time | L2, L4 | CAUGHT |
| C2 | A retry sends a new token | L2 | CAUGHT |
| C3 | A second Reserve allowed while one is open (both layers removed) | L10 | CAUGHT |

One finding while building C3: removing only the submit check is **not** enough to send a second reservation. The
saved-attempt write also refuses another attempt while one is stored. That is defense in depth, not a gap.

Run: `bash e2e/journeys/lost-response-run.sh` from `mobile/`. Result on 13 Dec: **10 of 10 (3 fresh runs), 3 controls caught**.

## 2. What the app may say (and never says)

- After a tap with no answer: "We couldn't confirm your booking yet. We'll check as soon as you're back online." **Never**
  "booked" just because the request was sent.
- While checking: "Checking whether your booking went through…"
- Not found too early: "No booking found yet. Making sure. We'll check again in a few seconds."
- Truly absent (only after 30 s): "Your booking didn't go through. Nothing was reserved. You can try again."
- Any other Reserve while one is open: "Your earlier booking isn't confirmed yet. Nothing else can be reserved until we know."

## 3. Phone procedure for Paul (0.9.0 staging builds; about 15 minutes; no technical tools)

You need one phone, one test player account on staging, and a club that takes payment at the club. Use a day at least 2 days
ahead. Write down the court and time you pick in each step.

| Step | Do | Must see | Fail if |
|---|---|---|---|
| R1 | Turn on airplane mode. Open Courts, pick a free time, tap **Reserve** | "You're offline, so nothing was sent." | Any booking appears later in My bookings for that time |
| R2 | Airplane mode off. Pick a free time, tap **Reserve**, and **within one second** swipe the app away (close it from the app switcher). Wait 10 s, open the app | Either the booking (confirmed) or "We couldn't confirm your booking yet…" / "Checking…", which turns into the booking or "didn't go through" within about a minute | The app says "booked" and My bookings does not show it, **or** My bookings shows that time twice |
| R3 | After R2 settles, open **My bookings** | That time appears **once** or not at all, matching what the app said | Twice, or the app said booked and it is missing |
| R4 | If R2 said "didn't go through", tap Reserve again on the same time | Booked once | Two bookings for that time |
| R5 | Pick a time and tap **Reserve** three times quickly | One booking | Two |
| R6 | During R2's "We couldn't confirm…" message, try to reserve a different time | "Your earlier booking isn't confirmed yet…" | A second reservation is sent |

Then Main checks (read-only) that the account has exactly one booking per attempt token for those times. Until Main
reports, the database column stays **DB PENDING**. No fixture is loaded without separate authorization.
