# Overnight qualification, 13 Dec — WS6, WS12–WS17 (Main)

Measured = run tonight or cited run with its file. Assumed = stated as such. Nothing touched staging or live.

## WS6 — transition matrix

Components: website A (0.8.0, deployed staging line / candidate 9), website B (0.9.0, #441 line); app 0.8.0 (build 3/4 +
OTA `31002d48`), app 0.9.0 (Aux candidate); database 0135, intermediate 0136–0148, 0149.

| Website / app ↓  database → | 0135 | 0136–0148 (during promotion) | 0149 |
|---|---|---|---|
| Website A | **supported** (today) | **supported** — 0 missing / 0 regression at every stage (static), 0.8.0 smoke+cancel pass at every stage (behaviour) | **supported** (same evidence) |
| Website B | **prohibited** — stage-compat: 60 calls missing (red by design); deploying B first breaks the club portal | **prohibited** | **supported** after the DB reaches 0149 |
| App 0.8.0 | **supported** | **supported** — 0/0/0 at every stage for `b4a7498d` and `31002d48` | **supported** |
| App 0.9.0 | **prevented** — the build and OTA guards refuse to build or publish a 0.9.0 app for an environment whose recorded stage is below 0149 (they act at build/publish time, not inside an installed app) | **prevented** (same guards) | **supported** (0/0/0 with p7's `manual.json`; p8 attested from a fresh 0135 build) |

Scenarios:
- **DB ahead of website** (0149 with website A): supported — the normal state between promotion and website deploy.
- **DB behind website** (website B on 0135–0148): prohibited. Stop condition: never deploy `staging-web` = B before the
  0149 postcheck is OK.
- **Android before iOS / iOS before Android**: either order; the server does not tell platforms apart, both 0.8.0
  builds are supported at every stage, and 0.9.0 builds only appear after 0149.
- **One phone still on 0.8.0** after 0.9.0 is out: supported indefinitely (no legacy door reopened; 0.8.0 paths
  checked at 0149).
- **Interrupted deploy** (Vercel build fails or half-rolls): Vercel serves the previous build until a new one is ready;
  staging-web stays A. Interrupted DB step: rolled back or settled (I1/I2, X12).
- **Website rollback** (B → A) at 0149: supported (A works at 0149).
- **Delayed store release**: supported (0.8.0 works at 0149).

Invariants across every cell (evidence: quote acceptance — reserve_quoted refuses an unaccepted price at every stage,
smoke S1/S2 and the price journey; no duplicate booking — the exclusion constraint is in every stage and contention
C1 N=10; no club-only data to players — access matrix and route matrix 441 answers, player rank 0 refused on every
club path).

**Release order (staging):** 1) fixtures dfx-080 gone (done); 2) promotion PR merged into int (Paul); 3) 0136 … 0149,
one approved run each, postcheck OK before the next; 4) website B to `staging-web` (reviewed commit, `deployed_accept`
not authorized → Paul's own smoke on staging); 5) 0.9.0 staging builds (Aux), then OTA only for compatible changes.
**Stop conditions:** any preflight/postcheck row not OK; a run's commit ≠ the approved commit; `check` showing a
schema difference not on the known list; any 0.8.0 check failing at a stage; Website B deploy before 0149.

## WS12 — untested intersections

Every pair asked for maps to an existing deterministic suite (`docs/club/090/QUALIFICATION-CAMPAIGN-IV.md` table), with
these specifics:

| Pair | Covered by |
|---|---|
| booking vs hours change / closure / walk-in / cancellation | hours_races H-A/H-B; matrix_races X9, X4–X6; contention C2 |
| cancellation vs payment / refund; refund vs void | matrix_races X3, X4 |
| drawer close vs payment | money_races R2a–c |
| staff removal vs financial write; demotion vs customer deletion | perm_races P-A/P-B; privacy_races W1–W11 |
| closure vs pending booking | hours_races (desk move into a closed day); pending online holds exist only in simulated mode (online payment off) |
| lost response vs repeat | payment_idem; staff_book_req request ids; desk_request_outcome; API A2/A3/A5 |
| quote expiry vs replay | quotes carry no expiry; a replay with a changed price → `price_changed`, with a reused token → `token_reused`/replay (API A2–A4, smoke) |
| currencies | one currency (USD) everywhere; no conversion path exists |
| timezone boundaries; midnight during financial operations | money_window_time (faketime instants incl. midnight, DST); staff_close F2 (one second either side of the club's midnight) |

Two pairs analysed without a new test: **booking vs concurrent price change** — reserve_quoted books only at the price the
player accepted; a rule committed during the reservation never changes that booking (the player accepted that price),
and the next quote shows the new one: no invariant at risk. **Closure vs a pending hold** — holds expire; close_club
and hours changes that would strand bookings are refused (`bookings_outside_new_hours`) until those bookings are handled (hours_races).
**No additional gap found; no artificial test added.** (WS10's F-R1 is a revocation gap, reported there.)

## WS13 — capacity (measured earlier; not re-run tonight)

| Load | Result | Source |
|---|---|---|
| Pilot size (club090: 2,136 bookings), 2 searches + 2 writers | search p95 39 ms; no errors | customers_load.sh |
| Pilot size, 8 simultaneous searches | PASS | customers_load.sh |
| Scaled (85,000 bookings), 1 reader | full search 248 ms | customers_load.sh |
| Scaled, 8 searches + 2 writers, 2 CPU cores | full search p95 1,382 ms; **desk writes ≤ 172 ms p95**; 0 errors, 0 timeouts | F-P1 |
| Sustained 1 h, 4 profiles | clean | Campaign IV |
| Contention N = 2, 5, 10 per scenario | invariants hold, lock order proven | contention.sh |

Findings: searches are CPU-bound and do not hold locks that block writes (writes stayed ≤ 172 ms while searches
queued); pagination is server-side (`club_customers` paged, 0151); a timeout (Supabase statement timeout) fails the
search alone, read-only, nothing to recover. **No optimisation proposed** (none measured as needed at pilot size).
Monitoring thresholds for the pilot: desk write p95 > 500 ms; any `statement timeout` from `club_customers`/
`club_find_bookings`; database CPU > 70 % for 10 min; lock waits > 1 s (pg_stat_activity); deletion worker heartbeat
older than 30 min.

## WS14 — 0.9.0 acceptance fixtures (design only; no loading authorized)

Base: `dfx-090-club.1` generation g<N> (two clubs, nine sign-ins: owner, manager, two receptionists, players), loaded
only at 0149 (now enforced: R8), never alongside dfx-080 (R7 both ways), every row tagged by generation, retired by
`club_fixture_090_retire`; census v2 before load and after retire (T2c).

| # | Scenario | Who on the phone/website | Paul's steps | Expected | Evidence |
|---|---|---|---|---|---|
| 1 | Price change between quote and confirm | player + manager | player opens the sheet; manager changes the base price; player taps Reserve | "price changed, nothing booked", then Accept books at the new price | booking price = accepted |
| 2 | Confirmed reservation, response lost | player | staging build's **lost-response switch** (below) on; Reserve | app says "checking…", finds the booking by its token, shows it once | one booking |
| 3 | Failed reservation, response lost | player | switch on; reserve a slot another player holds | app shows "not booked" after checking | zero bookings |
| 4 | App restarted with an unresolved request | player | switch on; Reserve; force-quit; reopen | app resolves the pending token on start | one or zero, shown |
| 5 | Two phones, same slot | two players | Reserve together | one booked, the other "taken" | one booking |
| 6 | Walk-in vs player | receptionist + player | same slot at once | one wins | one booking |
| 7 | Permission removed during a write | owner + receptionist | owner removes the receptionist while she records a payment | payment kept or refused, never half; next action refused | ledger consistent |
| 8 | Owner vs manager money | owner, manager | each opens money screens | manager: 92 days; owner: all; waivers/refunds owner only | screens |
| 9 | Receptionist limits | receptionist | try invite, settings, refund | refused with a plain message | — |
| 10 | Player opens admin/club pages | player | open club portal URLs | not found / refused | route matrix |
| 11 | Closure vs booking | manager + player | manager closes a day while player books it | one of: closure refused (bookings exist) or booking refused | — |
| 12 | Refund/void replay | owner | double-tap refund; then void | one refund; void refused (`refunded_ask_owner`) | ledger |
| 13 | Drawer reconciliation | receptionist, owner | open, take cash, close with a counted difference | difference recorded; owner sees it | staff close |
| 14 | Customer data removal | manager | remove a guest's details | name/phone gone, money rows kept | customers |
| 15 | Notification / icon badge | player | with push OFF: in-app counters only | counters correct; no system notification | — |
| 16 | Map positions / availability | player | open Map on fixture clubs | pins at their coordinates; List always available | — |

**Deterministic lost response, without developer tools:** a switch compiled **only into the staging app variant**
(`APP_VARIANT=staging`), visible only when signed in as a dfx-090 fixture account (`df09…` ids), that makes the app
discard the server's reply to the *next* booking call after the server answered, then run the normal recovery
(find by token). It cannot affect real accounts (not in the live build; refused for non-fixture ids) or clubs (it
changes nothing on the server). Owner: Aux (native) — **new test mechanism, needs Paul's approval** (scope is closed for
discretionary features). Without it, scenarios 2–4 fall back to airplane mode at the moment of tapping (not
deterministic).
Before/after audit: census v2 before load and after retire must PASS with `compare_census_v2.py`; fixture rows are
counted transitively.

## WS15 — push server readiness (push stays OFF)

Existing evidence: `docs/push/PUSH-ACTIVATION-ROLLBACK-090.md` (activation, credentials, schedule, queue, retries,
dedup, invalid tokens, possession challenges, ordering, account switching, revoked sessions, closure, badge clearing,
preferences; physical-device plan D1–D7; emergency disable).

Added tonight:
- **push_events while OFF (reconciled with WS1):** marks are written by triggers on notices, messages, members, hides
  and games whether or not push is on; nothing consumes them while the sender is off; `push_maintenance` (every 15 min
  on the deletion-retry schedule) deletes marks older than 1 day. So marks **legitimately disappear** after 24 h
  while OFF; this is the WS1 mechanism. Bounded: at most one day of marks; `push_outbox` stays empty (only the
  sender fills it); `push_accounts` is written only by the sender.
- OFF means: no external delivery (`PUSH_ENABLED` unset → the send route answers `skipped`; no sender schedule exists);
  devices may still **register** (confirm_push_token) — expected, they need a binding before activation; no
  cross-account delivery possible while nothing is sent.
- **Backlog at activation (finding P-1):** the first sender run will alert, for each bound device, notices and chat
  messages from the **last 24 h** created after that device's first bind. Not stale beyond 24 h, but a burst. Before
  activation, measure it read-only:
  `select count(*) from notifications n join push_devices d on d.profile_id = n.profile_id where n.read_at is null and n.created_at > now() - interval '24 hours' and n.created_at >= d.owner_since;`
  Accept it, or activate at a quiet hour after reading the count.
- Order: phone credentials (APNs, FCM) → staging build with the Push capability → device qualification D1–D7 →
  sender credentials (server-only) → sender schedule (reviewed commit) → watch 24 h. Emergency disable: remove
  `PUSH_ENABLED` (next call `skipped`), then the schedule; tested in the rollback document.

## WS16 — legal and privacy handoff

The pages carry their own state: `LEGAL_STATUS = "draft"` shows "Draft for review, not yet in force"; every unfinished
sentence is marked `Decision needed`, `Legal review` or `Proposed wording`; the app's release gate
(`mobile/scripts/check-legal-pages.mjs`, `legal-release-gate.test.tsx`) refuses a live build or update while a linked
page is draft or still marked. **Nothing here is legally approved.**

| Topic | Implemented | Decided | Wording state | Lawyer question |
|---|---|---|---|---|
| Operator name, address, jurisdiction | — | open | `Decision needed` (privacy, terms) | which entity; governing law and courts |
| Account deletion | yes (one confirmation, worker, 30-day aim) | yes | `Legal review`: "within 30 days", "for the period the law requires" | retention duties for booking/payment records |
| Cancellation and refunds (pay at the club) | yes (cut-off, club-caused cancellations) | yes | terms: in-app payment rules `Decision needed` | consumer-law wording for refunds |
| Payments disabled | yes (no online payment offered while off) | yes | privacy: `Proposed wording` for future card handling | — |
| Phones, walk-in customer data recorded by clubs (0.9.0) | yes (club_customers, guest removal) | yes | **not mentioned** on the privacy page | who is controller for walk-in data (club vs MatchSlot); notice to walk-ins |
| Staff access to customer data (0.9.0) | yes (rank-based, recorded log) | yes | privacy mentions staff (4) but not the 0.9.0 money/customer workspace | — |
| Platform admin access | yes (read-only, D-A1; recorded for the desk, F-A1 for lists) | yes | privacy mentions admin access | lawful basis for support access |
| Retention: booking, payment, club money records (ledger is append-only) | partly (93-day staff window D-M1; ledger kept) | partly | `Legal review` ("how long past bookings and payment records are kept"); club money **not mentioned** | retention periods for financial records |
| Notification permissions | yes (push OFF) | yes | **not mentioned** | — |
| OpenFreeMap (app map) | yes | yes | added by Aux (p8), `Legal review` on how to describe it | — |
| Approximate location (Near me on the device; Sentry city) | yes | yes | described | — |
| Profile photos | paused | — | `Legal review` | — |
| Under-18 accounts | age gate | yes | `Proposed wording` | — |

Production must not show staging wording or placeholders: the release gate enforces it for the app; for the website,
`LEGAL_STATUS` must be set to `final` with a date in the reviewed commit that goes to production, and `legal.test.tsx`
then fails on any remaining mark. Legal pages approved **before** store submission (the gate makes this a hard stop).

## WS17 — a simulated operating day (owner's view)

Every routine action has a screen (web and/or app; RPC names verified in the trial integration tree):
courts and prices (`set_club_base_prices`, web), hours (`club_set_hours`), invite staff (`create_club_invitation`,
`revoke_club_invitation`), roles (`club_set_role`), remove staff (`club_remove_member`), bookings (`desk_bookings`),
walk-ins (`staff_book_req`), arrivals/late arrival (`register_late_arrival`, app), desk payments
(`record_reception_payment`), void (`void_reception_payment`), cancellations (`club_cancel_booking`), closures
(`close_club`, `staff_block_series`), customer history (`club_customer_bookings`), drawers (`open_cash_session`,
`close_cash_session`, `owner_close_cash_session`), totals and outstanding (`club_period_totals`, `club_overview`,
`club_staff_close`), corrections (`owner_money_entry`: adjustment, waiver, refund — web), guest data removal
(`club_remove_guest_details`, web).

| Incident | What the owner does (no SQL) | Gap? |
|---|---|---|
| Outage < 2 h | paper list; enter the walk-ins afterwards (allowed up to 2 h after their start, 0071) and record payments | — |
| **Outage > 2 h** | walk-ins that started more than 2 h ago **cannot be entered** (`walk_in_too_old`: 0071, and 0128 for `staff_book_req`), so their cash cannot be attached to a booking; `owner_money_entry` needs a booking | **G-17a (pilot gap):** needs a decision: allow the owner to enter today's past walk-ins until the club day ends, or accept paper records for outages |
| Repeated request after a timeout | the desk shows the outcome of the earlier request (`desk_request_outcome`); retrying with the same request is answered once | — |
| A booking "did not appear" | desk history (0152) and the request outcome; refresh | — |
| Court unavailable | block the court (series if needed); bookings in the way are listed and cancelled as club-caused | — |
| Staff member removed | Remove (next call refused) | F-R1 if the person is closing their account |
| Incorrect price charged | owner adjustment or waiver (web) | — |
| Duplicate payment | void (receptionist, same day) or owner refund | — |
| Guest asks for deletion | remove guest details (web) | — |
| Notification failure | none to do (push off; in-app notices); support checks `notices_health` | — |
| Drawer mismatch | close with the counted amount; the difference is recorded; owner reviews | — |
| Owner wants to see who accessed the club | **no screen** for `club_access_log_list` (the function exists) | G-17b (minor): read-only screen, or support reads it |

Support instructions (owner-facing, plain): `docs/club/090/PILOT-OPERATIONS-RUNBOOK-090.md` covers daily close, voids,
refunds and drawers; add G-17a's outcome once Paul decides.
