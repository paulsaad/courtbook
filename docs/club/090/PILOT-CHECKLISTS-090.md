# Pilot checklists (WS22, Main, 14 Dec)

These are short, practical lists for running a few North Lebanon pilot clubs. They add nothing new: every step uses a function that exists and is tested in 0.9.0.
- **The rules and proofs** behind each step are in `PILOT-OPERATIONS-RUNBOOK-090.md`.
- **The onboarding detail** is in `ONBOARDING-FIRST-LEBANESE-CLUB.md`.
- **Nothing here is authorized yet.** It applies once 0.9.0 is on live. No real club or account was created for this document.

**Who does what:**
- **Club** = the club's owner or manager, in the MatchSlot workspace (website `/staff/<club>`, or the app's club workspace).
- **MatchSlot** = Paul as the platform admin, on the website `/admin`.
- **Website only** = cannot be done from the app yet (see `CLUB-MANAGEMENT-PARITY-090.md`).

## 1. Adding a real pilot club

| # | Step | Who |
|---|---|---|
| 1 | Get from the club, in writing: legal name, address, map point, phone, opening hours, courts (name, sport, surface), prices per court, day and time, the cancellation cut-off they want (default 6 h), the owner's email | MatchSlot |
| 2 | Create the club in `/admin/clubs`. It starts **hidden** and **cannot take bookings**, not even at the desk | MatchSlot |
| 3 | Enter courts, hours, slot length and booking lengths, prices for **every** court, day and start time (the page names anything missing), address and map point, time zone `Asia/Beirut` | MatchSlot (set-up; each step logged) |
| 4 | Upload the club's logo and photos (only pictures the club owns or gave written permission for) | MatchSlot or Club, **website only** |
| 5 | Assign the first owner with a written reason (the owner must already have signed in once with that email) | MatchSlot |
| 6 | The owner invites the staff: managers and receptionists. Invitations expire after 72 h; the owner confirms each accepted one | Club |
| 7 | Approve the club (`admin_approve_club`). It is still hidden | MatchSlot |

## 2. Opening the club for bookings

| # | Step | Who |
|---|---|---|
| 1 | Check by hand: address and map point, time zone, slot grid = the club's real lengths, cut-off, prices on 3 sample times | MatchSlot + Club |
| 2 | One receptionist opens their drawer with the real float, as a rehearsal, and closes it again | Club |
| 3 | Publish the club with a reason (`admin_set_club_published`). Players can now see and book it | MatchSlot |
| 4 | Tell the club: bookings arrive confirmed; players pay at the club; free cancellation up to the cut-off | MatchSlot |

## 3. Verifying its first booking

| # | Check | Expected |
|---|---|---|
| 1 | A test player books one free slot from a phone | "Reserve: you pay at the club"; confirmed at once; ticket shows the right club, court, time and price |
| 2 | The booking appears on the club's calendar (website and app) | same court and time; marked "app" |
| 3 | The receptionist marks the player arrived, records the payment (cash or card) | money page: paid, nothing owed |
| 4 | The test player cancels a second test booking before the cut-off | slot free again on the calendar; nothing owed |
| 5 | Remove the test bookings' guest details if a real phone was used | Club (website only), or MatchSlot |

## 4. Reconciling its first day

| # | Step | Who |
|---|---|---|
| 1 | Each receptionist closes their own drawer with a **blind count**. A difference needs a note | Club |
| 2 | Owner or manager checks the Money page: every drawer closed, no unexplained difference | Club |
| 3 | Any drawer left open by someone who has gone home: the owner closes it with the count (logged) | Club owner, **website only** |
| 4 | Corrections (waiver, adjustment, refund handed back) are new entries with a reason; nothing is ever edited | Club owner, **website only** |
| 5 | Compare the day report (Reports) with the club's own sheet | equal |
| 6 | Paul: `notices_health` read-only check | 0 lost, 0 failed |

## 5. Temporarily pausing bookings

| Situation | What to do | Who |
|---|---|---|
| One court out of order for hours or days | Block that court for the period. A block cannot cover existing bookings: cancel those as "the club's choice" (nothing owed) or propose a new time, then block | Club (app or website) |
| The whole club closed for a day (holiday, event) | Hours & closures → a dated closure for that day. The dry run lists the bookings left outside; deal with them first | Club manager or owner |
| The club must disappear from the app (dispute, safety) | Hide the club with a reason (`admin_set_club_published(false, …)`). Existing bookings stay valid; tell their players | MatchSlot |

## 6. Handling an application outage

1. The desk switches to **paper**: name, phone, court, start and end time, amount, cash or card.
2. Paul checks Vercel and Supabase status pages. Do not restore anything over live.
3. If it lasts more than 30 minutes, Paul tells the clubs. Players are told by the club.
4. When service returns, the desk enters the paper bookings first, then the payments. Payments carry the time they are entered.
5. Paul writes a short note: start, end, cause if known, what was entered afterwards.

## 7. Handling an incorrect booking

| Case | What to do | Who |
|---|---|---|
| Wrong court or time, entered by the desk | Move the booking (the new price is shown before confirming) or shorten it | Club (app; move also on the website) |
| Booking made for the wrong person | Cancel as the club and rebook | Club |
| Two people say they booked the same court | The database makes a true double booking impossible. Open both bookings' history: different court or different time. If two really overlap, stop using that court, keep both, report to Main as **P1** with both booking ids | Club → Paul → Main |
| Wrong amount charged | Owner records a refund or adjustment with a reason. Never edit the booking | Club owner, **website only** |

## 8. Handling a customer complaint

1. Listen; write down the booking (date, court, phone). Open it in the club's booking search.
2. Read its history: who booked, moved, cancelled, marked arrived, and when.
3. Apply the booking's own cancellation cut-off (shown on the booking).
4. If a gesture is right, the owner may waive or refund with a reason.
5. If the complaint is about MatchSlot itself (app, payment wording, privacy), forward it to Paul.
6. If it is about another player in a game chat, use **Report** in the app or website. Paul reviews reports in `/admin/reports`.

## 9. Reporting a security incident

**Examples:**
- someone sees another club's data;
- a customer's phone number appears where it should not;
- a staff member who left still has access;
- a strange account or message.

1. **Stop.** Do not share screenshots with customer data in chats.
2. Write down the page address, the time and what was seen.
3. Tell Paul immediately: this is **P1**.
4. Removing a staff member takes effect at once. The owner does it on the Team page; the owner also closes that person's drawer.
5. Paul reports to Main the same day. Main checks the access log (`club_access_log`) and the desk history.
6. **Accepted limitation:** an app that is offline, or a request already being sent when access is removed, can complete. Everything after that is refused online.
