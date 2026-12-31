# 0.8.0 staging authorization register (A5, 8 Dec): one ordered list for tonight

Status: **prepared, nothing executed. No remote action is authorized by this document.** Each row is executed only
after Paul gives that row's own authorization, in this order. A row that fails stops the list: record, and ask.

The exact commit and tree are named in the PR that carries this file and in the qualification report. They are not
repeated here, because a file cannot contain its own commit.

## 0. The release pair (Paul, 8 Dec: #374 is the intended 0.8.0 backend, subject to final qualification)

| | Revision |
|---|---|
| Backend | PR #374, `int/080-r`. The application and database code is at **`bfcdbc13`**. Later commits add only this register (`2aaac88a`) and a test-runner flag (`supabase/tests/api/journey.sh` runs Node with `--experimental-transform-types`, so the app's TypeScript parameter properties load in the API journeys). The exact head commit and tree are in the qualification report and the PR |
| Native | PR #376, `app/080-p0i` **`f5a731f2`** (`mobile/`; the branch head `95e09ff2` changes only Aux's report and evidence: `mobile/` is identical) |
| Integrated tree that is qualified | the backend head, with `mobile/` and `.github/tests/mobile-stage-compat/manual.json` from `f5a731f2`. Commit and tree are in the report |
| Not used | #369 (`1995f5ef`, preserved, superseded), `5ec5fdbc` and `e2cd2380` (earlier #374 heads; Aux's 8 Dec evening package named `5ec5fdbc`, and is re-pinned to the head above) |

Real online payments are off. The review fixes in `bfcdbc13` (a stored page re-checked, one status snapshot) are mandatory before online payment activation. In the pilot they change no screen.

## 1. Expected migration fingerprints (sha256, first 16; unchanged since `5ec5fdbc`)

| File | sha256 |
|---|---|
| 0123_booking_confirmations | c2eee0851880eb31 |
| 0124_push_infrastructure | a7256a44b05ee5a1 |
| 0125_m1_expand | 364c0798c5d3cd9b |
| 0126_m1_restrict | fa973f52861563b1 |
| 0127_booking_cutoff_snapshot | 687ba31a536f6fd5 |
| 0128_staff_book_requests | bcfd384ef24c8253 |
| 0129_availability_api | 58b21fe57054eae9 |
| 0130_price_acceptance | d9eda83114a499e2 |
| 0132_payment_state | 542da5b63ee645df |
| 0133_legacy_booking_expand | 9936889a3da9f4b1 |
| 0134_lock_order_fixes | 053a6a591cf2b36d |
| **0135_push_token_possession** | **6dde2a6eceffd4bf** |
| staged 0136 (not applied tonight) | 9dcb217f91830e37 |

Before step 1, on the branch: `sha256sum supabase/migrations/01*.sql | cut -c1-16` must equal the table. A mismatch stops everything.

## 2. Before Aux may build candidate 7

| # | Gate | Who | Evidence |
|---|---|---|---|
| G1 | Final qualification green on the integrated tree of §0 (door-closed matrix and Aux's integration) | Main + Aux | the qualification report |
| G2 | Aux re-pins his stage and his release requirements to the backend head of §0 (they named `5ec5fdbc`) | Aux | his integration evidence on that pin |
| G3 | Paul authorizes the cut of candidate 7: `app/080-p0i` `f5a731f2` on the backend head of §0, push off, in-app payment off, photos paused | Paul | Aux's authorization sentence, with the backend commit replaced by the head of §0 |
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
| 14 | Push-off verification (read-only) | none (read-only query by Main) | `b080_0135_postcheck.sql` lines | `push_delivery = off`; owner-only guard; `claim_push_work` gated; register and confirm refuse `push_disabled`, forget open; ledger closed to every client role | — |
| 15 | Synthetic device starting states | written OK from Paul (proposed wording: `load device-state fixtures on staging`); Main runs | `mobile/e2e/device-states/load.sh <stage> booking cancellation account-switching game-creation join-requests chat` | the loader prints `verified`; loaded 06:00–20:00 Beirut, just before the sitting | remove every `de…` row afterwards |
| 16 | Candidate 7 installed on the Galaxy A17 and iPhone 11 | — | Aux's `DEVICE-SESSIONS-CORE-080.md` P1–P5 | P1–P5 ticked | uninstall |
| 17 | **Paul may start testing** (core sessions, push off) | — | — | — | — |
| 18 | S1: close the legacy doors | `close the legacy booking doors on staging` | `b080_switch_preflight/postcheck` | 0.7.x answers `update_required`; 0.8.0 and the website still book; walk-ins work; existing bookings readable and cancellable | reopening is a separate reviewed decision |
| 19 | One week's observation (O1) | — | Sentry `update_required` from 0.7.x, website reports | no unexpected caller | — |
| 20 | 0136 | later, its own PR into the folder | — | — | `0136_down` |

**Website at step 4.** The website is the backend head of §0 itself.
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

## 4. Push activation: mandatory gates (none is part of tonight)

Each gate must be closed, with evidence, before anyone sets `push_delivery = on` anywhere:

- **PA-1. P8f (Aux, 8 Dec): simultaneous confirmation.**
  - **The finding:** two claimants answer their challenges for one token at the same instant. Both get `proven`, but the later one stays disabled, so nobody is live.
  - **Status:** it fails closed and no money or data is exposed. Real phones are unlikely to hit it, but it must be fixed and tested before activation.
  - **Proposed fix:** a confirmation whose own row was moved (disabled `token_moved`) while it waited answers `stale`, not `proven`. Alternatively, the last proven claimant is re-enabled. Paul and the reviewer choose.
  - **Tests:** the native harness P8f must PASS (it is a finding today). A database race test asserts exactly one live row after N simultaneous confirmations.
- **PA-2.** A new native build whose privacy manifest says Device ID **linked**, with the App Store Connect and Play answers updated before that build is released. Push is never switched on by an OTA update.
- **PA-3.** Notification icon chosen (A, B or C). Credentials (APNs, FCM, Expo access token) created by Paul.
- **PA-4.** Sender scheduling decided: a Vercel one-minute schedule, or `pg_cron` + `pg_net`.
- **PA-5.** A device pass on the Galaxy A17 and iPhone 11 with one test device first.
- **PA-6.** Expo staging and production projects separated (P-16), so one access token cannot reach both apps.

## 5. Not authorized by anything above

- push activation: `PUSH_ENABLED`, credentials, the delivery switch, a schedule;
- photo uploads;
- real payments, Whish, or any real club on `fee_online`;
- live database steps;
- merges and OTA updates.
