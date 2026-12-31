# MatchSlot 0.9.0: physical-device acceptance and fixture plan (Aux, 11 Dec; updated 13 Dec for candidate p4)

Items 4 and 11 of Paul's 11 Dec review. This supersedes §D of `PILOT-090-NATIVE.md`.

**13 Dec update (candidate `cand/090-app-p4`).** Changes in this version:
- Group M (map): MapLibre + OpenFreeMap, no key or billing precondition (MAP-6 retired; MAP-9–MAP-11 added 13 Dec);
- F9–F10 for the money window, with Main's #439 wording;
- K10–K12 for the keyboard and filters;
- O1–O3 for offline recovery;
- the preconditions now name stage s8 (numbered 0136–0149) and candidate p4;
- Phase A and Phase B recomposed.

The 0.8.0 physical-device acceptance on the installed builds is Paul's separate session today. It is not repeated
here.

**Nothing in this plan has been run on a phone.** Every row below is open. It needs three things first:
- a 0.9.0 binary (from the candidate Paul chooses, proposed p4);
- staging at stage s8: the 14 drafts promoted as 0136–0149, each file applied with `psql -1` and recorded;
- the club fixture set described in §2.

None of the three exists today, and each needs Paul's authorization. The installed 0.8.0 builds (Android #21, iOS #23)
cannot run club mode. They must not receive 0.9.0 by OTA: see `REVIEW-PACKAGE-407-408-PILOT.md` §6.

## 1. What the existing fixtures cover, and what they do not

| Fixture | What it has | Usable for 0.9.0 club mode? |
|---|---|---|
| `dfx-080-c9.1`<br>(`fx/080-device-fixtures-c9` `2af15931`; Main's rehearsal 117/117) | 5 accounts: alpha, bravo, charlie, staff, admin `@courtbook.test`.<br>2 clubs: Device Desk Club (at desk) and Device Fee Club (fee online, refused while payments are off).<br>Player scenarios: booking, cancellation, refund, payment, uncertain payment, same payment, game creation, join requests, matchmaking, chat, notifications, photos, account switching.<br>Requires staging 0135. | **Player regressions only** (§3, group P).<br>It has one staff account, no owner/manager/receptionist split, no second club with its own staff, and no ledger entries. |
| `club090` local seed<br>(`supabase/tests/club090/fixture.sql`) | Cedars (busy, 7 courts) and Tripoli (2 courts).<br>Owner a001, manager a002 (also Tripoli owner), receptionist a003, Tripoli receptionist a004, admin a005, player a006.<br>30 days of desk money.<br>Local disposable database only. | It has the shape needed. It is **not** a staging fixture: it inserts `auth.users` and staff rows directly, which the staging fixture workflow forbids. |

**Proposal: a new fixture set `dfx-090-club.1` (corrected 11 Dec night, review round 2).**
Main writes the fixture infrastructure. Aux owns this native acceptance contract and checks Main's implementation
against it (§1.5). Nothing is loaded without Paul's authorization.

### 1.1 Rules every fixture record follows

- **Synthetic identities only.**
  - Emails end in `@courtbook.test`. `.test` is a reserved top-level domain and is never delivered.
  - Names end in "Test".
  - Phones: see §1.4.
  - No role is held by a real person. No real club, booking or customer is touched.
- **Fixture clubs are real (non-demo) clubs on staging,** because demo clubs skip rules the pilot needs:
  - the owner requirement (0153: `owner` is required only when `is_demo` is false);
  - the approval guard (`bookings_need_approved_club` exempts demo clubs).

  So each fixture club has `is_demo = false`, is approved by the fixture script with the reason "dfx-090-club.1
  synthetic fixture", and carries synthetic owner, manager and receptionist roles. **These are not owner assignments for
  real clubs.**
- **"Simulated payments" here means no money moves at all.** The fixture clubs use `payment_mode = 'at_desk'`. Desk
  collections (cash or card) are ledger entries typed by staff; there is no payment provider. Online fees stay refused,
  because staging's payment switch is off; the c9 Device Fee Club check is reused unchanged. Push stays off.
- **One record per phone.** Android (lane **A**) and iOS (lane **I**) never share a state-changing record. Each lane has:
  - its own receptionist (so its own drawer);
  - its own revocable staff account;
  - its own player;
  - its own bookings, on courts the other lane does not use.

  Read-only checks (reports, club switching, isolation) share the owner and manager accounts.
- **Starting conditions are reproducible.** Each session uses a **fresh generation** of the fixture: `dfx-090-club.1-gN`,
  new ids, bookings placed relative to the session's start time `T`, which is given at load.
  - Spent records are never reused. A repeated session loads the next generation; the previous one is retired.
  - A plain "reset" of a lane is **not possible**, because 0.9.0's money and access records are append-only (§1.5, R1).
  - Every test's starting state is listed in §1.3, and verified by Main's `verify` step right after loading.

### 1.2 Accounts and roles (per generation)

| Key | Account | Role |
|---|---|---|
| O | `club.owner.gN@courtbook.test` | owner of Fixture Cedars (shared, read-only use) |
| M | `club.manager.gN@courtbook.test` | manager of Fixture Cedars and owner of Fixture Tripoli (club switching; shared) |
| R-A / R-I | `club.reception.a.gN@…` / `club.reception.i.gN@…` | receptionist of Fixture Cedars, one per phone |
| R2 | `club.reception2.gN@…` | receptionist of Fixture Tripoli (isolation, read-only use) |
| X-A / X-I | `club.revoked.a.gN@…` / `club.revoked.i.gN@…` | receptionist of Fixture Cedars, removed during C7 |
| P-A / P-I | `club.player.a.gN@…` / `club.player.i.gN@…` | player, no staff role |

**Clubs.**
- **Fixture Cedars:** 30-minute grid, 60–180 min bookings, at desk, Asia/Beirut. Courts: Padel 1–4, Tennis 1–2, Squash.
- **Fixture Tripoli:** 60-minute grid, 60–120 min.

These are the club090 seed's rules: K2 depends on the **60-minute minimum and the 30-minute grid**.

### 1.3 Starting records per lane (times relative to the session start T, club time)

Lane A uses Padel 1, Padel 2 and Tennis 1. Lane I uses Padel 3, Padel 4 and Tennis 2. Squash is used by neither, and is
kept free for K1.

| Key (A / I) | Court (A / I) | Time | Customer | Booking state | Money state at load | Used by |
|---|---|---|---|---|---|---|
| B1 | Padel 1 / Padel 3 | T−30 → T+30 | walk-in "Sami Test" | confirmed, not arrived | $36 owed, nothing collected | F1, K4 |
| B2 | Padel 2 / Padel 4 | T+60 → T+150 | P-A / P-I (app player) | confirmed | $54 price, $20 collected by card (one entry) | F2, C6 |
| B3 | Tennis 1 / Tennis 2 | T+120 → T+180 | walk-in "Rania Test" | confirmed | **$36 owed, nothing collected** | **F5** (outstanding balance) |
| B4 | Padel 1 / Padel 3 | yesterday 18:00–19:00 | walk-in "Karim Test" | ended, arrived | $36 cash + $36 cash (the second a mistaken double charge) | F3, F4 |
| B5 | Padel 2 / Padel 4 | T+240 → **T+360 (120 min)** | walk-in "Late Test" | confirmed | nothing collected | **K2** (120 → 90 min: ≥ 60-min minimum, on the 30-min grid) |
| B6 | Tennis 1 / Tennis 2 | T+300 → T+360 | walk-in "Move Test" | confirmed | nothing collected | K3 (reschedule onto B7's time: refused) |
| B7 | Tennis 1 / Tennis 2 | T+420 → T+480 | walk-in "Other Test" | confirmed | nothing collected | K3 target |
| B8 | Padel 1 / Padel 3 | T+480 → T+540 | walk-in "Cancel Test" | confirmed | nothing collected | K9 (desk cancellation) |
| D | R-A's / R-I's drawer | — | — | open | float $50, B4's two cash entries, no closing count | F6 |
| T1 | Fixture Tripoli Tennis 1 | T+60 → T+120 | walk-in "Tripoli Test" | confirmed | nothing collected | C3, C4 |

Each test that changes state names the record it consumes and its expected end state. After a session, Main's `verify`
lists what each lane changed. That listing is the session record.

### 1.4 Telephone numbers

- **No automatic external communication exists.** A source search of the 0.9.0 backend drafts, the migrations, the
  website and the app finds no SMS, WhatsApp, voice or e-mail sending to a customer or player phone number.
  - Account e-mails go to `@courtbook.test`, which is never delivered.
  - Push is off.
- **The only way a number is dialled is a person tapping it.** The desk booking screen's phone link (`tel:`), a club's
  "Call club" and a coach's WhatsApp button all open the phone's own app.
- **Fixture numbers are invalid by construction, so a tap cannot reach a person.** They are Lebanese mobile prefixes
  followed by digits that fail the Lebanese mobile length:

  | Proposal | Why | Status |
  |---|---|---|
  | Use `+961 70 000 0xx`-style numbers **only if** Main's phone rule accepts them; otherwise the fixture must define a non-dialable form the rule accepts | Whether a given Lebanese number is unassigned cannot be proven from here | **Open for Main** |
  | In any case: fixture clubs have **no** contact phone; no fixture coach has a WhatsApp number | — | — |

- **The device guide forbids tapping any phone link during the sessions.** That step is replaced by checking that the
  link shows the expected number.

### 1.5 What Aux checks in Main's fixture implementation (independent check, before any load request)

| # | Check | Why |
|---|---|---|
| V1 | Every row in §1.2 and §1.3 exists after `load`, with exactly the listed state and money (`verify` output compared with this table) | Reproducible start |
| V2 | Lane A and lane I share no booking, court-time, drawer or staff account that a test changes | No cross-phone interference |
| V3 | Every e-mail ends in `@courtbook.test`. Phones follow §1.4. No fixture value equals any real profile's phone or e-mail | No real person reached |
| V4 | Fixture clubs: `is_demo = false`, approved with the fixture reason, `payment_mode = 'at_desk'`, no contact phone; push and payment switches unchanged | §1.1 |
| V5 | **Retirement and removal cover every 0.9.0 table that can reference a fixture row:** `club_staff`, `club_invitations`, `club_ownership_transfers`, `cash_sessions`, `club_ledger`, `booking_notes`, `booking_desk_events` (arrivals and no-shows), `booking_changes`, `booking_proposals`, `block_series`, `club_weekly_hours`, `club_date_hours`, `club_access_log`. Also the new columns on `bookings` (`arrived_at`, `cancel_owes`, `cancelled_cause`) and on `clubs` (approval and publication) | Complete clean-up |
| V6 | The c9 removal proofs carry over: real rows byte for byte, killed transactions, concurrent writes, tokens after retirement. Extended to the tables in V5 | No real data touched |
| R1 | **Retirement contract (Paul's direction, 11 Dec night): isolated, permanently retired synthetic records. The ledger and audit protections are never weakened.** `club_ledger` and `club_access_log` stay append-only. Fixture clubs carry a fixture marker (for example `clubs.fixture_generation`). After retirement:<br>- no staff roles;<br>- accounts deleted;<br>- hidden;<br>- excluded from discovery, `my_clubs`, every club report, platform money reads, admin lists and commercial reporting.<br>A test proves every ordinary read path excludes retired fixtures, and lists every remaining row as fixture-owned | Main implements; Aux checks (asked on #435, 7633244885) |
| R2 | **Telephones:** every fixture customer phone is non-dialable by construction: a reserved test form that the phone rule accepts and the national plan never allocates (to be confirmed by Main). Fixture clubs have no contact phone; fixture coaches have no WhatsApp. During sessions, testers check phone links without tapping them | Main defines; Aux checks V3 |

## 2. Preconditions for any club session (all need Paul's authorization)

| # | Precondition | Owner | Status |
|---|---|---|---|
| D-1 | Staging promoted to s8 (0136–0149, the reviewed inventory in `mobile/release/requirements.json`) through Main's reviewed release order (#419 stage record first) | Main, then Paul | open |
| D-2 | 0.9.0 staging binaries built from the frozen candidate (proposed `cand/090-app-p4`, at the head reviewed for the freeze) | Aux prepares, Paul authorizes the EAS build | open |
| D-2m | **Map rows:** no precondition. The map is MapLibre with OpenFreeMap tiles: no key, no account, no billing (`MAP-FREE-090.md`). Google Cloud keys and billing are **not** required for 0.9.0 | — | none |
| D-3 | `dfx-090-club.1`: written by Main (#435, updated on #439: retirement compares the ledger without reasons, never un-retired), suite `dfx090` PASS on p4. Loading needs a reviewed staging workflow (Main's register C1, not written) and Paul's authorization per generation | Main, Paul | written; load open |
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
| F1 | R-A / R-I | B1, $36 owed | Calendar → B1 → Money screen → collect $36 cash | Booking shows "paid". Entry with "recorded by you". Drawer expected cash +$36 on the website |
| F2 | R-A / R-I | B2, $20 card | Collect $10 cash (part payment) | "part paid · owes $24". Two entries listed newest first |
| F3 | R-A / R-I | B4, two $36 cash entries | Payment history → the second entry → Void → reason "charged twice" | The entry shows "voided"; a new void entry −$36 with the reason. The total comes from the server |
| F4 | R-A / R-I | F3 done | Try to void the same entry again | Refused. Nothing changes |
| F5 | R-A / R-I | **B3, $36 owed** | Start collecting $36 cash; airplane mode at the moment of "Collect"; reconnect | No second entry. The app shows "payment not read" or the confirmed state after re-reading; it never repeats the collection by itself |
| F6 | R-A / R-I | D (own drawer) | Close the drawer: blind count $120 | The count is entered without seeing the expected amount. The difference appears only after submitting, from the server |
| F7 | M (shared) | after F6 on both phones | Reports → This week (Monday–Sunday, club time) | The totals match the website's report for the same week exactly |
| F8 | R-A / R-I | any | Look for refund, waiver or adjustment actions | Not present on mobile (website only, per decision) |

### Group S: roles, privacy, isolation (required)

| ID | Start | Steps | Expected |
|---|---|---|---|
| C1 | R-A / R-I | Settings | Setup checklist read-only. No "Open club setup on the website" button (managers and owners only) |
| C2 | M | Settings → Open club setup on the website | Opens `…/staff/<slug>/setup` on the staging site. Editing happens there |
| C3 | M | Switch club → Tripoli | Only Tripoli's bookings, customers and money. Nothing from Cedars remains on screen |
| C4 | R2 | Find "Sami Test" (a Cedars walk-in) | No result |
| C5 | P-A / P-I | Open the app | Player mode only. No desk entry |
| C6 | R-A / R-I | B2 (app player) | The customer's name and phone are shown so reception can identify them, under the club-privacy rule. No email, no other clubs' history |
| C7 | X-A / X-I, signed in | Main's fixture step removes that lane's X role (one step per lane), then X pulls to refresh | The desk closes and a clear message is shown. No cached club data stays readable |
| C8 | R-A / R-I, then sign out, then sign in as P-A / P-I | — | No desk data from R is visible to P (account switch clears walk-ins and caches) |

### Group B: bookings (required)

| ID | Start | Steps | Expected |
|---|---|---|---|
| K1 | R-A / R-I | New booking, walk-in, Squash: lane A at T+60, lane I at T+180 | Booked. It appears in the calendar list under "Next" |
| K2 | R-A / R-I | B5 (120 min): shorten to 90 min | Saved; the price is the server's; T+330 → T+360 shows free. (Shortening to 30 min would be refused `bad_duration`: below the 60-min minimum) |
| K3 | R-A / R-I | B6: move to B7's time | Refused (`court_rebooked` or overlap). B6 unchanged |
| K4 | R-A / R-I | B1 (after F1): mark arrived late | "arrived" with a late flag. The list moves it out of "not arrived yet" |
| K5 | R-A / R-I | New walk-in on Squash (lane A T+120, lane I T+240), airplane mode right after "Book" | After reconnecting, one booking exists. The app reconciles and does not create a duplicate |
| K6 | R-A / R-I | Calendar list at a time with in-progress, upcoming and ended bookings | Three sections. Ended folded. "now HH:MM" in club time |
| K7 | R-A / R-I | Find B1's customer by its fixture number in three spellings: local `0…`, `+961 …`, Arabic-Indic digits | The same customer for all three. ✕ clears the search |
| K8 | R-A / R-I | Phone text size at maximum; calendar list and booking screen | Nothing cut off. Every button still reachable |
| K9 | R-A / R-I | B8: cancel at the desk with a reason | Cancelled; the court time is free; the cancellation cause is shown; nothing in money changes for an unpaid booking |

### Group F (added 13 Dec): money window (#439 WS14)

| ID | Start | Steps | Expected |
|---|---|---|---|
| F9 | M (manager) | Reports → choose a range starting 100 days ago | Money only for the last 93 club days. Older days say: "Money older than the last 93 club days is shown to the owner only. Contact the club's owner for it." Nothing shows $0.00 in their place |
| F10 | O (owner) | The same range | Money for every day. The totals match the website's report for the same range |

### Group M: the interactive map (player, required if the map is in the release)

**If Group M fails** (12 Dec plan): with p8 builds installed, switch the map off by update (`aux/090-p8-map-off`, same fingerprints); before any build, use `aux/090-p8-nomap` (MapLibre removed). Both keep List mode and Directions (`BUILD-PROCEDURE-090.md` §6).

| ID | Phone | Steps | Expected |
|---|---|---|---|
| MAP-1 | both | Courts → Map | Above the map: List/Map, Near me, and one line naming the day, sport and area, with **Filters**. Streets are drawn. Green markers have free times, grey ones have none |
| MAP-2 | both | Filters → Tennis → Show the map | The summary says Tennis; only clubs with tennis appear. List → the same choice is still selected |
| MAP-3 | both | Tap a marker → See times and book → book a court | The club page opens with the same day; the booking works exactly as from the list |
| MAP-4 | both | Near me → Allow (then, on a second run, Don't allow) | Allowed: the open map recentres near you; the dot is approximate. Refused: the map stays on Lebanon and says why |
| MAP-5 | both | Zoom in and out, pan, recentre; open a card | Nothing covers the map or its legal text; the card is below the map; the page scrolls to it on the iPhone |
| MAP-6 | both | (retired: there is no key to be missing) | — |
| MAP-7 | both | Airplane mode with the map open; then back online | "You're offline, so the map can't load" with the list; the map comes back by itself |
| MAP-8 | both | TalkBack / VoiceOver on the map | Markers read "Name, distance, free times from HH:MM" or "no free times on this day"; Filters reads its summary and whether it is open |
| MAP-9 | both | Zoom to street level over Tripoli and over the club you know best | Main roads and the club's street are drawn and labelled well enough to recognise the place. **Write down** any area that is blank or wrong (Lebanon OSM detail is uneven) |
| MAP-10 | both | Look under the map; tap each credit | The line "© OpenStreetMap contributors · © OpenMapTiles · OpenFreeMap" is visible without tapping; each part opens its page (OpenStreetMap opens its copyright page); the (i) opens the same credits |
| MAP-11 | both | Force-close the app, open Courts → Map on mobile data | Streets appear within about 5 s. If streets never appear, the list is shown with a short message within 20 s (never a blank map) |
| MAP-12 | iPhone | Settings → Developer → Network Link Conditioner → **Very Bad Network**, on; then Courts → Map | Streets within 20 s, or the list with "The map couldn't load…". Never a blank map. Turn the conditioner off afterwards |
| MAP-13 | iPhone | Map showing streets → Network Link Conditioner **100% Loss**, on → drag the map far (another region) | Within about 5 s: the list with "The map stopped loading…" (or the offline note, if the phone reports no connection). Conditioner off → "Try the map again" (or just wait, after the offline note) → streets again |
| MAP-14 | both | With the map failed (MAP-13) or the List chosen: open a club → **Directions** | Google Maps opens with a route to the club |
| MAP-15 | iPhone | Streets showing over Tripoli → Network Link Conditioner **100% Loss** → pan slowly so half the screen stays on the area already seen | Record which happens: the list with "The map stopped loading…", **or** a map with blank patches and no note (the accepted risk: note how long, and check the List button works) |
| MAP-16 | both | Use the map for 5 minutes: street level, all of Lebanon, the coast, the mountains | Never blank or grey with no note for more than about 30 s. If it happens, write down the place and zoom |
| MAP-17 | both | Map open → Filters → choose another day (e.g. tomorrow) → Show the map | The summary names the new day; marker colours change to that day's free times; tap a green marker: its card's first free time is on that day |
| MAP-18 | both | Filters → type a club or town (e.g. "Batroun") → Search on the keyboard → Show the map | Only matching clubs are marked; clearing the search brings the others back |
| MAP-19 | both | Zoom to street level over **Batroun** and over **Beirut** (as MAP-9 for Tripoli) | Streets and labels recognisable; every pilot club's marker is on its real street (compare with the club's address). Record any club placed wrongly |
| MAP-20 | both | Use the map for **15 minutes** with the phone awake: change days and sports, zoom, pan, open cards, switch List/Map, lock and unlock once | No freeze, no blank map left with no note, no crash; the app stays responsive. Record the phone's warmth and battery drop |

**Map pass/fail criteria (13 Dec).** The map is a convenience. List plus Directions is the full fallback and is never removed.

| Class | Rows | If any fails |
|---|---|---|
| **Critical** (wrong or stuck information, or a dead end) | MAP-1, 3, 7, 10, 11, 13, 14, 16, 17, 19 (a club on the wrong street), 20 | Ship **List + Directions**: the map-off update `aux/090-p8-map-off` (same native fingerprint, OTA) or, before any 0.9.0 build, the no-map tree `aux/090-p8-nomap`. **The pilot is not delayed for the map** |
| Important (fix in a later update) | MAP-2, 4, 5, 8, 12, 18 | Note it; the map stays if every critical row passes |
| Record only | MAP-9 detail level, MAP-15 (Risk 1), Samsung/iOS rendering differences | Decide with Paul from what was seen |

What counts as **blank**: grey or empty tiles over an area, with no message, for more than about 30 s while online. No new
health-detection mechanism is added before real-device evidence: the existing failure rules (load timeout, provider failure
after success) stay as they are.


### Group K (added 13 Dec): keyboard and text

| ID | Start | Steps | Expected |
|---|---|---|---|
| K10 | any player | Courts → Filters (Map) or the search field (List) → type a town → Search on the keyboard | Results update; the keyboard closes on scrolling; the first tap on a club opens it |
| K11 | R-A / R-I | Find → type a phone in Arabic-Indic digits with the Arabic keyboard | Same customer as K7 |
| K12 | any | Text size at maximum: Courts Map, the club card, Filters | The bar wraps, nothing is cut off, every button stays reachable |

### Group O: offline recovery (required)

| ID | Start | Steps | Expected |
|---|---|---|---|
| O1 | R-A / R-I | Airplane mode on the calendar; pull to refresh; reconnect | "Offline" said once; after reconnecting the list refreshes by itself; no stale money shown as current |
| O2 | R-A / R-I | Airplane mode during "Collect" (as F5) on another booking, then force-quit the app; reopen online | The payment is read from the server; never collected twice |
| O3 | player | Airplane mode at "Book" on a court; reconnect | One booking or none, read from the server; the app never books twice |

### Group P: player regressions on 0.9.0 (required; 0.9.0 player accounts P1–P3 from Main's `dfx-090` set once authorized; the 0.8.0 accounts alpha, bravo and charlie were removed on 12 Dec and must not be used)

| ID | Start | Steps | Expected |
|---|---|---|---|
| P1 | alpha, Device Desk Club | Book a court, pay at desk | Booking confirmed. Payment "at the club" |
| P2 | alpha | Cancel P1 | Cancelled per the cancellation rule |
| P3 | alpha + bravo | Create a game; bravo requests to join; alpha accepts | Both see the game. Matchmaking list correct |
| P4 | alpha + bravo | Chat in the game | Messages in order on both phones; no other game's messages |
| P5 | charlie | The uncertain-payment scenario (`payment-uncertain.sql`) | Fail-closed message. No automatic retry |
| P6 | alpha → bravo | Account switching | No data from alpha after the switch |

**Phase A** (first session, about 60 min): F1, F3, F5, F9, C1, C3, C7, K1, K5, O2, P1, MAP-1, MAP-3, MAP-10.
**Phase B** runs every other row: F2, F4, F6–F8, F10, C2, C4–C6, C8, K2–K4, K6–K12, O1, O3, MAP-2, MAP-4, MAP-5, MAP-7,
MAP-8, MAP-9, MAP-11–MAP-16, P2–P6.
**Both Phase A and Phase B are mandatory, on both phones, before the commercial pilot.** Phase A alone is not sufficient, and
no row may be waived. Each phase runs on its own fixture generation (§1.1).

### Group R (added 13 Dec, WS10): one journey per role

Each journey runs through existing rows where they exist, then adds what was missing. Accounts are from the 0.9.0 club
fixture set (`dfx-090-club.1`, §1.2) once its loading is authorized. The 0.8.0 accounts are retired: never use them.

| Role | Journey (in order) | New rows |
|---|---|---|
| **Receptionist** (R-A / R-I) | Calendar → walk-in (K1) → cancel with a reason (K9) → mark arrived late (K4) → collect cash and card (F1, F2) → find a customer three ways (K7) → own daily close (F6) | — |
| **Manager** (M) | Bookings: shorten, move (K2, K3) → Hours & closures (R-M1) → Close a court (R-M2) → attendance in Reports (R-M3) → money window (F9) → switch club (C3) | R-M1–R-M4 |
| **Owner** (O) | Team (R-O1) → Reports and money totals (F7, F10) → cash drawer status (R-O2) → payments and voids (F3, F4) → prices and hours (R-O3) → club settings (C2) | R-O1–R-O3 |
| **Platform administrator** | Website only. On the phone it is an ordinary account: no club workspace unless it holds a real club role (R-P1) | R-P1, R-P2 |
| **Player** (P-A / P-I) | No desk entry (C5); after a staff sign-out, nothing of the desk (C8) | R-X1 |

| ID | Start | Steps | Expected |
|---|---|---|---|
| R-M1 | M | More → Hours & closures → add a closure on a day that has a booking | The closure is saved; the booking on that day is **listed as kept** (not cancelled); the calendar shows the closed period hatched |
| R-M2 | M | Close a court for one hour (maintenance) on a free hour | The hour shows "▨ Closed" with the reason; a player on the club page cannot book it |
| R-M3 | M | Reports → this week → Court use | Usage by court and busiest hours; arrivals and no-shows agree with what was marked in K4 |
| R-M4 | M | Ask for a customer's removal | Not on the phone. Expected: no such action on mobile; the request goes through the website or MatchSlot (record what the manager would do) |
| R-O1 | O | More → Team → invite a receptionist (copy the link, do not send it), then change a member's role, then remove the invitation | The link is shown once; the role change appears for that member; removing an invitation makes its link unusable |
| R-O2 | O | Today's money / cash drawer status after F6 | The drawer's state and the server's difference are shown; the owner sees the totals the receptionist could not |
| R-O3 | O | More → Courts and prices; Hours & closures | Prices: "on the website for now" (opens the staging site). Hours: editable; a change appears on the club page for players |
| R-P1 | Platform admin account on a phone | Open the app; open the club workspace entry if offered | Player mode, and in the workspace "You don't work at a club on MatchSlot" unless that account holds a real club role. No impersonation entry, no customer list |
| R-P2 | Platform admin on the website | Open a club's customers | Only what the admin role allows (Main's privacy rule). Private details never through the phone app |
| R-X1 | P-A / P-I | Type a desk link (e.g. `matchslot-staging://desk`) in a note and tap it | "You don't work at a club on MatchSlot" (with "I have an invitation from a club"). No club data, no flash of the desk |
| R-L1 | R-A | Airplane mode just after tapping "Mark arrived"; reconnect | One arrival mark (not two); if the answer was lost, the app re-reads and shows the mark |
| R-L2 | M | Remove R-A's role (Main's fixture step, C7) while R-A has a booking screen open, then R-A taps an action | Refused with a clear message; the desk closes; nothing cached stays readable |

## 4. Evidence labels

Every image in the evidence package is labelled as one of:
- **web preview**: the app's screens rendered in desktop Chrome at phone sizes on a local database with synthetic data;
- **emulator**;
- **physical device**.

As of 13 Dec, club mode and the map have **web previews only**. There are no emulator results and no physical-device results.
