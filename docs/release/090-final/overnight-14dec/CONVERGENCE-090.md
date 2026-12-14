# Convergence to the joint 0.9.0 candidate (WS23, Main, 14 Dec)

**Nothing here is authorized:** no merge, freeze, promotion, build or publication. The procedure runs only step by step, with Paul's approval where marked.

## 1. Integration inputs (exact)

| Input | Ref | Notes |
|---|---|---|
| Backend schema | drafts + migrations at `prep/090-final-4` `b23ca75e` = `club/090-c9` `852f69d3` (**identical**: `git diff 852f69d3 b23ca75e -- supabase/drafts supabase/migrations` is empty) | Fingerprint **`ae0d9b0491245be5e59a8613edd449c6`**. Aux re-attested p12 on `852f69d3` (native contract 82 operations / 83 signatures), which therefore covers this schema. **No re-attestation is needed for the schema** |
| Website | `web/090-polish` (this night's refinements, on `web/090-a-plus` `3756b052`) + `club/090-c10` `bb11ec58` (push monitor) | Website-only. Contract with the app unchanged; no RPC added or changed |
| Push schedule | #468 `ops/push-schedule-090` `b64658ef` | **Isolated**; enters only at push activation |
| Android channel contract | `src/lib/push/expo.ts` `ANDROID_CHANNEL_BY_TEXT` (in `852f69d3` and later) = app `ANDROID_CHANNELS` (`messages`, `games`, `bookings`) | Aux's PQ-26 test reads both: 18/18 on p12 |
| Shared visual spec | `design/090-a-plus` `6e0600f8` `SHARED-VISUAL-SPEC-090.md` | Unchanged tonight. The website refinements use existing tokens only (§3) |
| Photo status | uploads **off** on both sides; same words: "Profile photos are not available yet." | Website `NEXT_PUBLIC_PHOTO_UPLOADS`, app `EXPO_PUBLIC_PHOTO_UPLOADS`; server switch `photo_uploads_paused = on` is the real gate |
| Map and logos | app: MapLibre/OpenFreeMap (Aux), list fallback; website: list only (no map; no product decision for one); logos from `club_media` kind `logo`, initials fallback on both | `MAP-AND-LOGOS-090.md` |
| Lost-response files | the four files at Aux `2881a8ee`; **unchanged** at `cand/090-app-p11` `d7a7ed92`, `cand/090-app-p12` `65d06c92`, `aux/090-push-approved` `6a546e26`, `aux/090-arabic-ltr` `385a649a` | `verify-lost-response-files.sh`; the script's own self-test (WS10) passes |
| App candidate | Aux's p12 (`cand/090-app-p12`, code `fa0759b7`) | Awaiting Paul's visual acceptance and the independent review |

## 2. Not integration inputs (preparation only; never merged whole)

| Branch / PR | Why not |
|---|---|
| #464 `prep/090-final-2`, #469 `prep/090-final-3`, #472 `prep/090-final-4`, `prep/090-final-5` (tonight) | Review trees: they merge everything to test it together. They contain test-only fixtures and documents |
| #466 `ops/backup-b2-proposal` | B2 is a separate, gated operation |
| #459 / #453 backup preparation | Separate gated operations |
| `qual/090-overnight` (tonight) | Test suites and documents; useful in the repository, not release code |
| `design/090-a-plus` | Design sources |

## 3. Compatibility concerns (known)

1. **Website refinements (WS2–WS4) are visual only.** They use existing tokens (`turf`, `turf-soft`, `turf-ink`, `grid`, `subtle`) and one existing literal colour already used by the website (`#A51C20`, cancelled red on the red tint). They propose **no shared-token change**.
2. **Club workspace header: website light, app dark emerald** (Aux p12 §5 point 2). Website staff pages use the light A+ header. This is a deliberate difference to settle in the joint visual review; nothing breaks either way.
3. **Slot word: app "Not free", website "Booked".** Aux's argument is correct: a player-facing grid cannot tell a booking from a closure.
   - The website's player grid labels taken slots "booked", from `public_occupancy`. The view carries a `kind` column, but the grid uses one word.
   - **Proposed alignment:** "Not free" on the website player grid (website-only wording change, after Paul's visual review). The staff calendar keeps exact words.
4. **0.9.0 reception features are app-only** (notes, shorten, reschedule proposals, staff close, late arrival). See `CLUB-MANAGEMENT-PARITY-090.md` §3.
5. **Midnight-sensitive test.** `club090/test.sh` M7, M7c, M12e failed in Aux's run at 23:5x Beirut. Fixed tonight in `qual/090-overnight` (the day is now fixed once; the run waits past midnight). It is a test defect, not a backend defect.

## 4. Procedure for the joint candidate (when Paul says so)

1. **Freeze inputs.**
   - Paul accepts the actual screens: website `web/090-polish` and app p12.
   - The independent review closes on p12 and on the website diff `3756b052..web/090-polish`.
2. **Integration branch (Main):** `int/090-candidate` = int `e7209cba` + `club/090-c9` + `club/090-c10` + `web/090-polish`.
   - `supabase/drafts` and `supabase/migrations` must equal `852f69d3`'s, otherwise **STOP**.
   - Not #464/#466/#469/#472.
3. **Qualify** that exact head:
   - vitest, tsc, eslint;
   - core `run.sh` with drafts;
   - the club090 matrix;
   - browser journeys (incl. the extended `a11y_responsive`);
   - controls runner;
   - promotion rehearsal (Z1 = `ae0d9b04`);
   - live path;
   - GitHub CI.
4. **Aux:** the app candidate keeps its backend pin (`852f69d3`, schema `ae0d9b04`). Aux confirms that the native contract still passes against the integration head's database: same schema, so a single run, not a new investigation.
5. **Candidate record:** one document with both heads (website/backend and app), the fingerprint, the four lost-response hashes and the test totals. No intermediate candidate.
6. **Then the authorizations, one at a time:**
   - freeze (Paul) → staging promotion 0136–0149 (Paul, per file) → staging website deployment (Paul) → native builds (Paul) → physical acceptance on the A17 and iPhone → production pilot.
