# MatchSlot 0.9.0: physical-device acceptance and fixture plan (Aux, 11 Dec)

Items 4 and 11 of Paul's 11 Dec review. This supersedes §D of `PILOT-090-NATIVE.md`.

**Nothing in this plan has been run on a phone.** Every row below is open. It needs three things first:
- a 0.9.0 binary;
- staging at stage s7;
- the club fixture set described in §2.

None of the three exists today, and each needs Paul's authorization. The installed 0.8.0 builds (Android #21, iOS #23)
cannot run club mode. They must not receive 0.9.0 by OTA: see `REVIEW-PACKAGE-407-408-PILOT.md` §6.

## 1. What the existing fixtures cover, and what they do not

| Fixture | What it has | Usable for 0.9.0 club mode? |
|---|---|---|
| `dfx-080-c9.1`<br>(`fx/080-device-fixtures-c9` `2af15931`; Main's rehearsal 117/117) | 5 accounts: alpha, bravo, charlie, staff, admin `@courtbook.test`.<br>2 clubs: Device Desk Club (at desk) and Device Fee Club (fee online, refused while payments are off).<br>Player scenarios: booking, cancellation, refund, payment, uncertain payment, same payment, game creation, join requests, matchmaking, chat, notifications, photos, account switching.<br>Requires staging 0135. | **Player regressions only** (§3, group P).<br>It has one staff account, no owner/manager/receptionist split, no second club with its own staff, and no ledger entries. |
| `club090` local seed<br>(`supabase/tests/club090/fixture.sql`) | Cedars (busy, 7 courts) and Tripoli (2 courts).<br>Owner a001, manager a002 (also Tripoli owner), receptionist a003, Tripoli receptionist a004, admin a005, player a006.<br>30 days of desk money.<br>Local disposable database only. | It has the shape needed. It is **not** a staging fixture: it inserts `auth.users` and staff rows directly, which the staging fixture workflow forbids. |

**Proposal: a new fixture set `dfx-090-club.1`.** Main writes it, Aux checks it, Paul authorizes loading it.
- It follows the `dfx-080-c9.1` rules:
  - accounts are created by Supabase Auth;
  - no admin role;
  - no real phones or emails;
  - fixture-only clubs marked `is_demo false`;
  - push off;
  - payments simulated;
  - the same retire and remove proofs.
- Its content mirrors the club090 seed:
  - two fixture clubs, **Fixture Cedars** and **Fixture Tripoli**;
  - staff roles assigned **by the fixture script inside the fixture clubs only**.

  These are synthetic test assignments. They are not owner assignments for real clubs. Real owner assignments are neither
  required nor assumed for this qualification.
- It needs staging at s7 (0153 included).

Until `dfx-090-club.1` is reviewed and loaded, the club rows in §3 cannot start.

### 1.1 Fixture accounts and their roles (proposed `dfx-090-club.1`)

| Key | Account (proposed) | Roles |
|---|---|---|
| O | `club.owner@courtbook.test` | owner of Fixture Cedars |
| M | `club.manager@courtbook.test` | manager of Fixture Cedars; owner of Fixture Tripoli (exercises club selection) |
| R | `club.reception@courtbook.test` | receptionist of Fixture Cedars |
| R2 | `club.reception2@courtbook.test` | receptionist of Fixture Tripoli |
| P | `club.player@courtbook.test` | player, no staff role, phone `+96170100006` (synthetic number in a reserved test range, to be confirmed by Main) |
| X | `club.revoked@courtbook.test` | receptionist of Fixture Cedars at load; removed during test C7 |

### 1.2 Starting bookings and money (proposed; times relative to the session day, club time Asia/Beirut)

| Key | Club / court | Time | Customer | Booking state | Money state at load |
|---|---|---|---|---|---|
| B1 | Cedars Padel 1 | now−30 min → now+30 min | walk-in "Sami Test", `03 111 001` | confirmed, not arrived | price $36, nothing collected |
| B2 | Cedars Padel 2 | now+60 → now+150 | P (app player) | confirmed | price $54, $20 collected by card (entry E1) |
| B3 | Cedars Tennis 1 | now+120 → now+180 | walk-in "Rania Test", `+961 3 111 002` | confirmed | $36, paid in full in cash (E2) |
| B4 | Cedars Padel 3 | yesterday 18:00–19:00 | walk-in "Karim Test" | ended, arrived | $36 cash (E3) + $36 cash (E4, a mistaken double charge to be voided) |
| B5 | Cedars Squash | now+240 → now+300 | walk-in "Late Test" | confirmed | nothing collected |
| B6 | Tripoli Tennis 1 | now+60 → now+120 | walk-in "Tripoli Test" | confirmed | nothing collected |
| D1 | Cedars cash drawer | — | — | open | opening float $50, no closing count |

## 2. Preconditions for any club session (all need Paul's authorization)

| # | Precondition | Owner | Status |
|---|---|---|---|
| D-1 | Staging promoted to s7 through Main's reviewed release order (#419 stage record first) | Main, then Paul | open |
| D-2 | 0.9.0 staging binaries built from the frozen candidate (`cand/090-app-p1`, at the head reviewed for the freeze) | Aux prepares, Paul authorizes the EAS build | open |
| D-3 | `dfx-090-club.1` reviewed (rehearsal + negative controls as for c9.1) and loaded | Main writes, Aux checks, Paul authorizes | open, not written |
| D-4 | `dfx-080-c9.1` loaded for the player regressions (after S1) | Main, Paul | open (#394 held) |
| D-5 | Both phones on the staging build, signed out of any real account | Paul | — |

## 3. Test list

**Who runs it.** Paul runs every row, on the Galaxy A17 (Android) and the iPhone 11 (iOS). A row passes only when
**both** phones pass. A timeout or a skipped step is not a pass.

**What to record.** Write the result in the "A17" and "iPhone" columns of the session sheet. For money rows, also record
the amounts the website's club report shows afterwards; the phone never computes totals.

### Group F: financial (before commercial launch: required)

| ID | Start: account / club | Start: booking + money | Steps | Expected |
|---|---|---|---|---|
| F1 | R / Cedars | B1, nothing collected | Calendar → B1 → Money screen → collect $36 cash | Booking shows "paid". Entry with "recorded by you". Drawer expected cash +$36 on the website |
| F2 | R / Cedars | B2, $20 card | Collect $10 cash (part payment) | "part paid · owes $24". Two entries listed newest first |
| F3 | R / Cedars | B4, double charge E4 | Payment history → E4 → Void → reason "charged twice" | E4 shows "voided"; a new void entry −$36 with the reason. The total comes from the server |
| F4 | R / Cedars | F3 done | Try to void E4 again | Refused. Nothing changes |
| F5 | R / Cedars | B3 | Airplane mode at the moment of "Collect"; reconnect | No second entry. The app shows "payment not read" or the confirmed state after re-reading; it never repeats the collection by itself |
| F6 | R / Cedars | D1 | Close the drawer: blind count $120 | The count is entered without seeing the expected amount. The difference appears only after submitting, from the server |
| F7 | M / Cedars | after F6 | Reports → This week (Monday–Sunday, club time) | The totals match the website's report for the same week exactly |
| F8 | R / Cedars | any | Look for refund, waiver or adjustment actions | Not present on mobile (website only, per decision) |

### Group S: roles, privacy, isolation (required)

| ID | Start | Steps | Expected |
|---|---|---|---|
| C1 | R / Cedars | Settings | Setup checklist read-only. No "Open club setup on the website" button (managers and owners only) |
| C2 | M / Cedars | Settings → Open club setup on the website | Opens `…/staff/<slug>/setup` on the staging site. Editing happens there |
| C3 | M | Switch club → Tripoli | Only Tripoli's bookings, customers and money. Nothing from Cedars remains on screen |
| C4 | R2 / Tripoli | Find "Sami" (a Cedars walk-in) | No result |
| C5 | P (player) | Open the app | Player mode only. No desk entry |
| C6 | R / Cedars | B2 (app player) | The customer's name and phone are shown so reception can identify them, under the club-privacy rule. No email, no other clubs' history |
| C7 | X / Cedars, signed in | Main removes X's role (fixture script step), then X pulls to refresh | The desk closes and a clear message is shown. No cached club data stays readable |
| C8 | R, then sign out, then sign in as P | — | No desk data from R is visible to P (account switch clears walk-ins and caches) |

### Group B: bookings (required)

| ID | Start | Steps | Expected |
|---|---|---|---|
| K1 | R / Cedars | New booking, walk-in, Padel 4, next free hour | Booked. It appears in the calendar list under "Next" |
| K2 | R / Cedars | B5: shorten 60 → 30 min | Saved. Price per the server. The freed slot shows as free |
| K3 | R / Cedars | B5: reschedule to a time booked by someone else | Refused (`court_rebooked` or overlap). B5 unchanged |
| K4 | R / Cedars | B1: mark arrived late | "arrived" with a late flag. The list moves it out of "not arrived yet" |
| K5 | R / Cedars | Booking created, connection lost before the answer (airplane mode right after "Book") | After reconnecting, one booking exists. The app reconciles and does not create a duplicate |
| K6 | R / Cedars | Calendar list at a time with in-progress, upcoming and ended bookings | Three sections. Ended folded. "now HH:MM" in club time |
| K7 | R / Cedars | Find: `03 111 001`, `+961 3 111 001`, `٠٣١١١٠٠١` (Arabic-Indic digits) | The same customer for all three. ✕ clears the search |
| K8 | R / Cedars | Phone text size at maximum; calendar list and booking screen | Nothing cut off. Every button still reachable |

### Group P: player regressions on 0.9.0 (required; fixture `dfx-080-c9.1`, accounts alpha, bravo and charlie)

| ID | Start | Steps | Expected |
|---|---|---|---|
| P1 | alpha, Device Desk Club | Book a court, pay at desk | Booking confirmed. Payment "at the club" |
| P2 | alpha | Cancel P1 | Cancelled per the cancellation rule |
| P3 | alpha + bravo | Create a game; bravo requests to join; alpha accepts | Both see the game. Matchmaking list correct |
| P4 | alpha + bravo | Chat in the game | Messages in order on both phones; no other game's messages |
| P5 | charlie | The uncertain-payment scenario (`payment-uncertain.sql`) | Fail-closed message. No automatic retry |
| P6 | alpha → bravo | Account switching | No data from alpha after the switch |

**Phase A** (first session, about 45 min) runs F1, F3, F5, C1, C3, C7, K1, K5 and P1.
**Phase B** runs every other row.
**Before commercial launch, both phases must pass on both phones.** Phase A alone is not sufficient.

## 4. Evidence labels

Every image in the evidence package is labelled as one of:
- **web preview**: the app's screens rendered in desktop Chrome at phone sizes on a local database with synthetic data;
- **emulator**;
- **physical device**.

As of 11 Dec, club mode has **web previews only**. There are no emulator results and no physical-device results.
