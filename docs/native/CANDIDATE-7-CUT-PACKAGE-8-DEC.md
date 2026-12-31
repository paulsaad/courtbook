# MatchSlot 0.8.0 candidate 7: final cut package (Aux, 8 Dec, night)

Not authorized and not done: cut, build, merge, OTA, migration, deployment, activation. Push, profile photos and real
online payments stay OFF.

> **Update, 8 Dec ~19:30 UTC — FINAL PAIR: Main's #374 `6c7e7190` + native `app/080-p0j` `fb4794c5` (mobile tree `5aa03c30`).**
> Main named `6c7e7190` as his final revision. It changes only his authorization register and his API-journey runner;
> `supabase/migrations` and `src` are byte-identical to `2aaac88a` (empty diff). The app's `release/requirements.json` contract
> therefore stays `2aaac88a` (the last commit that changed the backend surface), and the reviewed mobile tree `5aa03c30` is
> preserved unchanged.
>
> - **Integrated tree:** `6c7e7190` + `mobile/` and `manual.json` from `fb4794c5` → local commit `0b5458db`,
>   tree **`ac1e96513ac8cfeb9609be800f7218b8624b745b`**. 0132 `542da5b6` · 0133 `9936889a` · 0134 `053a6a59` ·
>   0135 `6dde2a6e`; website and app payment page rule identical (`cmp`).
> - **Results** (`evidence/*6c7e7190-c7-8-dec*`): every row PASS or CAUGHT. Unit 2650, journeys 147, payments 74,
>   stress and simulations, device states 19+5, harness 57/0, all controls caught. Stage check 0135 vs 0130 MISSING 0 /
>   REGRESSION 0. Release exclusions PASS. Release doctor no FAIL.
> - **Trial manifest** (not committed): commit `0b5458db`, tree `ac1e9651`, contract `2aaac88a` → verify **PASS**.
> - **Main's own suites on this tree:** `supabase/tests/run.sh` 404 checks, 0 failures. `api/journey.sh` A6–A14 fail
>   with `quote_required`: the legacy-client journey calls the app's `reserve()` without an accepted quote, which the 0.8.0
>   app correctly refuses (0130). Raised with Main on #374; not an app defect.
> - **Agreed sentence** (sent to Main for his register G3):
>
> > **"I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0j` at `fb4794c5ef96e1debb4db211a2e681c68c7f5ee8`
> > (mobile tree `5aa03c30`) with backend #374 at `6c7e7190`, push OFF, in-app payment OFF, photos paused. Generate and
> > commit the release manifest. No build, OTA, deployment or migration."**

## 1. The pair to cut

| | |
|---|---|
| Backend | Main's #374 `int/080-r` **`2aaac88ada2a1edec86fae7616ea12f15716f9cd`**; files used unchanged; 0132 `542da5b6` · 0133 `9936889a` · 0134 `053a6a59` · 0135 `6dde2a6e`. **Main's freeze confirmation is still awaited** (asked on #374 at 17:45 and 18:06; #374 is still at `2aaac88a`). The cut waits for it |
| Native code | `app/080-p0j` **`b83c412acf52959e4970c9ce6a6225e816eb775a`**: the reviewed `90be1b6d` + review fixes 1–3 (`7e386dfd`) + the two night points (§2b); `mobile/` tree **`5aa03c303c5c1d7efe4768ab0513c780417116f4`** |
| Native commit with the evidence | `app/080-p0j` **`fb4794c5ef96e1debb4db211a2e681c68c7f5ee8`** (docs only on top of `b83c412a`; same `mobile/` tree `5aa03c30`) |
| Integrated tree | local commit `44fc4679`, tree **`272794389ece6867bf76e24c941d75734095383a`** = `2aaac88a` + `mobile/` and `manual.json` from `b83c412a` (the full matrix below ran on the `7e386dfd` tree `4139f7f0`; see §3 for what was rerun) |
| Payment page rule | website `src/lib/paymentPage.ts` = app `mobile/lib/paymentPage.ts` (`cmp`) |

## 2. Review findings (8 Dec) and fixes

| # | Finding | Fix | Regression test |
|---|---|---|---|
| 1 | one phone-wide deletion marker: consecutive deletions overwrite each other | one marker per account (`courtbook.closing.v1.<id>`) plus an index of ids. The signed-in account's own marker is found even without the index | two deletions keep both markers and each is settled; clearing one keeps the other; index lost |
| 2 | a marker cleared although removing the records failed | `forgetAccountOnPhone` reports success. A marker is cleared only after every record was removed (otherwise `retry` at the next start). A closed account found at start whose removal fails gets a marker | partial failure, thrown failure, then retry clears; Delete card keeps the marker on failure; session leaves a marker |
| 3 | `rpcAs` fell back to the client's own credentials when the header could not be set | no token, or no `setHeader`: the request is not used and the check answers "unknown". Nobody is signed out and nothing is removed | fails without the fix; no-token case |

## 2b. Review, 8 Dec night (two points, fixed in `b83c412a`)

| Point | Fix | Regression test (fails without the fix) |
|---|---|---|
| `rpcAs` resolved the unbound request (`Promise.resolve(call)`), and a lazy supabase-js builder runs when resolved | removed: without `setHeader` the request is never touched; the check answers "unknown" | session: a lazy builder without `setHeader` is never then'ed; nobody signed out, nothing removed |
| concurrent read-modify-write of the marker index could drop an account | every index update runs in one in-process queue (the app is one process) | forgetOnPhone: 5 concurrent marks/clears × 10 rounds on storage that yields between read and write: no account lost |

## 3. Evidence on the pair (`evidence/integrate-080t-c7-final-8-dec.txt` and siblings)

| Suite | Result |
|---|---|
| Backend interfaces, typecheck | PASS |
| Unit and component | **2648/2648** on `7e386dfd`; **rerun on `b83c412a`: 2650/2650** in the integrated tree `27279438`, typecheck clean (`evidence/unit-080t-c7-b83c412a-8-dec.txt`) |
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
| Trial manifest | on the `7e386dfd` tree (in /tmp, not committed): commit `b480e4fd`, tree `4139f7f0`, clean, 0.8.0 / 0.8.0, backend contract `2aaac88a`. The cut's verify command answers **`PASS this is the reviewed candidate`** |
| Skips | PA-0, CJ-0, PM-1: tests for an older server without 0130 or 0132; not applicable here |
| Clock matrix | 52/52 earlier today; no time code changed since |

**Why the database suites were not rerun for `b83c412a`:** the change since `7e386dfd` is `lib/session.tsx`, `lib/forgetOnPhone.ts` and their unit tests only (`git diff --stat 7e386dfd b83c412a`). Every journey replaces `lib/session` with its own (`e2e/journeys/setup.ts`), and no journey or payment suite loads `lib/forgetOnPhone`. Their results on `7e386dfd` therefore stand for `b83c412a`. The trial manifest is regenerated at the cut on the final tree, as always.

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

> **"I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0j` at `fb4794c5ef96e1debb4db211a2e681c68c7f5ee8` (mobile tree
> `5aa03c30`) with backend #374 at `2aaac88a`, push OFF, in-app payment OFF, photos paused. Generate and commit the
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

---

## Cut record (8 Dec, 21:2x UTC) — authorized by Paul

Authorization: "I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0j` at `fb4794c5…` (mobile tree `5aa03c30`) with backend #374 at `6c7e7190`, push OFF, in-app payment OFF, photos paused. Generate and commit the release manifest. No build, OTA, deployment or migration."

| Item | Value |
|---|---|
| Candidate branch | `cand/080-app-7` |
| Candidate commit | `4cc1d65a9ae6c748c8e88cc34ff7aef81524bc16` |
| Candidate tree | `ac1e96513ac8cfeb9609be800f7218b8624b745b` (identical to the qualified tree) |
| `mobile/` tree | `5aa03c303c5c1d7efe4768ab0513c780417116f4` |
| Backend base | #374 `6c7e7190`; `supabase/`, `src/`, `docs/` unchanged by the cut |
| Backend contract (stage 080t) | `2aaac88a` (migrations byte-identical to `6c7e7190`) |
| Manifest | `docs/native/release/manifest-080-c7.json` (this branch; kept outside the candidate tree so its HEAD check holds) |
| Native fingerprint | `f9a193d7365639b9fae1c5a6c9509c276b8f74ce` |
| Target | profile staging, channel staging, environment development, variant staging |
| Integration with manifest | all rows PASS or CAUGHT, release-manifest row PASS — `docs/native/evidence/integrate-c7-cut-8-dec.txt` |
| Post-cut checks on the candidate | clean tree; stage-compat 0 missing / 0 regression; release excludes PASS; manifest verify PASS |

Verify before any build (clean checkout of the candidate):

```
git checkout cand/080-app-7 && git status --short   # must be empty
cd mobile && node scripts/release-manifest.mjs verify <path>/manifest-080-c7.json --profile staging --backend-contract 2aaac88a
# expect: PASS  this is the reviewed candidate 4cc1d65a9ae6 for staging
```

Not done (each needs its own authorization): Main's staging migration, EAS staging build, staging fixtures, device sitting. Nothing built, published, deployed or migrated.

---

## Successor to candidate 7 (#381 CI findings), qualified 8 Dec night. NOT cut; needs Paul's authorization

Candidate 7 `cand/080-app-7` `4cc1d65a` is preserved as cut.

| Item | Value |
|---|---|
| Successor (CI evidence) | #384 `cand/080-successor` `56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26`, tree `c57b957ea4d49c1b75a25106b5221f03d5c05731` |
| Content | candidate 7, plus the phone `src` half (`be8a159a`), plus the CI `pg` driver (`4b0c2d51`), plus `mobile/` from `app/080-p0j` `eed139f3` (mobile tree `8222dbcd`) |
| Pair | backend `46b92d9b`, native `eed139f3` |
| Native changes vs candidate 7 | `shared/types.ts` (the #374 messages `update_required` and `other_payment_unresolved`), `check-shared.sh` (reports every difference), layout harness on the 0129 contract, and `check-pending` counting `reserve_quoted` |
| Native fingerprint | `f9a193d7…`, unchanged from candidate 7 (JavaScript and test files only) |
| GitHub checks at `56c55b2f` | all success: web ×2, checks ×2, layout ×2, stage-compat ×3, credentials, browser-journeys, database-regression, Vercel |
| Integration (080t) with trial manifest | all PASS or CAUGHT; manifest row PASS (`evidence/integrate-successor-56c55b2f-8-dec.txt`) |
| Stage-compat / release excludes | 0 missing, 0 regression / PASS |

The trial manifest is not the release manifest. That one is generated and committed only after the cut is authorized.

---

## Candidate 8 cut record (9 Dec): authorized by Paul. Candidate 7 stays as cut.

Authorization: "I authorize cutting MatchSlot 0.8.0 candidate 8 from `cand/080-successor` at `56c55b2f…` (tree `c57b957e`, mobile tree `8222dbcd`; backend `46b92d9b`, native `eed139f3`), push OFF, in-app payment OFF, photos paused. Candidate 7 stays as cut. Generate and commit the release manifest. No build, OTA, deployment or migration."

| Item | Value |
|---|---|
| Candidate branch | `cand/080-app-8` (pushed at the authorized commit, nothing added) |
| Candidate commit | `56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26` |
| Candidate tree | `c57b957ea4d49c1b75a25106b5221f03d5c05731` |
| `mobile/` tree | `8222dbcdbc28124e09ae0cdce052bdb219c6a52d` |
| Backend / native | `46b92d9b` / `eed139f3` |
| Backend contract (stage 080t) | `2aaac88a` |
| Manifest | `docs/native/release/manifest-080-c8.json` (on this branch, outside the candidate) |
| Native fingerprint | `f9a193d7365639b9fae1c5a6c9509c276b8f74ce` (unchanged from candidate 7) |
| Target | profile staging, channel staging, environment development, variant staging |
| Integration with manifest | all PASS or CAUGHT, release-manifest row PASS: `docs/native/evidence/integrate-c8-cut-9-dec.txt` |
| GitHub checks at this commit | all success (#384) |
| Candidate 7 | `cand/080-app-7` `4cc1d65a`, unchanged |

Verify before any build, on a clean checkout of `cand/080-app-8`:

```
cd mobile && node scripts/release-manifest.mjs verify <path>/manifest-080-c8.json --profile staging --backend-contract 2aaac88a
# expect: PASS  this is the reviewed candidate 56c55b2fbfa8 for staging
```

Not done; each step needs its own authorization: staging migration, EAS staging build, fixtures, device sitting.
