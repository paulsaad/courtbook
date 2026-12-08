# 0.8.0 staging authorization register (A5, 8 Dec): one ordered list for tonight

Status: **prepared, nothing executed. No remote action is authorized by this document.** Each row is executed only
after Paul gives that row's own authorization, in this order. A row that fails stops the list: record, and ask.

Final revision of this register: the agreed pair is named in §0. This file lives on `docs/080-final-register`, so the
commits it names are not its own.

## 0. The release pair (agreed by Main and Aux, 8 Dec ~19:30 UTC; accepted by the reviewer, 8 Dec night)

| | Revision |
|---|---|
| Backend | PR #374, `int/080-r`, **frozen at `6c7e7190d52d84390f4ecb2068b1653e72e4f1e1`** (tree `0cb50976c63e182bb97ca0859777e39f0c4e67ac`). Application and database code at `bfcdbc13`; `2aaac88a` adds the register, `6c7e7190` a test-runner flag (`journey.sh`: `--experimental-transform-types`). `src` and `supabase/migrations` are byte-identical from `2aaac88a` to `6c7e7190` |
| Native | PR #377, `app/080-p0j` **`fb4794c5ef96e1debb4db211a2e681c68c7f5ee8`**, `mobile/` tree **`5aa03c303c5c1d7efe4768ab0513c780417116f4`**. Branch head `8458f859` adds only Aux's cut-package text and evidence; `mobile/` is identical. App contract (`release/requirements.json`) stays `2aaac88a`, the last commit that changed the backend surface |
| Integrated tree that is qualified | `6c7e7190` + `mobile/` and `.github/tests/mobile-stage-compat/manual.json` from `fb4794c5` → tree **`ac1e96513ac8cfeb9609be800f7218b8624b745b`** (Main's local commit `c9eb9672`, Aux's `0b5458db`: same tree). Not pushed |
| Not used (preserved) | #376 `f5a731f2` and `ef9cf531` (earlier native heads), #369 `1995f5ef`, #374 heads `5ec5fdbc`, `e2cd2380`, `bfcdbc13`, `2aaac88a` |

This file is updated on its own docs branch, not on `int/080-r`, so the frozen backend commit is unchanged. Merging this
docs branch into `int/080-r` before the cut would move #374's head; do not, unless the cut sentence is re-issued.

Real online payments are off. The review fixes in `bfcdbc13` (a stored page re-checked, one status snapshot) are mandatory before online payment activation. In the pilot they change no screen.

## 0a. Corrected successor (8 Dec night; accepted by the reviewer at `56c55b2f`)

Candidate 7 (`cand/080-app-7` `4cc1d65a`) is preserved unchanged. The successor is draft #384, `cand/080-successor`
**`56c55b2f`** (tree `c57b957e`). It is candidate 7 + 4 commits, and **every required check is green on that exact
revision**: web, checks, layout, stage-compat, credentials, browser-journeys, database-regression.

| | Revision | Change from candidate 7 |
|---|---|---|
| Backend | `fix/080-phone-shared` **`46b92d9b`** (frozen for this pair; #374 stays `6c7e7190`) | `src/lib/phone.ts` and its test copied byte for byte from Aux's `c6678ec4` (Paul approved); `browser-journeys` installs the `pg` driver (CI wiring). `supabase/` is unchanged: same fingerprints, contract `2aaac88a` |
| Native | `app/080-p0j` **`eed139f3`** (mobile tree `8222dbcd`) | `shared/types.ts` parity; `check-shared.sh` reports every difference; the layout harness covers the 0129 club page; `check-pending` counts `reserve_quoted` |

**G3 for the successor** (proposed to Aux, who confirms it with his manifest step):

> I authorize cutting MatchSlot 0.8.0 candidate 8 from native `app/080-p0j` at `eed139f32a474773b47ccb663ef2c99d81a72092` (mobile tree `8222dbcd`) with backend `fix/080-phone-shared` at `46b92d9be68a2532da4bd3d326020567163e364a`, push OFF, in-app payment OFF, photos paused. Generate and commit the release manifest. No build, OTA, deployment or migration.

Until Paul gives that authorization, the pair in §0 and candidate 7 stand. Merge M (§3) then uses this tree plus #380.

## 1. Expected migration fingerprints (sha256, first 16; unchanged since `5ec5fdbc`, re-checked on `6c7e7190`)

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

| # | Gate | Who | Status |
|---|---|---|---|
| G1 | Final qualification green on the integrated tree of §0 (door-closed matrix and Aux's integration) | Main + Aux | Aux: every row PASS or CAUGHT on `ac1e9651` (`8458f859` evidence). Main: door-closed matrix and the 0.7.x-client suites, see the qualification report |
| G2 | Aux's stage and release requirements match §0 | Aux | done: stage `080t` pins `2aaac88a`; its migration, staged and rollback files are byte-identical to `6c7e7190`; contract `2aaac88a` |
| G3 | Paul authorizes the cut, in Aux's agreed sentence (below) | Paul | **given by Paul to Aux directly (8 Dec night)**; Aux records the manifest |
| G4 | The EAS project has neither `EXPO_PUBLIC_PUSH` nor `EXPO_PUBLIC_FEE_PAYMENTS` set | Paul | open (screenshot of expo.dev → courtbook → Environment variables) |
| G5 | Paul authorizes the EAS **staging** build, both platforms, internal distribution, no OTA | Paul | open ("build candidate 7 for staging") |

**G3, the agreed sentence (typed exactly):**

> I authorize cutting MatchSlot 0.8.0 candidate 7 from native `app/080-p0j` at `fb4794c5ef96e1debb4db211a2e681c68c7f5ee8` (mobile tree `5aa03c30`) with backend #374 at `6c7e7190`, push OFF, in-app payment OFF, photos paused. Generate and commit the release manifest. No build, OTA, deployment or migration.

The app needs 0130 to book, and 0132 for the payment-state rules. So candidate 7 is tested only after B6 below. It may be **built** earlier.

## 3. Staging, in order (each row: its own authorization; preflight before, postcheck after)

Staging today: 0122, legacy door n/a (0133 not applied), push not configured. Every Staging database run is from
`int/pilot-26nov-staging` (the branch `staging-db` allows), as for 0.7.0, after merge M below.

**Before row 0 (Paul; each its own go; nothing here changes staging):**

| # | Action | Who | Must show |
|---|---|---|---|
| A | `staging-db` environment secret `STAGING_DEVICE_PASSWORD` (12+ characters; needed only at row 18) | Paul | listed under the environment's secrets, not as a repository secret |
| B | Temporary `staging-backup` branch rule for `ops/080-staging-preflight` (as on 4 Dec for `ops/staging-backup-keep`); `STAGING_BACKUP_PASSPHRASE` present there (set 4 Dec) | Paul | the rule listed |
| M | **One merge into `int/pilot-26nov-staging`: #381** (`cand/080-staging-int` `54a4a995`, pinned), after Paul's "int merge authorized" | Main | #381 = the qualified pair tree `ac1e9651` (#374 `6c7e7190` + `mobile/` from #377 `fb4794c5`) + #380 with #378 (`.github/` and `docs/` only); `src`, `supabase/migrations`, `supabase/staged`, `mobile` byte-identical to the pair; int is an ancestor; CI green on #381 at that exact commit; push CI green. **Not yet:** on 8 Dec night #381's mobile `checks` (shared copies: `phone.ts` and `types.ts`) and `layout` are red (see §0a) |

| # | Action | Authorization phrase (typed exactly) | Preflight / postcheck | Must show | Recovery |
|---|---|---|---|---|---|
| 0 | **Kept, verified staging backup** (#380, `keep_staging`): Actions → Database backup (verified) → from `ops/080-staging-preflight`, source `staging`, **keep_staging ticked**, keep_days 30; approve `staging-backup` | backup run (Paul) | the workflow's restore and comparison | `RESTORE VERIFIED … 0 different`, one `Kept: courtbook-staging-<date>.tar.gpg  sha256 <64 hex>` line; Paul downloads the file and checks its sha256 | — |
| 0b | **0.8.0 release preflight** (#380), read only, within 12 h of row 0 and right before row 1 | none (read only); `action` `rel080_preflight`, `evidence` = `<backup run id> <sha256>` | R1–R8 | `0.8.0 STAGING PREFLIGHT: READY (8 of 8)`: exact staging project; at 0122; the 12 files byte for byte; 0123's preflight; nothing in flight; tester sign-in; the kept backup ≤ 12 h, after the last migration | — |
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
| 15 | Candidate 7 installed on the Galaxy A17 and iPhone 11 | — | Aux's `DEVICE-SESSIONS-CORE-080.md` P1–P5 | P1–P5 ticked | uninstall |
| 16 | **Basic check of candidate 7, doors still OPEN** (Paul, `paul.tester@courtbook.test`, demo club at the desk) | — | B1–B7 below | all seven | stop before S1; the doors stay open |
| 17 | S1: close the legacy doors (Paul, 8 Dec: only after row 16) | `close the legacy booking doors on staging` | `b080_switch_preflight/postcheck` | 0.7.x answers `update_required`; 0.8.0 and the website still book; walk-ins work; existing bookings readable and cancellable | reopening is a separate reviewed decision |
| 18 | Synthetic device starting states (#378; after Aux's staging-mode files are reviewed and listed) — **separate authorization** | `load device fixtures on staging`; `evidence` = Aux's reviewed native commit | `device_fixtures_check` before; `device_fixtures_load`: identity, guard, five email accounts, one transaction, every real row unchanged | `device fixtures load: done`, 5 accounts, 2 clubs; loaded 06:00–20:00 Beirut, just before the sitting | `device_fixtures_remove` |
| 19 | **Paul tests** (core sessions, push off), Device Alpha on the Galaxy A17, Device Bravo on the iPhone 11 | — | — | — | — |
| 20 | Remove the fixtures after the sitting | `remove device fixtures on staging` | `device_fixtures_remove` | `remove: done`; no fixture row; every real row unchanged | — |
| 21 | One week's observation (O1) | — | Sentry `update_required` from 0.7.x, website reports | no unexpected caller | — |
| 22 | 0136 | later, its own PR into the folder | — | — | `0136_down` |

**Row 16, basic check (doors open; candidate 7 books through `reserve_quoted`, which the doors do not affect):**
- B1 the app opens, shows 0.8.0, and signs in as `paul.tester@courtbook.test`;
- B2 no notification-permission prompt (push off); no in-app payment offered (pay at the desk);
- B3 the demo club and its free courts are listed, and agree with the club page;
- B4 a booking at the demo club: the price is shown and confirmed, the booking is confirmed once;
- B5 it appears in My bookings and on the website's staff calendar;
- B6 cancel it: cancelled, the slot is free again;
- B7 a game: create, then see it under the club and in chat; leave or cancel it.

**Why the fixtures come after S1.** The fixture set includes a `fee_online` club, which 0133 refuses while the legacy
doors are open (`clubs_fee_online_needs_enforcement`); the workflow's guard refuses it up front. Paul's order (8 Dec):
install and basic check (rows 15–16) with the doors open, then S1, then the fixtures with their own authorization.

**Sign-in (decided, Paul 8 Dec).** The device accounts are dedicated staging email/password accounts
(`device.alpha@courtbook.test` …), made through Supabase Auth's admin API; no SMS, no fixed OTP. Password:
`STAGING_DEVICE_PASSWORD` (row A).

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
