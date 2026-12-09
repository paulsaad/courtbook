# 0.8.0 release dependency graph (8 Dec, successor to 080-RELEASE-7DEC)

Status: **proposal for independent review.** Nothing in this document is merged, migrated remotely, deployed, configured, built or activated.

The integrated candidate is `int/080-8dec`. It is #355 plus #357 (0132, 0133) plus the WS4 test repairs, and it is not a release branch. #355 and every earlier candidate are unchanged.

## 1. Hard rules (Paul's constraints, enforced where possible by the database)

| Rule | Enforced by |
|---|---|
| No real staff account operates before the M1 sequence is complete (0125 → switch → 0126) | Release gate A3; 0126's preflight checks the served website |
| No commercial online payment before accepted-price **and** payment-state enforcement | **Database:** no real club can be set to `fee_online` while the legacy door is open (0133 trigger). **Gates:** B5 and the switch. Real provider code is not on any branch. |
| Unsupported clients get a named refusal, never an unsafe booking | 0133 doors (`update_required`); 0.8.0 app fails closed without 0130 or 0132 |
| Adoption figures never decide | The switch is a reviewed step, not a usage threshold |

## 2. Allocation (A/B/C/D, revised)

| | Release | Migrations | Website | App | Mandatory before |
|---|---|---|---|---|---|
| **A** | 0.8.0 core: confirmations, push infrastructure (inert), read rules, M1 | 0123 → 0124 → 0125 → **switch website** → 0126 | A website (M1 switch) | 0.7.x OTA 2 keeps working; 0.8.0 later | any real staff account |
| **B** | pilot safety: cutoff, walk-in ids, availability, **price acceptance, payment state, legacy doors** | 0127 → 0128 → 0129 → 0130 → **0132 → 0133** | B website (`int/080-8dec`) | 0.8.0 (Aux #354, cut after this) | real clubs taking bookings commercially (B3 below) |
| **Switch** | close the legacy doors | none: a reviewed `app_settings` step | — | 0.7.x can no longer book | any real club on `fee_online` |
| **C** | photo activation | none | — | — | uploads (still paused); Google Cloud M1–M7 (runbook rev 3 §13) |
| **D** | club management (#321, #335) | not integrated | — | — | its own decisions |
| later | 0136 restrict | staged (`supabase/staged/`) | — | — | after the switch is accepted and the suites are moved to `reserve_quoted` |

**Is any B item mandatory before A is used by pilot clubs?**

| B item | Mandatory before A with real clubs? | Why |
|---|---|---|
| 0130 + 0132 + 0133 + switch | **Yes, before any online payment.** For pay-at-club, 0130 is strongly recommended (B3). | Without 0130 a booking can be recorded at a price the player never saw. Without 0132 a second charge can start while the first is unknown. |
| 0128 walk-in request ids | Recommended before reception staff record walk-ins | Without it, a walk-in whose answer is lost can be entered again on another court. The exclusion constraint stops only the same court and time. |
| 0127 cutoff snapshot | Before any refund depends on the cutoff (online court payments or credits) | For fee-only and pay-at-club, the player's own cancellation keeps the fee (D1), so the cutoff moves no money |
| 0129 availability | No | Performance and reads only; the app falls back |

**Recommendation (decision B3 for Paul).** Treat A + B + the switch as one pilot gate. A alone is enough for staging tests with test accounts only.

## 3. Exact order

| Step | What | Environment | Phrase or gate | Undo |
|---|---|---|---|---|
| A1 | 0123 | staging | `apply 0123 booking confirmations on staging` | `0123_down` |
| A2 | 0124 | staging | `apply 0124 push infrastructure on staging` | `0124_down` |
| A3 | 0125 | staging | `apply 0125 m1 expand on staging` | `0125_down`, only before the switch |
| A4 | A website (M1 switch) to staging-web | staging | Vercel promotion (Paul) | redeploy the previous website **only before A5 (0126)**; after it, recover forward with an M1-switched build (F-UD1) |
| A5 | 0126 | staging | `apply 0126 m1 restrict on staging`, and the served website answers `switched` | forward only (`0126_forward_fix.md`) |
| B1 | 0127 | staging | `apply 0127 booking cutoff snapshot on staging` | `0127_down` |
| B2 | 0128 | staging | `apply 0128 walk-in request ids on staging` | `0128_down` with the M1-switched website kept (never a pre-M1 website after 0126; walk-ins refuse meanwhile) |
| B3 | 0129 | staging | `apply 0129 availability api on staging` | `0129_down` |
| B4 | 0130 | staging | `apply 0130 price acceptance on staging` | `0130_down` (the website then fails closed) |
| B5 | 0132 | staging | `apply 0132 payment state on staging` | `0132_down` (0.8.0 then blocks fee-online, failing closed) |
| B6 | 0133 | staging | `apply 0133 legacy booking expand on staging` (the door stays open) | `0133_down` |
| B7 | B website to staging-web | staging | Vercel promotion. `NEXT_PUBLIC_UNQUOTED_BOOKING` and `NEXT_PUBLIC_DESK_LEGACY_BOOKING` must be **unset** | redeploy the A website (the B migrations stay; they are additive) |
| B8 | 0.8.0 app build and its acceptance | staging | Aux; build authorization (Paul) | OTA or the previous build |
| S1 | **switch** (`legacy_booking = refused`) | staging | its own phrase (workflow step to add, §6) between `b080_switch_preflight` and `_postcheck` | set `allowed` again (reviewed step) |
| S2 | real club on `fee_online` | staging, then live | only after S1, a real provider, and decisions G1/G2 | `set_club_payment_mode(at_desk)` |
| R1 | 0136 | later | its own PR into the folder | `0136_down` (does not reopen the door) |

Live repeats A, B and S **after** staging acceptance, with live phrases. `live-db.yml` has no steps above 0112 yet (§6).

## 4. Compatible app versions at each step

| Database at | 0.7.x / OTA 2 | 0.8.0 (#354) | A website | B website |
|---|---|---|---|---|
| 0122 (staging today) | ✓ | refuses to book (no 0130) | — | — |
| A1–A3 | ✓ | refuses to book | ✓ (switch needs 0125) | ✗ (needs 0127, 0128, 0130) |
| A5 (0126) | ✓ (player flows) | refuses to book | ✓ | ✗ |
| B1–B3 | ✓ | refuses to book | ✓ | ✗ until B4 |
| B4 (0130) | ✓ | books pay-at-club; **fee-online blocked** (no 0132: fails closed) | ✓ | ✓ |
| B5–B6 (0132, 0133, door open) | ✓ | ✓ | ✓ | ✓ |
| S1 (door closed) | **`update_required`**; existing bookings readable and cancellable | ✓ | ✗ if it uses `hold_slot` (unquoted) | ✓ |

## 5. Forbidden intermediate configurations

1. The B website served while the database lacks 0127, 0128 or 0130.
2. 0126 applied while the served website is not the switched one (refused by the preflight).
3. Real staff accounts before A5.
4. A real club on `fee_online` before S1 (refused by the database) or before 0132.
5. `NEXT_PUBLIC_UNQUOTED_BOOKING=1` or `NEXT_PUBLIC_DESK_LEGACY_BOOKING=1` on any deployment after B7.
6. 0136 before S1 has been accepted.
7. Rolling back 0132 while any real club takes online fees.
8. Re-applying 0132 after 0133: it would replace the `hold_slot` door with the full function. Migrations are never re-run by the workflow (B9 refuses an applied number).
9. Push activation, profile-upload resumption, or a real payment provider, as a side effect of any step here: none is part of A, B or S.

## 6. Workflow entries (prepared locally, not applied)

- `staging-db.yml`: 0127–0133 each take one number, their own phrase, the order after 0126, a read-only preflight before and a postcheck after (`supabase/live/b080_<n>_{preflight,postcheck}.sql`).
  - 0131 and 0136 are refused.
  - Rehearsed locally by `.github/tests/staging-080b-steps.sh` (B1–B10: together refused, missing phrase, another step's phrase, wrong order, 0131, 0136, apply all six, re-apply refused).
- The switch: check files `b080_switch_preflight.sql` and `_postcheck.sql`, and the statement `supabase/recovery/b080_legacy_switch_close.sql`. **Its workflow step is not written yet**: an action with its own phrase, `close legacy booking on staging`. It is listed for review.
- `live-db.yml`: unchanged, still up to 0112. Live is many releases behind staging. Its 0113–0133 entries follow staging acceptance and are a separate piece of work. `sequence.sh` G checks that none of 0123–0136 can reach live.

## 7. Interruption, recovery and forward repair

- `supabase/tests/migrations/sequence.sh` runs four checks on every migration from 0123 to 0133, 0132 and 0133 included:
  - I1: an error planted at the end rolls the migration back whole;
  - I2: a session killed mid-run applies nothing;
  - R1: the migration applies, with the data kept;
  - R2: its undo, then a re-apply, gives the same schema.
- 0126 is forward only.
- A website step is undone by redeploying the previous website **only while 0126 is not applied**. After 0126, only an M1-switched website (at or after `f8b59950`) may be served: recover forward with a new M1-switched build (F-UD1, 9 Dec).
  - B7 → A website: safe (the B migrations are additive).
  - A4 → previous: safe only before A5.
- Forward repair:
  - 0132: never hand-edit `provider_final_at`; a stuck attempt is resolved by the provider's answer or by reconciliation.
  - 0133: the door is the setting. Re-opening it is a reviewed step.

## 8. Acceptance gates

| Gate | Staging | Live |
|---|---|---|
| Each migration | its postcheck (status rows all OK) | the same, with live phrases |
| A | M1 probes (0126), confirmation journey, the app's read rules | after staging, Paul |
| B | price acceptance (website and 0.8.0), walk-in ids, the Courts list. For 0132: a timed-out attempt reads "checking", and a second online-fee hold is refused | after staging |
| S | 0.7.x answers `update_required`; 0.8.0 and B website still book; walk-ins work; existing bookings cancellable | after staging |
| Commercial online | real provider verified (finality, refunds, reconciliation); G1 and G2 decided; the uncertainty window D1 decided | — |
