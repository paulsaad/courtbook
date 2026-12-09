# Onboarding a club (pilot): form, data templates, rehearsal

**Status.** Prepared and rehearsed **locally only** (7 Dec). No real club has been contacted or onboarded.

## 1. What to collect from the club (one visit or call)

Every item maps to a field in the admin club page (Admin → Clubs → the club). Items marked ✓ are on the readiness checklist: **the club cannot be published until all of them are done**, and the database refuses it too.

| # | Item | Example | Where it goes |
|---|---|---|---|
| 1 ✓ | Club name, as players know it | Batroun Padel Club | Club (admin) → Name |
| 2 | Short web name | `batroun-padel` | Fixed at creation; it appears in links |
| 3 ✓ | Governorate, district, town | North Lebanon, Batroun, Batroun | Location |
| 4 ✓ | Exact map point of the entrance | Paste the long Google Maps link: the numbers fill in | Location → Map link, Latitude, Longitude |
| 5 ✓ | Contact phone for players | +961 6 740 740 | Contact |
| 6 | Contact email (optional) | desk@club.example | Contact |
| 7 ✓ | Opening and closing time (one pair for all days) | 08:00–23:00 | Hours and booking rules |
| 8 | Booking grid, shortest and longest booking | 30 min grid; 60–120 min | Hours and booking rules |
| 9 | Cancellation cutoff (hours before start) | 6 | Hours and booking rules. A later change never makes an existing booking's cutoff later (#323) |
| 10 ✓ | Courts: name and sport (surface optional) | Padel 1 (padel, artificial grass) | Courts |
| 11 ✓ | Price per hour; peak times and days if any | $28; 18:00–23:00 weekdays $35 | Prices → Quick set-up. The checklist proves every court, day and start time has exactly one price |
| 12 ✓ | Desk staff: one email each (they sign in with it) | desk@club.example | Staff (admin) → Add. The person must have signed in to MatchSlot once |
| 13 ✓ | How players pay | At the club's desk (pilot) | Club (admin) → Payment. Online fees wait for Whish |
| 14 | Facilities (parking, showers, lights …) | yes / no each | Club page details |
| 15 | Photos (cover) | 1–5 photos | Club media (admin). Player photo uploads stay off |

## 2. Data templates (`templates/`)

| File | Contents |
|---|---|
| `club.csv` | Items 1–9 and 13 |
| `courts.csv` | One court per row |
| `prices.csv` | Base price and peak rows |
| `staff.csv` | Desk staff emails |

**How they are used.** They are filled with the club, checked, then typed into the admin page. There is **no bulk import**: the readiness checklist and the database checks apply to every field as it is entered. A bulk import would need its own review.

## 3. Order of work in the admin page (rehearsed)

1. Admin → Clubs → **Add a club**: name and web name. The club is created hidden.
2. **Hours and booking rules** → Save.
3. **Location**: governorate, district, town, map link (or latitude and longitude) → Save.
4. **Courts**: Add court, once per court.
5. **Prices** → Quick set-up: one price for all opening hours, plus peaks → Save.
6. **Contact** → Save contact.
7. **Staff (admin)**: add each desk email.
8. **Ready for players?** Every line is ticked → **Publish to players**.
9. **Check as a visitor**, on a phone: the club page shows free times with prices.
10. **One test booking**, by a MatchSlot staff member as a player. Then the desk checks it on its calendar and cancels it.

## 4. Local rehearsal (evidence)

`supabase/tests/web_e2e/club_onboarding.mjs` runs steps 1–10 in Chrome against the real website and database. Every step checks the database.

| Step | What it checks |
|---|---|
| O1 | Created hidden. Publish is disabled until the checklist is complete, and the database refuses publishing too (`club_not_ready`) |
| O2–O7 | Hours, location and map point, two courts, one price for every court/day/start, contact, desk account. Each one saved |
| O8 | The checklist is complete; Publish makes the club visible |
| O9 | A visitor on a phone-size screen sees the club with free times |
| O10 | A player books a time; it is confirmed, to be paid at the desk |
| O11 | The new desk account sees that booking on its calendar |

Result on 7 Dec: **11/11 passed. No defect found.**

Two notes for whoever onboards (no change proposed):
- In Location, the town list loads when the Town box is first opened.
- A desk email can be added only after that person has signed in to MatchSlot once.

## 5. Not done (needs Paul)

- Choosing and contacting a pilot club.
- Agreeing prices and the cancellation cutoff with it.
- Its staff signing in.
- Publishing.
