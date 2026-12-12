# 0.9.0 privacy: what the club workspace keeps, for how long, and how it is removed (WS2, review of #435 round 2)

**Status.** Drafts 0141, 0145 and 0151 implement §1–§3. Nothing is applied. §4 (policy text) and §5 (a club leaving
MatchSlot) are proposals: the policy wording needs Paul's approval and a lawyer's review before publication. Claude is
not a lawyer; the retention periods marked **[legal]** must be set with legal advice.

## 1. What a club's desk records hold about a person

| Record | Personal data | Why it is kept |
|---|---|---|
| booking (app player) | the player's account (name, phone come from the profile) | the booking itself |
| booking (walk-in guest) | the name and phone the desk typed | to recognise and reach the customer about that booking |
| booking note | free text, staff-only (≤ 500 characters) | operational remarks |
| desk ledger | amounts, method, time, the staff member who recorded it, a free-text reason on corrections | the club's accounts |
| drawers | the staff member, counts, a note on a difference | cash reconciliation |
| access log | staff actions on memberships | accountability |

## 2. Retention and erasure, as implemented

- **Booking notes: 400 days after the booking ends**, erased (text gone, row kept). Runs in the existing 15-minute
  worker (`/api/internal/deletions/retry`), after the push retention, in its own 2-second budget, at most 5,000 notes
  per run (idempotent: the rest go next run). A failure is recorded in the database (`club_retention_health`, read on
  the admin page) and reported to monitoring; notes still holding text after 401 days are reported as overdue.
- **An app account closed** (0086's closure): upcoming bookings cancelled, past bookings anonymised ("Former player"),
  each booking marked `customer_removed_at`; its notes' text and the free-text reasons of its ledger rows erased in
  the same transaction; **no new note can be added afterwards** (`customer_removed`), whichever of the two happens
  first (proved both ways with the second call waiting on the first).
- **A walk-in guest's removal request** (no account to close; Campaign IV, WS1): an owner or manager of the club, or
  MatchSlot when the request reaches the platform, ticks **the guest's bookings one by one**. A name or phone never
  decides who someone is: two people can share both. The reason is one of five codes (asked at the desk, by phone, by
  e-mail, through MatchSlot, a legal request); the database makes the reference (`RR-YYYYMMDD-…`). On the ticked
  bookings: name → "Removed customer", phone removed, marked, notes and ledger reasons erased. **Refused** if any ticked
  booking is still ahead or has money open, is another club's, belongs to an account holder (account closure applies)
  or was removed already: then nothing changes at all. The request is recorded **without** the name or phone
  (reference, reason code, who and with what rank, when, the booking ids, counts) and in the access log. After a
  removal, a correction on such a booking takes only a reason from a reviewed list (no free text); an owner can also
  redact a free-text drawer note, ledger reason or access-log reason that holds a name (`club_redact_text`).
- **Identity check (Paul's P4, 12 Dec):** every removal also records **how** the staff member checked that the person
  asking is the person on the ticked bookings, as one of four codes (seen in person; called back on the bookings'
  phone; a reply from an e-mail already known to be theirs; a verified legal request). No document number is ever
  typed or kept. Without a code: `identity_not_verified`, nothing changes.
- **Addresses and request logs (Paul's P2, 12 Dec; a commercial requirement):** a customer's name, phone number, a
  search term and a chosen customer never appear in a website address, so they never reach the hosting provider's
  request logs, browser history or a copied link. Searches and the chosen customer are posted and kept for 30 minutes
  in an HttpOnly, SameSite=Strict cookie limited to the club's workspace path; old addresses carrying them redirect to
  the clean page. Database calls already travel in request bodies; the error monitoring strips query strings. The
  browser journeys record every address requested in a run and fail on any name, phone, search or customer key.
  Exception, for Paul to confirm: the public club finder's `/courts?q=` holds a **town or club** name typed by a player
  (no person), kept so a search can be shared.
- **Privacy hints (Paul's P1):** free-text fields that staff fill (block reason, closure note, invitation note, drawer
  explanation) say "no customer names".
- **Kept on every erasure, never changed:** booking times, courts, status and price; every ledger amount, kind,
  method, timestamp, recorder, request id, reversal link and drawer; the access log. The ledger stays append-only:
  its one allowed change is the reason text → `[removed on request]`, only inside the privacy functions (a
  transaction flag; no signed-in role has UPDATE on the ledger at all), every other column proved unchanged.

### Retention periods: legal review required (Paul's P3, 12 Dec)

The periods above (booking notes 400 days; money history 93 days for staff; the access log, the removal requests and
the ledger kept with the club's records; backups 30 days, BACKUP-POLICY-PROPOSAL-090.md) are **engineering defaults,
not legal positions**. They need review by a lawyer for Lebanon (Law No. 81 of 2018 on electronic transactions and
personal data) and for any foreign customer's law that may apply, before the privacy page is published and before the
first real club. Each is one constant or one worker setting; none is a schema change. Questions for the review:
1. How long may a club keep a walk-in's name and phone after the booking (today: until a removal request)?
2. How long must money records be kept for tax and accounting (today: indefinitely, without the person after removal)?
3. Is 30 days right for encrypted backups that still hold removed names until they expire?
4. What must the privacy page say about the identity check and the removal reference?

## 3. Who sees a person's money history (OD-3, D-M1, D-CU2)

Members of that club only: a receptionist and a manager for the last 93 club days (per booking for a receptionist),
an owner for any period of up to 93 days at a time. A platform admin by status: never (platform money only).

## 4. Privacy policy amendments (proposal; Paul to approve, legal review before publishing)

Add to the policy, in plain words:

1. **Clubs' desk records.** When you book at a club that uses MatchSlot's desk, the club records your booking, what you
   paid at the club and, if you are not a MatchSlot user, the name and phone number you give at the desk. The club's
   staff may add short notes to a booking. These records are the club's; MatchSlot stores them for the club.
2. **Who sees them.** Only that club's staff, by role. MatchSlot's staff do not see a club's internal money records.
3. **How long.** Notes are erased 400 days after the booking. Booking and payment records are kept for the club's
   accounts **[legal: the period the club must keep accounting records]**.
4. **Removal.** MatchSlot users remove their details by closing their account in the app. Anyone else asks the club or
   MatchSlot (privacy contact **[to be set]**); we remove the name and phone from that club's records once nothing is
   owed either way, and keep the amounts and dates the accounts need, without your name.
5. **No calls or messages from the desk records.** MatchSlot does not send SMS, WhatsApp or calls to these numbers.
6. **Maps (0.9.0 app, if the map ships).** The app's map is provided by Apple (iPhone) and Google (Android); they
   receive the area shown on the map. MatchSlot does not store or send your position (Aux, #436, M4).
7. **Service providers' logs.** Our hosting providers keep short technical logs of requests (addresses visited). A club
   searching its customer list by name can leave that search in those logs for the provider's retention period
   **[to confirm or change: OPERATIONS-CAMPAIGN-IV / PRIVACY-CAMPAIGN-IV P-2]**.

### Draft privacy page section (WS21; for legal review, not published)

> **Bookings made at a club's desk.** Clubs that use MatchSlot at their desk record the bookings made there. If you
> book at the desk without a MatchSlot account, the club records the name and phone number you give, the time and
> court, the price, and what you paid at the club. These records belong to the club; MatchSlot stores them for the club
> and its staff see them according to their role. MatchSlot's own staff do not see a club's payment records.
>
> **How long we keep them.** Short notes the club adds to a booking are erased 400 days after the booking. Booking and
> payment records are kept as long as the club must keep its accounts [period: legal advice].
>
> **Removing your details.** If you have a MatchSlot account, close it in the app: your details are removed from every
> club's records. If you booked at a desk without an account, ask the club, or write to [privacy contact]. The club
> removes your name and phone number from the bookings that are yours once nothing is owed either way; the amounts and
> dates stay in the club's accounts without your name.
>
> **What we never do with these records.** We do not send calls, SMS or WhatsApp messages to the numbers clubs record,
> and we do not sell or share them.

## 5. A club leaving MatchSlot (proposal; not implemented; detailed in CLUB-DEPARTURE-PROPOSAL.md, Campaign IV WS20)

1. **Notice and export (30 days [to confirm]):** the club's owner downloads its reports and CSVs (members-only reads).
2. **Day of departure:** the club is unpublished; new bookings stop; upcoming bookings are cancelled by the club with
   the players told (the existing club-cancellation path); every membership is removed (no desk access remains).
3. **Then:** booking notes erased at once; walk-in guests' names and phones replaced as for a removal request; the
   club's ledger, drawers and bookings (without guest identities) kept for **[legal]** for the accounts, readable only
   by MatchSlot on a documented request; then deleted or anonymised further.
4. **Mechanism:** the same steps as the fixture retirement (`supabase/fixtures/dfx-090-club/retire.sql`): memberships
   removed, club hidden, excluded from every read; to be built as a reviewed admin operation only when Paul decides
   the periods above.
