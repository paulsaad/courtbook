# 0.8.0 staging authorization register (A5, 8 Dec): one ordered list for tonight

Status: **prepared, nothing executed. No remote action is authorized by this document.** Each row is executed only
after Paul gives that row's own authorization, in this order. A row that fails stops the list: record, and ask.

The exact commit and tree are named in the PR that carries this file and in the qualification report. They are not
repeated here, because a file cannot contain its own commit.

## 0. Which backend

| Option | Backend | Difference |
|---|---|---|
| **R (recommended, if its qualification is green)** | the successor of #369 (`int/080-r`, draft PR) | #369 plus: A1 (registration refused while push is off), A2 (exact payment-page hosts on the website), A3 (interruption-test harness only), A4 (privacy text). 0135 changes again (it has never been applied anywhere) |
| Q | #369 `1995f5ef`, tree `a322064a` | as qualified this morning; a modified client can still register a device while push is off (PO-f); the website still accepts any https payment page host (the app refuses it) |

Real online payments are off in both, so A2 changes nothing a player can do tonight. A1 removes stored device data that the privacy answers would otherwise have to cover.

## 1. Expected migration fingerprints (sha256, first 16; the workflow and postchecks compare them)

| File | R | Q |
|---|---|---|
| 0123_booking_confirmations | c2eee0851880eb31 | same |
| 0124_push_infrastructure | a7256a44b05ee5a1 | same |
| 0125_m1_expand | 364c0798c5d3cd9b | same |
| 0126_m1_restrict | fa973f52861563b1 | same |
| 0127_booking_cutoff_snapshot | 687ba31a536f6fd5 | same |
| 0128_staff_book_requests | bcfd384ef24c8253 | same |
| 0129_availability_api | 58b21fe57054eae9 | same |
| 0130_price_acceptance | d9eda83114a499e2 | same |
| 0132_payment_state | 542da5b63ee645df | same |
| 0133_legacy_booking_expand | 9936889a3da9f4b1 | same |
| 0134_lock_order_fixes | 053a6a591cf2b36d | same |
| **0135_push_token_possession** | **6dde2a6eceffd4bf** | a859537afe5a268c |
| staged 0136 (not applied tonight) | 9dcb217f91830e37 | same |

Before step 1, check the file on the branch:

```bash
sha256sum supabase/migrations/01*.sql | cut -c1-16
```

The output must equal the table. A mismatch stops everything.

## 2. Before Aux may build candidate 7

| # | Gate | Who | Evidence |
|---|---|---|---|
| G1 | Paul chooses the backend (R or Q) | Paul | one line in the PR |
| G2 | Aux's integration on that backend is all PASS or CAUGHT, apart from the release manifest | Aux (Main checks) | `integrate-080.sh` on a stage pinned to that commit, with the evidence file |
| G3 | Paul authorizes the cut of candidate 7: `app/080-p0h` (`mobile/`) on that backend | Paul | "cut candidate 7" |
| G4 | The EAS project has neither `EXPO_PUBLIC_PUSH` nor `EXPO_PUBLIC_FEE_PAYMENTS` set | Paul | screenshot of expo.dev → courtbook → Environment variables |
| G5 | Paul authorizes the EAS **staging** build, both platforms, internal distribution, no OTA | Paul | "build candidate 7 for staging" |

The app needs 0130 to book, and 0132 for the payment-state rules. So candidate 7 is tested only after B6 below. It may be **built** earlier.

## 3. Staging, in order (each row: its own authorization; preflight before, postcheck after)

Staging today: 0122, legacy door n/a (0133 not applied), push not configured.

| # | Action | Authorization phrase (typed exactly) | Preflight / postcheck | Must show | Recovery |
|---|---|---|---|---|---|
| 0 | Backup verified (`db-backup.yml`), restore rehearsal current | backup run (Paul) | — | backup listed under 12 h old | — |
| 1 | 0123 | `apply 0123 booking confirmations on staging` | workflow's own | all OK; `booking_confirmation_health` owed 0 | `0123_down` |
| 2 | 0124 | `apply 0124 push infrastructure on staging` | `push_0124_preflight/postcheck` | Q1–Q8 OK; the sender is not scheduled; `PUSH_ENABLED` unset | `0124_down` |
| 3 | 0125 | `apply 0125 m1 expand on staging` | `m1_0125_*` | OK | `0125_down` (only before step 5) |
| 4 | Website to staging-web | Vercel promotion (Paul's "go") | `deployed_accept` with the commit | `/api/health/m1` answers `switched` | redeploy the previous website |
| 5 | 0126 | `apply 0126 m1 restrict on staging` | `m1_0126_*` + probes | the served website answered `switched` 3 times from one deployment; postcheck OK | forward only (`0126_forward_fix.md`) |
| 6 | 0127 | `apply 0127 booking cutoff snapshot on staging` | `b080_0127_*` | OK | `0127_down` |
| 7 | 0128 | `apply 0128 walk-in request ids on staging` | `b080_0128_*` | OK | website first, then `0128_down` |
| 8 | 0129 | `apply 0129 availability api on staging` | `b080_0129_*` | OK | `0129_down` |
| 9 | 0130 | `apply 0130 price acceptance on staging` | `b080_0130_*` | OK | `0130_down` (the website then fails closed) |
| 10 | 0132 | `apply 0132 payment state on staging` | `b080_0132_*` | OK | `0132_down` |
| 11 | 0133 | `apply 0133 legacy booking expand on staging` | `b080_0133_*` | OK; the door stays **open** | `0133_down` |
| 12 | 0134 | `apply 0134 lock order fixes on staging` | `b080_0134_*` | OK | `0134_down` |
| 13 | 0135 | `apply 0135 push token possession on staging` | `b080_0135_*` | OK, including **push-off verification** (below) | `0135_down` |
| 14 | Push-off verification (read-only) | none (read-only query by Main) | `b080_0135_postcheck.sql` lines | `push_delivery = off`; owner-only guard; `claim_push_work` gated; (R only) register and confirm refuse `push_disabled`, forget open; ledger closed to every client role | — |
| 15 | Synthetic device starting states | written OK from Paul (proposed wording: `load device-state fixtures on staging`); Main runs | `mobile/e2e/device-states/load.sh <stage> booking cancellation account-switching game-creation join-requests chat` | the loader prints `verified`; loaded 06:00–20:00 Beirut, just before the sitting | remove every `de…` row afterwards |
| 16 | Candidate 7 installed on the Galaxy A17 and iPhone 11 | — | Aux's `DEVICE-SESSIONS-CORE-080.md` P1–P5 | P1–P5 ticked | uninstall |
| 17 | **Paul may start testing** (core sessions, push off) | — | — | — | — |
| 18 | S1: close the legacy doors | `close the legacy booking doors on staging` | `b080_switch_preflight/postcheck` | 0.7.x answers `update_required`; 0.8.0 and the website still book; walk-ins work; existing bookings readable and cancellable | reopening is a separate reviewed decision |
| 19 | One week's observation (O1) | — | Sentry `update_required` from 0.7.x, website reports | no unexpected caller | — |
| 20 | 0136 | later, its own PR into the folder | — | — | `0136_down` |

**Website at step 4.**
- **R:** the website is the successor commit itself.
- **Q:** it is #369's commit.
- Between steps 4 and 9, the website's own booking **fails closed**: without 0128 and 0130 it refuses rather than booking unprotected (FINDINGS-7DEC F20). It reads availability with the fallback (0129). The 0.7.x app keeps booking through the open door. This is acceptable on staging with test accounts. On live, a separate decision is needed: steps 4–9 back to back, or an A website.
- `NEXT_PUBLIC_UNQUOTED_BOOKING` and `NEXT_PUBLIC_DESK_LEGACY_BOOKING` must be **unset**.

**Stop conditions at every row:**
- any preflight or postcheck row not OK;
- a hash mismatch;
- CI not green at the exact commit;
- the website serving staging is not the expected commit.

Stop, record, ask. Never retry with a change.

**Interrupted step.** The workflow reports the transaction's state from the database itself (`txid_status`):
- **committed:** the step is applied. Run its postcheck. Never re-run the step.
- **aborted, or never connected:** nothing was applied. Re-run the same step with the same phrase.
- **unknown:** stop. Main reads `staging_meta.applied` and the postcheck read-only.

This is rehearsed locally by `live-db-interrupt.sh` (I0–I5) and `staging-080b-steps.sh`.

## 4. Not authorized by anything above

- push activation: `PUSH_ENABLED`, credentials, the delivery switch, a schedule;
- photo uploads;
- real payments, Whish, or any real club on `fee_online`;
- live database steps;
- merges and OTA updates.
