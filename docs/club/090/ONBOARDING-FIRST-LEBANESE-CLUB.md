# Onboarding the first Lebanese club: Paul's process (0.9.0, draft 0153)

This is for the production pilot, once 0.9.0 is applied (stage s8; see `MIGRATION-SEQUENCE-090.md`). Nothing here is authorized yet. Every step is done on the **website** by Paul, signed in as a MatchSlot admin, except where a step names the club's owner.

## Before you start (outside MatchSlot)

1. Agree the pilot with the club, and confirm who its legitimate owner is: a contract or a signed letter, plus a meeting or a call.
2. Collect:
   - club name and address, with a map link;
   - contact phone;
   - courts with their names and sports;
   - opening hours and special closures;
   - booking lengths;
   - prices by court, day and time;
   - cancellation cut-off;
   - the owner's email;
   - the receptionists' emails.
3. Ask the owner and each receptionist to create a MatchSlot account with that email.

## In MatchSlot

| # | Where | What you do | What you should see |
|---|---|---|---|
| 1 | Admin → Clubs → **Add a club** | Name and URL name, then **Create club** | The club page opens. Onboarding says **"Draft: setup not started"**. The club is hidden from players. |
| 2 | Club page → Location, Contact | Town, address or map link, map point, phone | Location and contact turn ✓; the state becomes **"Incomplete"** |
| 3 | Club page → Hours, Courts, Prices | Hours and lengths, the courts, a price for every court, day and start time | Courts and prices turn ✓. If a price is missing, the panel names the exact court, day and time. |
| 4 | Club page → Booking rules | Cancellation cut-off (hours), slot grid | Cancellation turns ✓. A wrong value (for example a 45-minute grid) is refused and nothing is kept. |
| 5 | Admin → first owner (0150) | Assign the owner you confirmed in "Before you start", **with a written reason** (for example "contract signed 12 Dec, met owner in person") | The owner turns ✓. The access log records you, the time and the reason. MatchSlot never picks an owner by itself. |
| 6 | The owner (their account) → Team | Invites the receptionists; the owner confirms each one | A desk account appears ✓ |
| 7 | Club page → Onboarding | When everything required is ✓, the state reads **"Ready for MatchSlot's review"**. Write why you approve, then **Approve this club**. | **"Approved, not yet published"**. The approval (you, the time, the reason) is recorded. |
| 8 | Club page → Photos, description, facilities | Recommended, not blocking | Each turns ✓ |
| 9 | Club page → Onboarding → **Publish to players** | — | **"Published"**. Players can now find and book the club. |
| 10 | Your phone as a player | Find the club, open a free time, book, then cancel | The booking appears at the club's desk, then cancels |

**If you stop half-way:** every step is saved as you go. Come back to the same page; the panel lists exactly what is still missing.

**If a club must close temporarily:** use **Hide from players** and write the reason. Bookings already made stay valid. The state becomes "Temporarily hidden"; **Publish to players** brings it back once everything required is still in place.

**What cannot happen:**
- An incomplete club cannot be published.
- A club MatchSlot has not approved cannot take a booking, not even at its desk.
- The old "Visible to players" switch cannot skip approval.
