# MatchSlot 0.9.0 pilot — native: candidate proposal, scope freeze, readiness, device acceptance (Aux, 11 Dec)

Nothing here is authorized or started: no build, no update, no migration, no fixture, no store action. The candidate is
**proposed, not frozen** (mandatory items remain, §A3).

## A. Proposed 0.9.0 staging candidate (WS25)

### A1. Manifest (updated 11 Dec evening; not frozen)
| Field | Value | Note |
|---|---|---|
| **Candidate branch** | `cand/090-app-p1` (draft #432). Code head `657544411336f14639f06ad18a8d35c66edae9aa`, tree `be930a32a9ba569620204a81d8e93de852879150` | Later commits on this branch are documents only (`git diff --stat 65754441 HEAD -- mobile .github supabase src` is empty) |
| Main backend commit | `club/090-integrated` `4856164a` (#423) | drafts 0140–0153 in `supabase/drafts`, plus 0144 last |
| Aux native commit | `club/090-native` `b1e26b9e` (#401) | |
| Integrated tree | `int/090-pilot` `dd3f29ea` (#426, do not merge) | backend + native + one extra CI gate step (s7) |
| Release engineering | #407 `52c572ce`, #408 `e0be5ca5`; both ancestors of the candidate | review package §6 |
| Required migration stage | **s7** (0135 + 0140–0143, 0150, 0145–0149, 0151, 0152, 0153). s8 (+0144) also clean | mobile stage-compat at s7 and s8, website at s7: 0 missing, 0 refused, 0 manual |
| Native version / runtime | **0.9.0**, policy appVersion. 0.7.0 and 0.8.0 are listed as superseded | B1 done |
| Android package / iOS bundle | `app.matchslot.mobile.staging` (staging variant), `app.matchslot.mobile` (live) | unchanged; the build guard checks them |
| Build profiles | `staging` (internal, channel staging) for qualification; `pilot` (store, channel pilot) for live | build numbers from EAS |
| Native capabilities | unchanged from 0.8.0 | no native dependency changed since `b4a7498d` |
| Disabled features | push OFF, online payments OFF | build guard + OTA guard; release bundle scan 103/103 |
| Shared contract | 74 operations; `native_contract.py check` PASS on the candidate | |

### A2. New binary, not an OTA
The 0.9.0 code needs the s7 database and introduces club mode; it must not reach 0.8.0 installs. With the version bumped
to 0.9.0 the runtime changes, so 0.8.0 installs cannot receive it (OTA protections: `docs/native/REVIEW-PACKAGE-407-408-PILOT.md`).
No native module was added, so a 0.8.0 → 0.9.0 OTA would be technically possible if the version were left at 0.8.0: that
is exactly what B1 prevents.

### A3. Outstanding blockers (candidate)
| # | Blocker | Owner |
|---|---|---|
| B1 | ~~Bump app version to 0.9.0~~ **done on the candidate** (`79c8fa63`) | Aux |
| B2 | Staging at s7 (Main's release order; every step authorized by Paul) | Main + Paul |
| B3 | First owners for existing real clubs (0150, OD-1). **Not needed for synthetic staging qualification**: the fixture clubs carry their own synthetic roles | Paul, before real clubs use the desk |
| B4 | #407 checks-only run (signing fit of the live profile) — reviewer confirmation, then Paul | reviewer, Paul |
| B5 | P-PRIV store answer (Device ID) and the 0.9.0 privacy text additions | Paul |
| B6 | Physical-device **Phase A and Phase B** (`DEVICE-ACCEPTANCE-090.md`) on A17 and iPhone 11, both mandatory before the commercial pilot | Paul |
| B7 | D-BN1: notes erased at account closure wired in the deletion pipeline | Main |

## B. Functional scope-freeze register (WS29)
Status words: Impl = implemented; Integ = on the pilot tree against Main's SQL; Tested = unit + local journeys;
Review = draft PR with evidence; Device = awaiting phone verification.
| Feature | Impl | Integ | Tested | Review | Device | Must be in the pilot? |
|---|---|---|---|---|---|---|
| Club entry, club switch, role-limited menus | ✓ | ✓ | ✓ (isolation I1–I10, keys static check) | #401 | Device | yes |
| Dashboard (courts now, arrivals, outside-hours, drawers, money by role) | ✓ | ✓ | ✓ | #401 | Device | yes |
| Calendar: grid, list, courts, dates ±, sport/court, hours, closures, DST | ✓ | ✓ | ✓ | #401 | Device | yes |
| Walk-in, arrival, late arrival, no-show | ✓ | ✓ | ✓ (H, BJ) | #401 | Device | yes |
| Collection (cash/card), drawer open/close | ✓ | ✓ | ✓ (P, BJ, money races) | #401 | Device | yes |
| Payment history + void own payment | ✓ | ✓ | ✓ (HV1–HV12) | #401 | Device | yes |
| Staff daily close (per staff) | ✓ | ✓ | ✓ (SC) | #401 | Device | yes |
| Reports (named periods, custom, court/sport, money by role) | ✓ | ✓ | ✓ | #401 | Device | yes (managers/owners) |
| Customers (search, Arabic digits, history, paging) | ✓ | ✓ | ✓ (C1–C10) | #401 | Device | yes |
| Notes (staff-only) | ✓ | ✓ | ✓ (N) | #401 | Device | yes |
| Shorten | ✓ | ✓ | ✓ (SH1–SH11) | #401 | Device | yes |
| Reschedule proposals (staff + player) | ✓ | ✓ | ✓ (RS1–RS16) | #401 | Device | yes |
| Hours & closures (weekly, dates, series) | ✓ | ✓ | ✓ (H, E) | #401 | Device | yes |
| Team (roles, invitations, removal; no-owner explained) | ✓ | ✓ | ✓ (ST4–ST6, team) | #401 | Device | yes |
| Setup / onboarding view (read-only) | ✓ | ✓ | ✓ (ON1–ON4) | #401 | Device | yes (managers/owners) |
| Owner corrections (refund, waiver, adjustment) | — | — | — | — | — | **website** for the pilot (no seen-revision on `owner_money_entry`; asked Main) |
| Approval / publication / courts / prices / photos | — | — | — | — | — | **website / MatchSlot** by design |
| Staff filter over a date range | — | — | — | — | — | deferred (per day: Daily close) |
| Push, online payments | off | — | proven off | #407/#408 | — | **not in the pilot** |
After the freeze: defects, security, integration and release qualification only.

## C. Pilot readiness register (WS27)
| Item | Class |
|---|---|
| B1–B3, B6 above; s8 on staging; staging device Phase A **and** Phase B pass | **Launch blocker** |
| Booking safety (database exclusion, server decides every booking; stale screens refused) — evidenced | done |
| Financial integrity (idempotent writes, ledger append-only, voids never resent, totals from the server) — evidenced | done |
| Privacy: notes and customer contacts never stored on the phone or in error reports (WS49/WS9 tests); store text update (B5) | **Launch blocker** (B5) |
| Account deletion: unchanged from 0.8.0 (qualified); notes erase at closure (B7) | **Launch blocker** (B7) |
| Profile photos: unchanged 0.8.0 flow; external screening and upload switch stay as configured; enabling photos for the pilot is Paul's decision with screening confirmed on staging | External dependency |
| Push, online payments: OFF and proven off | not a blocker |
| Device Phase B | **Required before the commercial pilot** (corrected 11 Dec night; it was listed as 'before broader launch') |
| Owner corrections on the phone, staff range report | Post-pilot improvement |
| Real-device performance and accessibility (§D items) | Required before broader launch |
| Everything a club needs is possible with the phone plus the website (setup, prices, photos, approval on the website; daily operations on the phone) | confirmed by the scope table |

## D. First 0.9.0 physical-device acceptance (WS26): superseded by `DEVICE-ACCEPTANCE-090.md`
Starting data (staging, after s7, read-only checks by Main): one real-shaped club with an assigned owner, one manager, two
receptionists; four courts in two sports; today's bookings (two app players, three walk-ins), one drawer to open. Phones:
Galaxy A17 (Android) and iPhone 11 (iOS). Accounts: Owner O, Manager M, Receptionist R1 (A17), Receptionist R2 (iPhone),
Player P (either phone). Every step says what the screen shows; "Main" marks a read-only database check by Main.

### Phase A — critical smoke (both phones, ~45 min) — superseded: see DEVICE-ACCEPTANCE-090.md
| # | Who | Do | Expect on screen | Main |
|---|---|---|---|---|
| A1 | — | Install 0.9.0 staging, open | MatchSlot Staging, version 0.9.0, no crash | — |
| A2 | P | Sign in, book a court, cancel it | Booked, then Cancelled; price as quoted | booking row status |
| A3 | R1 | Profile → Club workspace | Only the assigned club; Receptionist | — |
| A4 | R1 | Calendar: Today, List | Today selected and visible; state words on every line | — |
| A5 | R1 | New booking (walk-in) on a free time | Booked; appears on R2's calendar within a minute | one booking, no overlap |
| A6 | R1 | Open it after its start → Mark arrived | "Arrived HH:MM · registered by you" | arrived_by = R1 |
| A7 | R1 | Open drawer (float 20) → collect cash for A5 | Collected; still owed Nothing | ledger 1 payment |
| A8 | R1 | Close drawer, counted = expected | "The count matches"; Daily close shows expected, counted, difference 0 | drawer closed |
| A9 | R1→P | Sign out, sign in as P | No club data visible; no club workspace | — |

### Phase B — complete operations — superseded: see DEVICE-ACCEPTANCE-090.md (mandatory before the commercial pilot)
| # | Who | Do | Expect | Main |
|---|---|---|---|---|
| B1 | M | Propose a new time to P's booking | P sees the banner and both times; booking unchanged until P accepts | proposal open |
| B2 | P | Accept on the iPhone, then tap Accept again | Moved once; second tap says the same outcome | one move |
| B3 | R1 | Shorten a 90-min walk-in by 30 min (unpaid) | New end; price is the server's | booking_changes row |
| B4 | R2 | Collect card on a booking, then void it with a reason | Payment listed, void under it; owed again | one void |
| B5 | R1 | Try to void R2's payment | Button not offered; if forced: "Only the person who recorded…" | nothing |
| B6 | M | Reports: Today, Last week, Dates… | Basis line; money only within the manager window | — |
| B7 | M | Team: invite a receptionist; remove R2 while R2 has the club open | R2's next action is refused and the club closes | R2 not staff |
| B8 | R1 | Find: "+961 3", then three more digits; Arabic digits | Hint, then results; same results with ٠٣ | — |
| B9 | M | Hours: add a special closed date with an existing booking | The check lists the booking; it stays, flagged "outside current hours" | — |
| B10 | R1 | Notes: add, then withdraw | Note listed, then withdrawn (who/when kept) | — |
| B11 | R1 | Airplane mode during a collection, then back online | "may have been recorded"; after reconnect the screen settles to one payment | one payment |
| B12 | R1/R2 | Both open the same booking; R2 collects | R1's screen says someone else changed it; R1's collect is refused | — |
| B13 | both | Large text (max), screen reader on calendar and Money | Nothing cut off; amounts and states read aloud | — |
| B14 | both | Rotate, background 10 min, return | Calendar refreshes; nothing stale claimed as free | — |
Android and iOS are grouped per row (same accounts, one phone each); everything is reversible except bookings and ledger
rows, which are staging data.

## E. Product decisions to record
| # | Decision | Recommendation |
|---|---|---|
| D-DC1 | Blind drawer count (expected shown only after closing) | keep (cash-control practice) |
| D-OC1 | Owner refunds/waivers/adjustments on the phone | website for the pilot until a seen-revision exists |
| D-SH2 | A shortened booking's linked game notice reads "moved" | acceptable; Main may reword "changed" |
| D-ON1 | Club setup read-only on the phone; approval/publication by MatchSlot on the website | keep |
| D-WK1 | Reports' week = Monday–Sunday | confirm with Paul |
| D-V1 | 0.9.0 is a new binary (version 0.9.0), never an OTA to 0.8.0 | required |
