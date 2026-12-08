# MatchSlot 0.8.0 candidate 7: final cut package (Aux, 8 Dec, night)

Not authorized and not done: cut, build, merge, OTA, migration, deployment, activation. Push, profile photos and real
online payments stay OFF.

## 1. The pair to cut

| | |
|---|---|
| Backend | Main's #374 `int/080-r` **`2aaac88ada2a1edec86fae7616ea12f15716f9cd`**; files used unchanged; 0132 `542da5b6` · 0133 `9936889a` · 0134 `053a6a59` · 0135 `6dde2a6e`. Freeze confirmation requested from Main on #374 |
| Native code | `app/080-p0j` **`7e386dfd244c3c039c06cea638e6d9c529da9bc5`**: the reviewed `90be1b6d` plus the three review fixes; `mobile/` tree **`ad35230d24fe27ee4132ba9c19aa8455c8743182`** |
| Native commit with the evidence | `app/080-p0j` **`ef9cf531ba59a5ded1aaf922a7ee0fcf002f4566`** (docs only on top of `7e386dfd`; same `mobile/` tree; this package text is in the next commit) |
| Integrated tree | local commit `b480e4fd`, tree **`4139f7f06a008aa6345864f37a6e0a1d99e539a6`** = `2aaac88a` + `mobile/` and `manual.json` from `7e386dfd` |
| Payment page rule | website `src/lib/paymentPage.ts` = app `mobile/lib/paymentPage.ts` (`cmp`) |

## 2. Review findings (8 Dec) and fixes

| # | Finding | Fix | Regression test |
|---|---|---|---|
| 1 | one phone-wide deletion marker: consecutive deletions overwrite each other | one marker per account (`courtbook.closing.v1.<id>`) plus an index of ids. The signed-in account's own marker is found even without the index | two deletions keep both markers and each is settled; clearing one keeps the other; index lost |
| 2 | a marker cleared although removing the records failed | `forgetAccountOnPhone` reports success. A marker is cleared only after every record was removed (otherwise `retry` at the next start). A closed account found at start whose removal fails gets a marker | partial failure, thrown failure, then retry clears; Delete card keeps the marker on failure; session leaves a marker |
| 3 | `rpcAs` fell back to the client's own credentials when the header could not be set | no token, or no `setHeader`: the request is not used and the check answers "unknown". Nobody is signed out and nothing is removed | fails without the fix; no-token case |

## 3. Evidence on the pair (`evidence/integrate-080t-c7-final-8-dec.txt` and siblings)

| Suite | Result |
|---|---|
| Backend interfaces, typecheck | PASS |
| Unit and component | **2648/2648** |
| App journeys | **147 PASS**, 1 skip (not applicable); 0 "overlapping act" warnings |
| Payments, commercial, recovery, stress, authority, redirect | **74 PASS**, 2 skips (not applicable) |
| Stress 42 / 1001, simulations | PASS (8,744 and 8,361 invariant checks, 0 violations) |
| Device states | 19/19; app-check 5/5 |
| Native-db harness (P-801, push-off) | **57 PASS, 0 FAIL** |
| Performance, 500 clubs | PASS, 0 duplicates |
| Deliberate-fault controls | all CAUGHT (price 8, payment-state 4, same-payment 2, ownership 2, overlap 15, stress-price 9) |
| App ↔ database 0135 vs 0130 | MISSING 0, REGRESSION 0 |
| Release-bundle exclusions, push OFF in every profile | PASS |
| Release doctor (staging) | no FAIL. BLOCKED only for: the Firebase file variable (an EAS build reads it; Paul confirmed it is present), server push sending (push OFF), and the blocker register |
| Trial manifest | generated on the integrated tree (in /tmp, not committed): commit `b480e4fd`, tree `4139f7f0`, clean, 0.8.0 / 0.8.0, backend contract `2aaac88a`. The cut's verify command answers **`PASS this is the reviewed candidate`** |
| Skips | PA-0, CJ-0, PM-1: tests for an older server without 0130 or 0132; not applicable here |
| Clock matrix | 52/52 earlier today; no time code changed since |

## 4. Expo dashboard (Paul, 8 Dec)
- `EXPO_PUBLIC_PUSH`: absent.
- `EXPO_PUBLIC_FEE_PAYMENTS`: absent.
- The Firebase staging and production file variables are present.

Still to confirm on the screenshot at build time (`EAS-STAGING-CONFIG-CHECKLIST-080-8-DEC.md`):
- A1/A2 hold the staging Supabase URL and anon key;
- A7, A9 and A10 are absent.

## 5. Open, not blocking the core cut
- **P8f** (simultaneous push confirmation, Main, PA-1): push activation only; push is OFF.
- **Store forms:** Paul enters "Device ID collected, not linked" in App Store Connect and Play.
- **Physical devices:** `DEVICE-SESSIONS-CORE-080.md`.
- **Kept separate:** freshness (#367, #373) and the notification icons (A/B/C).

## 6. Authorization sentence

> **"I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0j` at `ef9cf531ba59a5ded1aaf922a7ee0fcf002f4566` (mobile tree
> `ad35230d`) with backend #374 at `2aaac88a`, push OFF, in-app payment OFF, photos paused. Generate and commit the
> release manifest. No build, OTA, deployment or migration."**

Then, and nothing more:
1. Push the integrated tree as `cand/080-app-7`.
2. Generate `release/manifest-080-c7.json` (staging profile, backend contract `2aaac88a`) and commit it.
3. Rerun the integration with the manifest; its row must PASS, as the trial did.
4. Report the candidate commit and tree.

The order after the cut:
1. Main's staging migration (his authorization).
2. The EAS staging build (a separate authorization).
3. Main loads the fixtures.
4. The phone sitting.
