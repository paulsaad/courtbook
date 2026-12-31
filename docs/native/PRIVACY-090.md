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

## 3. Paul's direction (11 Dec night) and where each part stands

| # | Direction | Native side (done on the candidate) | Server and website side (Main) |
|---|---|---|---|
| D1 | Disclose that clubs enter customer information through MatchSlot, including customers without the app: names, phones, bookings, payments, attendance and booking notes, plus how to ask for removal | Nothing to change in the app. The manifest already declares these types | Privacy page text and store forms, Main and Paul. Proposed basis: §1. **Open** |
| D2 | Identifying customer notes are deleted at account closure **or applicable removal** | No note is kept on the phone (§2). Revocation and demotion drop cached notes (§2) | Account closure: **done** (#435 B7 trigger, `booking_notes.sh` N12 with a control). Removal request for a **non-app customer**: **open**; proposed `remove_customer_identifiers` on #435 (7633244885) |
| D3 | Financial and audit integrity kept, unnecessary customer identifiers anonymised; names are not retained merely because the ledger is append-only | Void reasons and drawer notes now say they are permanent and ask for no names or phone numbers (`PERMANENT_TEXT`, test) | `club_ledger` holds no customer name (identity comes through `booking_id`), so anonymising the booking is sufficient. Free text in `reason` / `difference_note`: redaction design asked of Main. **Open** |
| D4 | Club departure, export, access termination and retention rules before commercial launch | — | Design asked of Main. **Before commercial launch, not a pilot blocker** |

### 3a. What was verified natively in the final round
| Leak path | Guarantee | Evidence |
|---|---|---|
| Role **demotion** (manager → receptionist) | Desk reads are keyed by club **and rank**. Every read made at the higher rank (reports, money totals, team) is dropped at once | `deskIsolation` I12 |
| **In-flight** answers and mutation results arriving after a revocation or demotion | A cache guard removes anything that lands under a (club, rank) pair no longer granted, at the moment it lands | `deskIsolation` I13 |
| A rank-gated screen open during a demotion | `requireClub(Screen, area)` sends the user back to the workspace entry | `deskIsolation` I14 |
| Pending sensitive operations | The server decides every operation at the time it runs. A late result is removed by the same guard. Unconfirmed payments hold no personal data and stay with their own account (`deskAccess`) | I13, `deskAccess` |

All three new tests fail without the change.

## 4. The free map (13 Dec, review of p5)

| Item | What happens | Declared |
|---|---|---|
| Map images (style, tiles, fonts, symbols) | The phone downloads them **directly** from `tiles.openfreemap.org`. MatchSlot's servers are not involved. OpenFreeMap receives the phone's IP address and the requested tile addresses, which show the area on screen. When Near me centres the map, that area is roughly where the player is (to the tile, not the rounded point). No account, position, booking or identifier is sent. MapLibre Native has no telemetry | Website privacy page: a new bullet under "What we do not do" and an OpenFreeMap item under "Who can see what" (proposed on #444, for Main and legal review) |
| OpenFreeMap's own policy (privacy notice, updated 11 Dec 2026) | Access logs anonymised, **without** IP addresses. Error logs may include the IP address and the requested address. All logs deleted after 7 days. IP logging may be turned on during a security incident, kept up to 30 days. No cookies or tracking. May use Cloudflare as CDN (Cloudflare's own policy then applies). Servers at Hetzner | Quoted in plain words on the privacy page |
| Apple privacy manifest / App Store label | The app collects nothing new: no data reaches MatchSlot, and a third party the phone contacts directly is not "collection by the developer or a partner SDK" unless the SDK collects data. MapLibre collects none | No change proposed. **Open for legal (L-MAP1):** confirm |
| Play Data safety | Same reasoning: no new data type collected or shared by the app. The Google Maps SDK disclosure that the react-native-maps draft needed (M2 in MAP-090.md) is gone with the key | No change proposed. **Open for legal (L-MAP1)** |

The privacy page's line "The only location information we receive is the approximate location… that Sentry works out"
stays true: OpenFreeMap is not "we". The new bullet beside it says what the map service can infer.
