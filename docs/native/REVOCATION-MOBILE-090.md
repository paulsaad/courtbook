# Closing and suspended staff on the phone (0.9.0): what the app does and when

Aux, 13 Dec. Paul's item 1. The authority is the server (Main's drafts). The app's job is to stop showing what the
server no longer allows, as soon as it can know.

## 1. Server side (Main), as verified from the app's own data layer

`club_powers_barred(uid)` (0140) is true while the account is closing (`deletion_requested`) or has a row in
`account_suspensions`. Every club rank check (`club_rank`, `club_rank_at_least`, `club_can`) returns no power for such an
account, so every desk read and write is refused with `forbidden`.

Journey `mobile/e2e/club090/revocation.mjs`, receptionists K (closing) and S (suspended) at Cedars, run with the app's
`serverSource` against a local database built from the reviewed drafts:

| Case | Reviewed backend 983b821b | 983b821b + one line in `my_clubs` (trial) | **Main's #461 `a8a690c7`, no local SQL** |
|---|---|---|---|
| V·0 desk opens before | pass | pass | pass |
| V·1 every read refused at once (day, customers with phones, overview, money, find, 3-second live check) | pass | pass | pass |
| V·2 a new payment refused, nothing recorded | pass | pass | pass |
| **V·3 `my_clubs` no longer lists the club** | **FAIL** (still lists Cedars) | pass | **pass** |
| V·4 payment sent before the change, answer lost: stays pending, exactly 1 ledger entry | pass | pass | pass |
| VS5 suspension lifted: club listed again, reads work | (not run) | pass | pass |
| Total | 8 / 10 | 11 / 11 | **11 / 11** |

The one line is in `docs/club/090/proposals/AUX-my-clubs-barred-on-ee395cb8.sql`
(`... where s.profile_id = auth.uid() and not club_powers_barred(auth.uid())`). Main owns the fix. The app adds no
competing authorization check: it trusts the club list.

Why V·3 matters: the app decides which club screens may exist from `my_clubs`. While the server still lists the club,
the app keeps the club open. It has no club data it can show (every read is refused, and its screens show the error
state), but it cannot close the club cleanly either. With the fix, the club disappears and everything below happens.

**Run on Main's corrected backend (13 Dec evening).**
- Backend `club/090-c7` (#461) **`a8a690c72a792ef637a18d94075e53f335f9029c`**.
- All 14 drafts, 0144 included (`DRAFT_0144=1`), are byte-equal to the manifest. The same build without the fixture gives schema `7fe3137f099901f0b74a3273b12c8dff`, equal to Main's `local_build`.
- No `AFTER_SQL`, no trial patch. Log: 11 passed, 0 failed.

## 2. What the app does once the club is no longer listed

| Requirement | Mechanism | Test |
|---|---|---|
| Open club screens close | `requireClub` renders nothing of a club that is not in the latest list; it redirects to /desk | I5, I15 |
| Loaded customer and money data removed | every cached query under the club's key is removed (not just hidden) | I11, I15, I17 |
| Back cannot reopen a stale screen | the screen under it in the stack renders through `requireClub`, which reads the current list | I15 |
| A late answer cannot repopulate | queries are keyed by account, club and rank; an answer for a removed key is dropped | I1, I2, I13 |
| Account switch keeps nothing | key includes the account; the previous account's cache is cleared at sign-out or switch | I3, I4, I6 |
| Restored access works | the next list that includes the club opens it normally, with fresh reads only | I16, VS5 |
| Unconfirmed money stays unconfirmed | a refusal or a lost answer is never shown as "recorded" or "failed"; the payment stays "not confirmed" until checked | V·4, money-pending tests |
| Demotion | reads made at the higher rank are dropped; the screen asks again at the new rank | I12 |

## 3. When the app finds out (the actual detection interval)

The app does not receive a push from the server when an account is suspended or closed. It learns at the first of these:

| Situation | When the club closes on the phone |
|---|---|
| Calendar or a booking open, app in front, online | at the next 3-second live check: about 3 s, 6 s at most (the poll after an answer). New in this successor: a refused check now triggers the club-list read (R1, R2); before, it was treated as a network error and the screen stayed until the next tap |
| Any other club screen open (customers, money, find), in front, online | at the next action or screen read (each read is refused, which triggers the club-list read), or at that screen's periodic refresh (money and marks every 60 s) |
| App in the background | at return to the front: every club read and the club list are read again at once (I17) |
| Phone offline | **not until the connection returns**. Then the club list and screens are read again (React Query refetch on reconnect, I18) |
| App closed | at next start: no club is shown until the server lists it again (I9) |

## 4. Limitations (stated plainly)

- What a receptionist already saw before the change cannot be un-seen. The server cannot erase information from a
  person's memory, a photo of the screen, or a screenshot.
- While the phone is offline, the app cannot know. Data already loaded stays on screen until the connection returns.
  It cannot be used to change anything: every write needs the server, which refuses.
- In the background, nothing is checked (no polling, by design: battery, and the app is not on screen).
- The 3-second check runs only on the calendar and the booking screen. Other club screens detect at their next read.
- The app trusts `my_clubs`. Main's club-list fix (#461) closes the club as soon as it is read again.

## 5. What Paul checks on the phones (device session 7 in FINAL-SEQUENCE-090.md)

1. Receptionist signed in on the A17, calendar open. Admin suspends the account on the website. Within a few seconds the
   calendar closes and the desk shows no club.
2. Press Back: no customer, money or booking screen comes back.
3. Repeat with the phone in airplane mode while the suspension is made: the calendar stays as it was (no updates).
   Turn airplane mode off: the desk closes within a few seconds.
4. Lift the suspension: pull to refresh on the desk; the club opens normally.
5. Closing account: same as 1, with the account set to closing.
