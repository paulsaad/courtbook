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
