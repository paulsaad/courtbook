# M12 payments, ported onto integration (draft; 3 Dec)

**What this branch is:** integration `40aa18f`, plus the reviewed M12 heads, unmodified on their own branches:
- #152 `696d1fe`, with #107 `5569542` under it;
- #153 `b117cb1`.

Payment migrations are renumbered by `docs/migrations/REGISTRY.md` (in #198):

| Reviewed | Port |
|---|---|
| 0094 | 0105 |
| 0095 | 0106 |
| 0096 | 0107 |
| 0097 | 0108 |
| 0098 | 0109 |
| M12's 0103 | 0110 |

Nothing has been applied anywhere, and the draft is not to be merged before independent review.

## Exact comparison with the reviewed M12
**Method:** merge #152 and #153 locally (they are siblings on #107). Take every file M12 changed relative to its common ancestor with integration (`b10fb5a`). Translate the old numbers, then diff against this branch.

| Result | Files |
|---|---|
| Identical after renumbering | **141**, including **all six migrations, byte for byte** |
| Git's automatic three-way merge of reviewed M12 and integration, no hand change | 13 |
| Changed by hand (below) | 18 |
| Not carried | 1: `.github/tests/staging-0095-steps.sh`, with M12's old staging apply steps |

### Hand changes, and why
**Conflicts: integration's newer correction kept.**
- `deletion-retry.yml`: integration's probe, which never sends the real bearer (E3).
- `staging-rc87-steps.sh`, `rc_0087_0092_preflight.sql`, `apple-revocation.md`: integration's versions.
- `reserve.ts`, `pipeline.ts`: integration's comments.
- `mobile-build.yml`: integration already has M12's artwork step, in its newer form.

**Unions.**
- `monitoring.ts`: the route list.
- `booking_races.mjs`: integration's S10–S13 inside the non-fee block, then M12's fee races.

**`staging-db.yml`.**
- Integration's version.
- The retired numbers 0094–0098 still block everything.
- 0105–0110 are refused when named, and stop everything if found recorded.
- Other migrations stay appliable.
- M12's read-only `access_audit` is kept.
- M12's old apply steps are not carried.

**Mobile (proposed; Aux to confirm).**
- `booking/[id].tsx`: M12's fee wording, with #147's rule ("paid" only when the record says Paid).
- `bookingPayLine.test.tsx`: the mock says "loaded, no payment".

**0099 is now below M12.**
- `adversarial_m12.mjs` and `stress_m12.mjs` send the 8-argument move that states what the desk saw.
- Stress treats `booking_changed_elsewhere` as a business refusal.
- The stress failure (`move_needs_reload`) **also occurs on the reviewed head**: there, 0091 refuses the old call when the price changes.

**Stale control repaired.**
- `adversarial_m12.sh CONTROL=1` had stopped working on the reviewed head too: 0109 carries 0108's checks forward.
- It now also removes the checks from the final functions; exactly S16 and S16b fail.

**Comments.**
- `0105_down.sql` and `rollback_0105.sh`: "the schema before 0105", not "0093".
- `m12_m1_m3.sh`: one word.

**Also outside the comparison set.**
- One #179 website test case follows M12's reviewed rule (no payment record: nothing was paid through CourtBook; still never "Paid").
- `ci-suites.txt`: adds the M12 suites.
- The stage-compatibility gate: one mapping, and a call on a client named `admin` counts as a server-key call.

## Sequence (local, `/tmp/seqchk`: each migration in its own transaction, with the 0105 and 0106 preflights before and postchecks after)
| Start | Applied | Final schema vs clean build |
|---|---|---|
| production 0093 | 0099–0102, 0105–0110 | same |
| staging 0102 | 0105–0110 | same |
| 0093, with #170's 0103 and #190's 0104 | 0099–0104, 0105–0110 | same |
| 0102, with 0103 and 0104 | 0103–0110 | same |
| after 0104 | 0105–0110 | same |

- **No function or table overlap** between 0105–0110 and 0099–0104.
- **With 0103 applied,** the payment tables give `anon` nothing and give `authenticated` only `SELECT`, which row-level policies limit to the player's own attempts or to admins (as reviewed).

## Tests (local, this head)
- **`ci-suites.txt` run exactly as CI runs it: 26/26 pass.**
  - Integration: run.sh 384, booking races 103, closed-account booking 22, game/court cancel 122, photo suites, chat access, staff day, web accept.
  - M12: booking races in fee mode 126, fee_online 61, fees_callbacks 21, m12_m1_m3 34, reconciliation 19, optional 14, court_price_never_online 5, rollbacks 0105 and 0106, adversarial 44, payment gaps, role matrix 48, stress 48 (three runs), deletion lock order.
- **Controls, each failing as intended:**
  - late payment (`booking_races CONTROL=1`: S6 and S6a);
  - `nof1`;
  - without 0108 (S16, S16b);
  - without 0109 (22 named failures);
  - payment gaps P1;
  - role matrix;
  - court price N4;
  - fee_online and reconciliation mutants.
- **Local API (PostgREST):** journey 71, native 33, security 34, gateway 25.
- **Website:** vitest 1525 passed; tsc and lint clean; stage-compatibility gate 0110 vs 0102 passes, with all its controls caught.
- **App:** tsc clean; jest **1169 passed, 15 failed in 3 suites.** These are the mobile integration items for Aux, below.

## Review of `7b1b1e2` (3 Dec): what changed
| Finding | Done | Evidence |
|---|---|---|
| 15 app failures; don't weaken tests | Aux's resolutions were taken **file by file**, not wholesale: his branch sits below #107/#152 and would have reverted the reviewed 0109 app rules. Taken: booking screen, two tests (his mocks; no assertion changed), the pay-screen inset fix. | jest 100 suites, **1213/1213**. `paymentStatus`, `a17CourtChoice`, `a17Layout` and `bookingPayLine` differ from integration only by two mocks and a comment. |
| M12 `reserve.ts` authorises from the mutable session | **Aux** brings in #197 in full (initiating account, generation rule, explicit token), keeping M12's zero-fee confirmation. The dry merge conflicts in `app/club/[id].tsx` and auto-merges `lib/reserve.ts`. | Requested on #199 |
| A confirmed booking must not hide a refund obligation | 0114 `my_booking_money` (the player's own booking only). The website shows "Extra payment — being refunded $X" next to the confirmed booking, then "refunded". A failed read stops the page. Shared text: `src/lib/checkoutTerms.ts`. | V1–V4; website owedBack tests (5) |
| MatchSlot technical failure | **A lost response after a valid confirmed booking is not a failure:** the booking stands, Pay again starts nothing, the same success again changes nothing (T1). **A failure to provide the booked service is an admin's decision:** `admin_cancel_platform_fault` cancels (also after the booked time), owes the fee back (`platform_fault`; Model 1 the court too), records who, why and when (append-only), and tells the player in fixed words. | T1–T6 (16 checks, including races with the player's and the club's cancellation); control: T2, T2c and T3 fail |
| Before checkout: court at the club, fee online, total, conditions | Pay page (website) shows all four from `checkoutTerms.ts`; the app takes the same file (`mobile/shared/checkoutTerms.ts`). | PayPanel and checkoutTerms tests |
| Preflight/postcheck 0107–0110; staging step map; keep the guard | Seven steps' checks; `m12_checks.sh` walks them all. `STAGING-STEPS.md` is prepared, **not active**. The guard now also refuses 0114. | 39 checks in CI |

## Review of `ed48ca8` (3 Dec): what changed (head `cfcb24b`)
- **Aux's app candidate `0ae7df53`** was taken as a fast-forward (it brings #197 as merged), and integration `d84d683` (#197, #198) was merged in.
- **Currencies:** `my_booking_money` returns one row per currency (`currency, kept, owed_back, refunded`). Nothing is added across currencies or labelled USD. Tests C1–C4.
- **Platform fault after a player's cancellation:** `admin_platform_fault` covers both cases.
  - A confirmed booking is cancelled.
  - An already-cancelled booking stays cancelled, and a kept fee becomes owed back.
  - Money already owed back is left alone (`nothing_to_refund`).
  - One decision per booking (`already_decided`), recorded with the booking's state.
  - Tests P1–P7: both orders, races with the player's cancel, two decisions at once, decision vs refund completion, Model 1. The control fails.
- **Wording:** "Refund due" until completed with a reference; "Refunded" only after.
- **Display:** refund lines per currency whatever the booking's status; the fee line follows the payment record only.
  - Matrix: cancelled × pending, expired, paid, refund_due, refunded, each with and without additional charges.
- **Waiting for Aux** (the contract is posted on #199):
  - the app's copy of `checkoutTerms.ts`;
  - per-currency refund lines;
  - "Refund due" in `paymentStatus.ts` and `feePayment.ts`.

  Until then, `check:shared` and the website's cross-platform wording test fail. That is intended.

## Combined candidate rehearsal (local scratch merge, not pushed)
**Merged:** this branch + #170 (0103) + #190 (0104) + #198 (0111), so the chain is 0103, 0104, 0105–0110, 0111, 0114.

| Check | Result |
|---|---|
| All 32 CI database suites | **pass**, after three fixes (below) |
| Website vitest | **1588 passed** |
| Stage-compatibility at 0114 | passes |
| App tsc; shared copies | clean |

**What it found (each fixed on its own branch):**
1. #170's TRUNCATE control expected success. With M12's tables referencing `payments`, the player's TRUNCATE passes the privilege check and stops at the foreign key, which still proves the right. Control updated (#170 `b9c599a`).
2. #190's T4b inserts into `blocks` as a player. With 0103 that is refused before the trigger. T4b now accepts either refusal; T4c checks the trigger's MatchSlot text (#190 `4a54113`).
3. M12's role matrix expected "0 rows" for direct writes. With 0103 they are refused outright, which is stronger. Accepted (`22df778`).

**Merge-order items for the real merges:**
- `src/app/api/pay/simulate/route.ts`: #190 carries integration's **old** route (the real-provider branch). Its only change there is the brand name. When #190 and #199 meet, **take #199's logic** with the MatchSlot wording.
- `CancelButton.tsx`: the same pattern; take #199's kept-fee wording, branded.
- 0103 and 0104 both name 0102 as their only prerequisite, so they can go in either order. The combined workflow and live step map (0102 → 0103 → 0104) were rehearsed.

## Open
1. **App (Aux):** 15 tests in 3 suites fail where M12's app changes meet #186 and #147:
   - `paymentStatus.test.tsx`: the booking screen's payment states;
   - `a17CourtChoice.test.tsx`: `club/[id].tsx`, which git merged without conflict;
   - `a17Layout.test.tsx`: `pay/[id].tsx` reads the safe-area inset, which only the tab bar may.
2. **Staging step map for 0105–0110:** preflights and postchecks exist only for 0105 and 0106. A reviewed step map is needed before any staging application (Paul's approval).
3. **Fee policy (3 Dec decision), as the code and suites stand:**
   - **kept** on a voluntary player cancellation (F7);
   - **owed back** for a club cancellation (F10, P1), a late charge on an expired hold (F6), a duplicate (F8b) and an extra charge (F13, F14d);
   - **unmatched money** is recorded for reconciliation (F14a), not refunded automatically.

   Not yet checked against the decision: a refund for a MatchSlot technical failure, and the "not refundable" condition shown before payment on every screen. Legal and provider confirmation are still required. No Whish-specific behaviour is implemented.
