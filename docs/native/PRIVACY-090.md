# MatchSlot 0.9.0: privacy reconciliation, native side (Aux, 11 Dec night; review round 2, item 7)

This document covers:
- what the 0.9.0 app handles;
- where each item lives;
- what the phone keeps;
- how each item is declared.

It ends with the decisions that are genuinely open, kept separate from everything else. The website's privacy page
(`src/app/privacy/page.tsx`) and the store package (`docs/m5/store-package.md`) are Main's. The texts proposed here are
for Main and Paul.

## 1. Data that 0.9.0 club mode adds, and where it lives

| Item | Entered by | Stored | On the phone | Apple manifest type (`app.json`) | Play Data safety |
|---|---|---|---|---|---|
| Walk-in customer name and phone (people who may never use the app) | Staff | Server (`bookings.guest_name/phone`, read through club-scoped functions) | Only in memory while shown. An **unconfirmed** walk-in is held in secure storage until the server answers, and forgotten on account change (`forgetAllWalkIns`) | Name, Phone Number (linked) | Personal info → Name, Phone number |
| App player's name and phone, as shown to staff | The player | Server | Memory only | Name, Phone Number | same |
| Booking notes, staff-written | Staff | Server (`booking_notes`, desk only) | Memory only | Other User Content | App activity → Other user-generated content |
| Payment records: amount, method, void reason | Staff | Server (`club_ledger`, **append-only**) | Memory only. A pending collection is held in the durable store with only `at, booking, cents, id, method, rev, seen, tries`; no name, phone or reason | Purchase History; the reason counts as Other User Content | Financial info → Purchase history |
| Arrival, late arrival, no-show | Staff | Server (`booking_desk_events`, `bookings.arrived_at`) | Memory only | Other Data Types | App activity → Other actions |
| Drawer counts and staff close | Staff | Server (`cash_sessions`) | Memory only | Purchase History / Other Data Types | Financial info → Other financial info |
| Staff role and access log | Server | Server (`club_staff`, `club_access_log`, append-only) | Memory only | User ID, Other Data Types | — |

The manifest already declares every type in this table (`privacyManifest.test.ts`). **0.9.0 needs no new manifest
type.** The store forms and the privacy text must still say that **clubs enter data about their customers**: see §3.

## 2. What was verified on the candidate, by mechanism

| Leak path | Guarantee | Evidence |
|---|---|---|
| Persistent storage | Desk code writes storage only through the context (walk-ins), the durable store (payment ids and amounts) and payments. Notes, customers, history and day lists never write it. No query cache is persisted | `deskPrivacyReview.test.ts` (5) |
| Stale query cache after an **account switch** or sign-out | `queryClient.clear()` when the cache owner changes (`lib/session.tsx`); the desk removes every `["desk"]` query and forgets walk-ins | `deskAccess` (B9), `deskIsolation` I1, I4, I9 |
| Stale query cache after a **club switch** | `selectClub` removes every cached club read | `deskIsolation` I8 |
| Stale query cache after a **revoked membership** | **New in this round.** When the server's membership list no longer contains a club, every cached read of that club (notes, customers, payment reasons, reports) is removed at once, not left until garbage collection. A failed read changes nothing; the desk is closed meanwhile | `deskIsolation` I11 |
| Rank taken from memory | Memberships are read at every entry, with `staleTime 0` and `gcTime 0`. Offline at opening means no club | `deskIsolation` I3, I10 |
| Crash reports | `scrubEvent` and `scrubBreadcrumb` drop note text, request bodies, customer names and phones | `deskNotes`, `deskCustomers`, `crash` tests |
| Players' screens | Staff notes and desk money never reach a player screen | `deskNotes` |
| Account deletion | The app side: sign-out on closure, caches cleared. **The server side is Main's (B7)**: see §3 D2–D3 | — |

## 3. Decisions that are genuinely open (Paul, with Main for the server parts)

| # | Decision | Why it is open | Proposed default |
|---|---|---|---|
| D1 | The privacy text and store forms say that clubs record their customers' names, phone numbers, payments and attendance through MatchSlot, including customers who never install the app; and how such a person asks for removal | `src/app/privacy/page.tsx` describes data people give about themselves, plus staff roles. It does not mention walk-in customers recorded by staff, booking notes or desk payment records | Add a "Data clubs record about their customers" section (Main's page). Removal requests go to the club, or to MatchSlot's contact |
| D2 | At account closure: are the **notes** about that person deleted, or kept and detached from them? (B7) | Notes are staff opinions about a customer. Keeping them after closure needs a reason | Delete them at closure (Main's deletion pipeline) |
| D3 | At account closure: **money records** (`club_ledger`) are append-only accounting records. They cannot be deleted, so the customer's name in them stays | Accounting integrity against erasure | Keep amounts, method and time. Main to confirm whether the name is stored in the ledger row or read from the booking (then the booking's name is detached at closure) |
| D4 | Walk-in customers' data at a club that leaves MatchSlot | Retention is not defined | Out of the initial pilot; decide before a broader launch |

Nothing in §3 is decided by Aux.
