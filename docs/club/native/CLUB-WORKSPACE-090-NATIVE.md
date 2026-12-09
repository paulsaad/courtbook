# MatchSlot 0.9.0 (Track B): native club workspace (Aux, 9–10 Dec)

**Status:** a working prototype on branch `club/090-native`. It is **not** part of 0.8.0 or candidate 8, and nothing is merged, built or deployed.

It follows Main's native contract (`docs/club/090/08-NATIVE-CONTRACT.md`):
- one MatchSlot app, with a club mode for staff;
- every booking, money and permission decision is the website's own database function;
- the app lays out the answers and maps refusals to the website's words (`shared/types.ts`).

## 1. What exists, and what each part runs on

| Area | Screen | Runs on | State |
|---|---|---|---|
| Entry and club choice | `app/desk/index.tsx` | `my_club_memberships` (**Main, new**) | Implemented. On a real server it says "not available yet" until C0 exists |
| Overview: courts now, needs attention, today, shortcuts; money for owners | `(ws)/overview.tsx` | `club_courts_free_now`, `desk_bookings`, `blocks`; `club_dashboard` (**new**) | Implemented. Courts and day are **real**; money is "not available" until Main's report exists |
| Reception calendar: time grid and a courts list, dates, sport and court filters, holds, closures, no-shows, now line | `(ws)/calendar.tsx` | `desk_bookings`, `blocks` | Implemented, **real** |
| New booking (walk-in or phone call) | `walk-in.tsx` | `booking_quote` (price), `club_recent_guests`, `staff_book_req` + `desk_request_outcome` / `desk_withdraw_request` (0128) | Implemented, **real** |
| Booking detail: call the guest, move, cancel (guest or club), no-show, record payment | `booking/[id].tsx` | `club_booking_contacts`, `desk_payment_states`, `quote_move` → `move_booking_priced` (with the screen's view of the booking), `club_cancel_booking`, `mark_no_show` | Implemented, **real** (recording a payment is a prototype) |
| Find a booking | `(ws)/find.tsx` | `desk_find_bookings` (**new**, R1) | Implemented. Until R1 exists it searches the next 7 days through `desk_bookings`, and says so |
| Close a court | `close.tsx` | `staff_block` | Implemented, **real**; managers and owners only |
| Today's money (cash, card, online, refunds; record a payment) | `money.tsx` | `club_money_day`, `record_reception_payment` (**new**, ledger RM0) | **Prototype**, labelled on screen. "Not available" on a real server |
| Owner reports: revenue vs money received, occupancy, by court, sport and hour | `reports.tsx` | `club_dashboard` (**new**) | Implemented against Main's definitions. "Not available" until the report exists |
| Club settings (view) | `settings.tsx` | `clubs`, `courts` reads | Implemented, view only. Editing stays on the website until C1 |
| More: tools by rank, team, switch club, back to player mode | `(ws)/more.tsx` | — | Implemented. Team waits for C2 |

**Sample club (test builds only).** A labelled synthetic stand-in, `lib/desk/sample.ts`, runs every screen without a server, for review and screenshots. Every screen in it says **"SAMPLE DATA · not a real club · nothing is saved on a server"**. It behaves like the server where the desk depends on it:
- a second booking for a taken period is refused (`slot_taken`);
- the same request id returns the same booking (replay);
- a withdrawn request books nothing;
- a refused club gets no data.

Its report figures are **Main's synthetic week** from `07-ANALYTICS.md`:
- Padel 1: 72.6%, $3,080.00, $40.00 per played hour;
- Padel 3: 61.3%;
- Squash: 26.8%;
- Tennis 2: "not available (inactive)".

A test checks that its totals agree with its own rows.

## 2. Architecture
- **Entry.** Profile shows "Club workspace" only when the server lists a membership (`components/desk/ClubEntry.tsx`). An ordinary player sees nothing new. Test builds also show the sample.
- **Mode.** `app/desk/*` is its own stack, mounted only when opened, so the player app is unchanged. It has four tabs (Overview, Calendar, Find, More). A new booking is an action, not a tab. Less frequent tools sit under More, offered by rank.
- **Rank.** `lib/desk/access.ts` decides what is **offered** (Main's `06-ROLES` matrix). The server decides again on every call. O-R2 is still open, so a manager is offered today's money but not the owner's dashboard.
- **Freshness of access.**
  - Memberships are re-read at every entry (`staleTime 0`, never cached across launches).
  - Any `forbidden`, `not_staff` or `not_authenticated` answer re-reads them, which closes a club the account no longer has.
  - Every club route outside the tabs is guarded (`requireClub`). Opened by a link without a confirmed club, it goes to the entry, renders nothing and does not crash. The rendered check opened 8 such links on two screen sizes.
- **Scope.** Every cached read is keyed by account, source and club (`deskKey`). On sign-out or another account, the selection, every desk query and every unconfirmed walk-in (guest name and phone) are dropped.
- **Duplicates.**
  - A walk-in gets one request id per submission, recorded in secure storage **before** sending, so it survives the app being killed.
  - A lost answer is "not sure it was saved", with **Check**, **Send again** (same id) and **Discard**. It is never "failed" while it may exist.
  - Recording a payment uses one request id per (booking, method, amount).

## 3. Evidence

| Check | Result |
|---|---|
| `__tests__/desk.test.ts` | **40/40**: calendar layout (grid, holds, closures, no-shows, past, midnight), walk-in ids (reuse, scope per account and club, expiry, sign-out purge), outcome wording (refused / withdrawn / uncertain / booked), rank offers, membership re-resolution, the sample server, sample totals = rows, the server adapter (exact `staff_book_req` arguments, a network throw is uncertain, missing functions are unavailable) |
| `e2e/desk/run.sh 080t` (local disposable API, real sign-ins, the app's own server adapter) | **63/63**, legacy doors **open and closed** — see below |
| Rendered screens (web export of the app, Galaxy A17 412×915 and iPhone 11 414×896, sample club) | 21 screens × 2 sizes, no page errors; `screens/` |

What the 63 journeys cover:
- the price from `booking_quote`;
- walk-in, replay and `request_conflict`;
- lost answer: check, never received, discard before landing, a late arrival after discard books nothing, discard after landing returns the booking;
- move at the quoted price, and a stale screen refused;
- a player's `reserve_quoted` against a desk walk-in, in both orders, never double-booked;
- closures: free period, over a booking, twice;
- cancel, then bookable again;
- cross-club: another club's staff cannot read, book or see contacts, and works normally at their own club; another club's court is refused;
- an ordinary player is refused;
- Main's new functions are reported "unavailable", not invented.

**Defects found and fixed on this branch:**
- **B9.** `/desk/money` (and the other club routes) opened by link without a club crashed on the missing club. Fixed with `requireClub`, and checked rendered.
- **Wording.** At night "Courts now" said "Free now" for a closed club. It now says "Closed · opens 07:00".
- **Sample arithmetic.** The sample report totals ($5,540 and 55.8%) did not match Main's rows. Now $5,940 and 52.3%, with a test.

## 4. Requests to Main (exact; the app already calls these names)

| Function | Arguments | Answer the app reads | Refusal |
|---|---|---|---|
| `my_club_memberships()` | — | `[{club_id, slug, name, rank: 'owner'\|'manager'\|'receptionist', since}]`, the caller's own only | — (empty list for a player) |
| `desk_find_bookings(p_club, p_query, p_from, p_to)` | name or phone fragment | at most 20 `desk_bookings` rows, this club only | `forbidden` (not staff) |
| `club_dashboard(p_club, p_from, p_to)` | club-local days | `lib/desk/types.ts` `Dashboard`: every figure `{value}` or `{value: null, reason}`, money in integer cents, revenue separate from money received, `by_court` with open, blocked, played and no-show hours | `forbidden` |
| `club_money_day(p_club, p_day)` | club-local day | `{day, cash_cents, card_cents, online_cents, refunds_cents, entries: [{id, booking_id, method, amount_cents, kind, at, by_name}]}` | `forbidden` |
| `record_reception_payment(p_club, p_booking, p_method, p_amount_cents, p_request)` | the request id makes a retry return the same entry | `{entry_id, replayed}` | `bad_amount`, `forbidden`, `not_found` |

Also proposed:
- **`shared/clubErrors.ts`** (Main's §2). Until then the app uses `shared/types.ts` `friendlyError` / `blockErrorText`, the website's words.
- **Desk hint channel** (`09-SYNC`). Until then the calendar and overview re-read every 60 s while open and on pull, as the contract's fallback says.

## 5. Decisions for Paul

| # | Decision | Prototype default |
|---|---|---|
| D-N1 | Where club mode is entered | Profile → "Club workspace", shown only to staff |
| D-N2 | Player or club mode after a restart | Player mode (Main's proposal) |
| D-N3 | O-R2: may a manager see the money dashboard? | No; today's money only |
| D-N4 | Which settings may be edited on the phone (after C1) | Opening hours and closures yes; prices and courts website-first |
| D-N5 | Where "Cancel" is placed | Two explicit buttons: "the guest cancelled" / "the club cancelled" (it changes what the player is told) |

## 6. Remaining club work
1. Swap the sample for real data as Main delivers each function (`serverSource` is already wired).
2. Team (C2), courts and prices editing (C1).
3. Desk hint channel (`09-SYNC`).
4. Arabic and right-to-left review.
5. Physical-device pass (keyboard on the guest form, TalkBack and VoiceOver on the grid).
