# 0.8.0 staging authorization register (A5, 8 Dec): one ordered list for tonight

Status: **prepared, nothing executed. No remote action is authorized by this document.** Each row is executed only
after Paul gives that row's own authorization, in this order. A row that fails stops the list: record, and ask.

Final revision of this register: the release (candidate 9, 10 Dec) is named in §0. This file lives on `docs/080-final-register`, so the
commits it names are not its own.

## 0. The release: candidate 9 (reviewed 10 Dec; supersedes candidate 8, which is preserved and not built)

| | Revision |
|---|---|
| **Candidate 9** | #405 `app/080-recovery-fail-closed` **`56e79127847d7f3d6504a0e668ee46352c349baa`**, tree **`267255fd171ac94b6d6a19093ce60c6a2a32e3ce`**, mobile tree **`ad9636fefa7ff69b9689474d3f889ecfe832f6d6`**. **Independent code review passed at this exact commit (Paul, 10 Dec).** = candidate 8 `56c55b2f` (an ancestor) + the booking-recovery safety corrections: 15 files, all under `mobile/` (code: `secureStorage.ts`, `pendingReservation.ts`, `reservation.ts`, `unverifiedBookings.ts`, `app/club/[id].tsx`; the rest tests and the local harness). No SQL, configuration, version, identity, asset or contract change. Cut as `cand/080-app-9` at exactly this content with manifest `docs/native/release/manifest-080-c9.json` (Aux; see §2) |
| Candidate 9 manifest, Main's independent check (10 Dec) | `release-manifest.mjs generate --profile staging --base 46b92d9b` on a clean checkout of `56e79127` (mobile dependencies identical to candidate 8's): against `manifest-080-c8.json`, only `commit`, `tree`, `changes` differ; `nativeFingerprint` **`f9a193d7365639b9fae1c5a6c9509c276b8f74ce`**, version, runtime, identifiers, target, assets and backend (contract `2aaac88a` rev 2, minMigration `0132`) identical; `clean` true. `verify manifest-080-c8.json` on this tree fails on commit and source tree only, so candidate 8's manifest can never pass for candidate 9 |
| Why candidate 8 is not built | Booking-safety qualification (Aux, 10 Dec): an unreadable reservation-recovery record allowed a second reservation before the first was reconciled. Server evidence (Main, #375): money is protected server-side; a pay-at-club second booking at another court was possible. Paul's decision (b), 10 Dec: candidate 8 + the recovery correction only |
| Candidate 8 (preserved, not built) | `cand/080-app-8` **`56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26`**, tree **`c57b957ea4d49c1b75a25106b5221f03d5c05731`**. Paul authorized the cut (9 Dec); Aux's cut record and manifest `docs/native/release/manifest-080-c8.json` on `app/080-p0j` at **`99cf09e3`**; Main's check on a clean checkout: `PASS  this is the reviewed candidate 56c55b2fbfa8 for staging` (contract `2aaac88a`). Reviewer confirmed candidate, manifest, application-code parity and green CI |
| Backend | `fix/080-phone-shared` **`46b92d9be68a2532da4bd3d326020567163e364a`** = #374 `6c7e7190` + `src/lib/phone.ts` from Aux's `c6678ec4` (byte for byte) + the `browser-journeys` `pg` driver (CI wiring). `supabase/` identical to `6c7e7190`: fingerprints §1 unchanged |
| Native | `app/080-p0j` **`eed139f32a474773b47ccb663ef2c99d81a72092`**, mobile tree **`8222dbcdbc28124e09ae0cdce052bdb219c6a52d`** |
| Contract | `2aaac88a` (the last commit that changed the backend surface) |
| On staging's branch | Candidate 9 changes only `mobile/`; nothing is merged into `int/pilot-26nov-staging` for it. The staging database (0135, push off), the backend pair and the served website (`staging-web` `62c3fefb`) are unchanged. **Merge M done (9 Dec):** #385 merged into `int/pilot-26nov-staging` at **`20f15ad3b38dbbc405cb9ba6a989ee994c25afc5`** (parents `f701c52e`, `553b36c8`), tree **`2985ace6`** = candidate 8 tree + #380 (`.github/`, `docs/`) |
| Preserved, not used | candidate 8 `cand/080-app-8` `56c55b2f` (tree `c57b957e`; manifest `manifest-080-c8.json` at `99cf09e3`): never moved, never rebuilt from; candidate 7 `cand/080-app-7` `4cc1d65a` (tree `ac1e9651`; pair #374 `6c7e7190` + `fb4794c5`); #381, #382, #384 heads; #374 `6c7e7190` |

Real online payments are off. The review fixes in `bfcdbc13` (a stored page re-checked, one status snapshot) are in the backend and mandatory before online payment activation.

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

## 2a. Before Aux may build candidate 9 (10 Dec)

| # | Gate | Who | Status |
|---|---|---|---|
| C9-1 | Independent code review at the exact commit `56e79127` | reviewer | **done (Paul, 10 Dec)** |
| C9-2 | Qualification green on tree `267255fd` | Aux + Main | done: tsc clean; targeted 362/0; full jest 2684/0; `recovery-run.sh` door allowed 5/5 and refused 5/5; GitHub checks, layout, web, stage-compat success; doctor code rows PASS; Main's manifest check (§0) |
| C9-3 | Cut `cand/080-app-9` at exactly `56e79127` (tree `267255fd`); commit `manifest-080-c9.json` (`supersedes: cand-080-app-8`, reason "recovery records fail closed (#405)"); `verify --profile staging --backend-contract 2aaac88a` → `PASS` | Aux, on Paul's authorization | **done (10 Dec, Aux #405 comment 7590471260):** `cand/080-app-9` = `56e79127847d7f3d6504a0e668ee46352c349baa` (tree `267255fd`, mobile tree `ad9636fe`); `cand/080-app-8` untouched at `56c55b2f`. Manifest kept outside the frozen tree: `app/080-p0j` `efac2105` `docs/native/release/manifest-080-c9.json`. **Main's verify (10 Dec, clean checkout of `origin/cand/080-app-9`):** `verify manifest-080-c9.json --profile staging --backend-contract 2aaac88a` → `PASS this is the reviewed candidate 56e79127847d for staging`; manifest commit, tree and fingerprint `f9a193d7…` as in §0. Independently confirmed frozen at `56e79127` (Paul, 10 Dec) |
| C9-4 | G4 below (no `EXPO_PUBLIC_PUSH`, no `EXPO_PUBLIC_FEE_PAYMENTS` in the EAS project) | Paul | as G4 |
| C9-5 | EAS **staging** builds, both platforms, internal distribution, no OTA | Aux, on Paul's authorization | **Build refs (Paul's approval as recorded by Aux, #394 comment 7594108912, 10 Dec):** `build/080-c9-r1` = `9a9dc854` (candidate 9 + the `staging=0135` record; kept) — runs #19/#20 **failed at unit tests, nothing built** (`firebaseConfig.test.ts` inherited `APP_VARIANT` from the build environment); `build/080-c9` = **`b4a7498df46df0557fe6e8f8bc06a185ef26690d`** (#406, the test file only). **Main's independent check of #406 (10 Dec):** (1) `b4a7498d` vs `9a9dc854`: only `mobile/__tests__/firebaseConfig.test.ts` (+10); vs candidate 9: that file and `deployed-stages.txt` only; (2) `release-manifest generate --profile staging` on a clean checkout of `b4a7498d`: `nativeFingerprint` **`f9a193d7…`** (= candidate 9), clean; (3) under `APP_VARIANT=staging EAS_ENV=development CHANNEL=staging PROFILE=staging`: the test passes (26/26), the previous file fails 1 of 25 (reproduces #19/#20) and passes without that environment; whole app suite 208 suites, 2673 passed, 2 skipped, 0 failed. **Builds (10 Dec evening, at `b4a7498d`):** #21 Android `48601529312` **SUCCESS** (EAS `0455223e-eaad-4920-8e6b-b62853484846`, versionCode 3; installed on the Galaxy A17, Paul); #22 iOS `48601556472` **FAILED at Xcode** (EAS `8982c1b1-d7ce-4fcc-8b7c-e205c8eed6cb`: the 3 Dec staging ad hoc profile lacked Push Notifications / `aps-environment`, added by 0.8.0's `expo-notifications` plugin; a non-interactive build cannot sync capabilities); Apple correction by Paul, independently reviewed (Push enabled on App ID `app.matchslot.mobile.staging`; new ad hoc profile with Push + Sign In with Apple; same certificate, exp 13 Nov 2027; iPhone 11 kept; nothing revoked; no code change); #23 iOS `48631115206` **SUCCESS** (installed on the iPhone 11, Paul). Push registration, server push and payments stay off. Remaining sequence: `ACCEPTANCE-SEQUENCE-080.md`. Candidate 9 `56e79127` and its manifest unchanged. Main's earlier `build/080-app-9` `409fce00` (§3e) is **not used** (superseded by Aux's `build/080-c9`) |

Candidate 9 needs nothing new on staging: it uses the same backend contract as candidate 8, and staging is at 0135 (minMigration 0132).

## 2. Before Aux may build candidate 8 (superseded by §2a; kept as the record)

| # | Gate | Who | Status |
|---|---|---|---|
| G1 | Qualification green on the candidate 8 tree `c57b957e` | Main + Aux + reviewer | done: every required GitHub check green on `56c55b2f` and on #385 `553b36c8`; Aux's integration with manifest (`99cf09e3` evidence); `supabase/` unchanged since Main's door-closed matrix on `6c7e7190` |
| G2 | Aux's stage and release requirements match §0 | Aux | done: contract `2aaac88a`; migration, staged and rollback files byte-identical |
| G3 | Paul authorizes the candidate 8 cut | Paul | **done (9 Dec)**; manifest `99cf09e3` |
| G4 | The EAS project has neither `EXPO_PUBLIC_PUSH` nor `EXPO_PUBLIC_FEE_PAYMENTS` set | Paul | open (screenshot of expo.dev → courtbook → Environment variables) |
| G5 | Paul authorizes the EAS **staging** build, both platforms, internal distribution, no OTA | Paul | open ("build candidate 8 for staging") |

**G3, Paul's sentence (9 Dec):**

> I authorize cutting MatchSlot 0.8.0 candidate 8 from `cand/080-successor` at `56c55b2fbfa8007bd9c7d45f1529719ed7c2ea26` (tree `c57b957e`, mobile tree `8222dbcd`; backend `46b92d9b`, native `eed139f3`), push OFF, in-app payment OFF, photos paused. Candidate 7 stays as cut. Generate and commit the release manifest. No build, OTA, deployment or migration.

The app needs 0130 to book, and 0132 for the payment-state rules. So candidate 8 is tested only after B6 below. It may be **built** earlier.

## 3. Staging, in order (each row: its own authorization; preflight before, postcheck after)

Staging today: 0122, legacy door n/a (0133 not applied), push not configured. Every Staging database run is from
`int/pilot-26nov-staging` (the branch `staging-db` allows), as for 0.7.0, after merge M below.

**Before row 0 (Paul; each its own go; nothing here changes staging):**

| # | Action | Who | Must show |
|---|---|---|---|
| A | `staging-db` environment secret `STAGING_DEVICE_PASSWORD` (12+ characters; needed only at row 18) | Paul | **done (Paul, 9 Dec)** |
| B | Temporary `staging-backup` branch rule for `ops/080-staging-preflight`; `STAGING_BACKUP_PASSPHRASE` present there | Paul | **done (Paul, 9 Dec)** |
| M | **One merge into `int/pilot-26nov-staging`: #385** (`cand/080-staging-int-8` `553b36c8`, pinned) — **DONE 9 Dec**: merge commit `20f15ad3`, tree `2985ace6`; push CI all success (web, checks, layout, stage-compat ×2, credentials, browser-journeys, database-regression); both Vercel projects "Canceled by Ignored Build Step"; `staging-web` still `bf46015e`; `cand/080-app-7` `4cc1d65a` and `cand/080-app-8` `56c55b2f` untouched | Main | new int tree **`2985ace6`**; `src`, `supabase`, `mobile` = candidate 8 tree `c57b957e`; push CI green |

| # | Action | Authorization phrase (typed exactly) | Preflight / postcheck | Must show | Recovery |
|---|---|---|---|---|---|
| 0 | **Kept, verified staging backup** (#380, `keep_staging`): Actions → Database backup (verified) → from `ops/080-staging-preflight`, source `staging`, **keep_staging ticked**, keep_days 30; approve `staging-backup` | backup run (Paul) | the workflow's restore and comparison | `RESTORE VERIFIED … 0 different`, one `Kept: courtbook-staging-<date>.tar.gpg  sha256 <64 hex>` line; Paul downloads the file and checks its sha256 | — |
| 0b | **0.8.0 release preflight** (#380, corrected by #386), read only, within 12 h of row 0 and right before row 1 | none (read only); `action` `rel080_preflight`, `evidence` = `<backup run id> <sha256>` | R1, R2a, R2b, R3–R8 | `0.8.0 STAGING PREFLIGHT: READY (9 of 9)`: exact staging project; at 0122; the 12 files byte for byte; 0123's preflight; nothing in flight; tester sign-in; the kept backup ≤ 12 h, after the last migration | — |
| 1 | 0123 | `apply 0123 booking confirmations on staging` | workflow's own | all OK; `booking_confirmation_health` owed 0 | `0123_down` |
| 2 | 0124 | `apply 0124 push infrastructure on staging` | `push_0124_preflight/postcheck` | Q1–Q8 OK; the sender is not scheduled; `PUSH_ENABLED` unset | `0124_down` |
| 3 | 0125 | `apply 0125 m1 expand on staging` | `m1_0125_*` | OK — **DONE 9 Dec** (#328) | `0125_down` (only while the switched website is not served: before step 4, or after a step-4 rollback) |
| 4 | Website to staging-web | Vercel promotion (Paul's "go") | `deployed_accept` with the commit | `/api/health/m1` answers `switched` | redeploy the previous website |
| 5 | 0126 | `apply 0126 m1 restrict on staging` | `m1_0126_*` + probes | the served website answered `switched` 3 times from one deployment; postcheck OK | forward only (`0126_forward_fix.md`) |
| 6 | 0127 | `apply 0127 booking cutoff snapshot on staging` | `b080_0127_*` | OK | `0127_down` |
| 7 | 0128 | `apply 0128 walk-in request ids on staging` | `b080_0128_*` | OK — **DONE 9 Dec** (#334) | `0128_down` with the M1-switched website kept (walk-ins then refuse with `desk_update_required`); never the pre-M1 website, never `NEXT_PUBLIC_DESK_LEGACY_BOOKING` (correction 9 Dec, below) |
| 8 | 0129 | `apply 0129 availability api on staging` | `b080_0129_*` | OK — **DONE 9 Dec** (#335) | `0129_down` (website kept) |
| 9 | 0130 | `apply 0130 price acceptance on staging` | `b080_0130_*` | OK — **DONE 9 Dec** (#336) | `0130_down` (website kept; it then refuses, "Booking is being updated"); never `NEXT_PUBLIC_UNQUOTED_BOOKING` |
| 9a | Deployed website acceptance (§3c) | none (`deployed_accept`) | D0–D1c preflight | 41 ok, 0 FAIL — **DONE 9 Dec** (#337) | — |
| 10 | 0132 | `apply 0132 payment state on staging` | `b080_0132_*` | OK — **DONE 9 Dec** (#338) | `0132_down` (website kept; safe at any time) |
| 11 | 0133 | `apply 0133 legacy booking expand on staging` | `b080_0133_*` | OK; the door stays **open** — **DONE 9 Dec** (#339) | `0133_down` (only while no real club takes online fees; none can while the door is open) |
| 12 | 0134 | `apply 0134 lock order fixes on staging` | `b080_0134_*` | OK — **DONE 9 Dec** (#340) | `0134_down` (restores both definitions and the grants) |
| 13 | 0135 | `apply 0135 push token possession on staging` — **APPLIED 9 Dec** (#341); verified in row 14 (**DONE 10 Dec**, #345) | `b080_0135_*`, then api, smoke, cancel in the same run | OK, including **push-off verification** (below) | `0135_down` |
| 14 | Push-off verification and post-0135 checks (read-only for the database; throwaway fixtures only) | none (`verify`, `check`, `m86_worker_check`) | `b080_0135_postcheck.sql` lines; R14a–R14d | `push_delivery = off`; owner-only guard; `claim_push_work` gated; register and confirm refuse `push_disabled`, forget open; ledger closed to every client role; api 54, smoke 58 (S4 included), cancel 30, all clean-ups — **DONE 10 Dec** (#342–#345) | — |
| 15 | **Candidate 9** installed on the Galaxy A17 and iPhone 11 (candidate 8 is not installed) — **DONE** (Android #21, iOS #23, build commit `b4a7498d`; both show 0.8.0) | — | Aux's `DEVICE-SESSIONS-CORE-080.md` P1–P5 | P1–P5 ticked | uninstall |
| 16 | **Basic check of candidate 9, doors still OPEN** (Paul, `paul.tester@courtbook.test`, demo club at the desk) — **DONE: B1–B7 passed on both phones (Paul's device evidence, recorded 11 Dec; §16a)** | — | B1–B7 below | all seven | stop before S1; the doors stay open |
| 17 | S1: close the legacy doors (Paul, 8 Dec: only after row 16) | `close the legacy booking doors on staging` | `b080_switch_preflight/postcheck` | 0.7.x answers `update_required`; 0.8.0 and the website still book; walk-ins work; existing bookings readable and cancellable | reopening is a separate reviewed decision |
| 18 | Synthetic device starting states (#378; after Aux's staging-mode files are reviewed and listed) — **separate authorization** | `load device fixtures on staging`; `evidence` = Aux's reviewed fixture commit (§3d: the corrected version replaces `2df7be08`) | `device_fixtures_check` before; `device_fixtures_load`: identity, guard, five email accounts, one transaction, every real row unchanged | `device fixtures load: done`, 5 accounts, 2 clubs; loaded 06:00–20:00 Beirut, just before the sitting | `device_fixtures_remove` |
| 19 | **Paul tests** (core sessions, push off), Device Alpha on the Galaxy A17, Device Bravo on the iPhone 11 | — | — | — | — |
| 20a | Retire the fixture accounts after the sitting (#378) | `retire device fixture accounts on staging` | `device_fixtures_retire`: guard, token life measured (≤ 3600 s), then one transaction: ban, sessions and refresh tokens deleted | `retired: 5 …; remove possible from <time> UTC` | — |
| 20 | Remove the fixtures, at least 65 minutes after 20a | `remove device fixtures on staging` | `device_fixtures_remove`: refused before the token wait has passed; one transaction: data AND accounts | `remove: done`; no fixture row; every real row unchanged | — |
| 21 | One week's observation (O1) | — | Sentry `update_required` from 0.7.x, website reports | no unexpected caller | — |
| 22 | 0136 | later, its own PR into the folder | — | — | `0136_down` |

## 3a. Merge, backup and preflight: exact execution (prepared 9 Dec; nothing here is authorized yet)

Fixed values: staging ref `pwznauyioqykdwodwpvx`. Candidate 8 tree `c57b957e` = backend `fix/080-phone-shared`
`46b92d9b` + native `app/080-p0j` `eed139f3` (mobile `8222dbcd`), contract `2aaac88a`. Merge source #385
`cand/080-staging-int-8` `553b36c82488bbfcae4b3dc6a7d1e55172c6eb5a` (tree `2985ace69b530179231afd204e58b4994f8c1a76`) =
`cand/080-successor` `56c55b2f` merged with #380 `5a637985` (`.github/` and `docs/` only). `db-backup.yml` used for
row 0: blob `9278d319` (identical on `ops/080-staging-preflight` and in #385). Stop at the first failure; nothing is
retried with changed inputs without a new go.

**Gates before merge M (all must hold; Main checks and posts them on #385):**

| # | Gate | How it is checked | Pass |
|---|---|---|---|
| GM1 | Candidate 8 is cut by Aux (branch `cand/080-app-8` seen 9 Dec at `56c55b2f`, tree `c57b957e`; manifest verify still to be posted) | `git ls-remote origin` shows Aux's candidate 8 branch; `git rev-parse <it>^{tree}`; Aux's `release-manifest.mjs verify … --profile staging --backend-contract 2aaac88a` | tree `c57b957e`; `PASS this is the reviewed candidate …` |
| GM2 | The merge source is exactly what was reviewed | `git ls-remote` → `cand/080-staging-int-8` = `553b36c8…`; `git rev-parse 553b36c8^{tree}` = `2985ace6…`; `git diff --name-only 56c55b2f 553b36c8` lists only `.github/` and `docs/` | exact |
| GM3 | Every required check green on #385 at `553b36c8` | the PR's check runs: web, checks, layout, stage-compat, credentials, browser-journeys, database-regression | all success, none pending |
| GM4 | `int/pilot-26nov-staging` has not moved | `git ls-remote` → `f701c52ea78f18e7079f562fd5f3fdbc5a3b97a7` | exact |
| GM5 | `staging-web` has not moved | `git ls-remote` | `bf46015e2328422568ce25b7652ff556d666c960` (recorded 9 Dec) |
| GM6 | Paul's written "int merge authorized" | chat | present |

**M, the merge (Main):** mark #385 ready for review, then `PUT /repos/paulsaad/courtbook/pulls/385/merge` with
`merge_method=merge`, `sha=553b36c82488bbfcae4b3dc6a7d1e55172c6eb5a`, `commit_title` starting `[no-deploy]`.
Must show: `int/pilot-26nov-staging` tree = `2985ace6…` and `git diff 553b36c8 origin/int/pilot-26nov-staging` empty;
push CI on the merge commit all success; Vercel "Canceled by Ignored Build Step" on both projects; `staging-web`
unchanged. Stop if the API answers anything but merged, or the tree differs: nothing on staging has changed.

**Row 0, kept backup (Paul):**
1. GitHub → Actions → **Database backup (verified)** → **Run workflow** → *Use workflow from* **`ops/080-staging-preflight`**
   → source **staging** → **keep_staging ticked** → keep_days **30** → Run workflow → approve **staging-backup**.
   (Main first confirms `git rev-parse origin/ops/080-staging-preflight:.github/workflows/db-backup.yml` = `9278d319…`;
   that branch is not moved until rows 0–0b are done.)
2. Must show: the run green; its log `RESTORE VERIFIED` with `0 different`; one line
   `Kept: courtbook-staging-<date>.tar.gpg  sha256 <64 hex>`; the artifact listed on the run page.
3. Paul downloads the artifact, unzips it, and computes the file's sha256 (Mac: `shasum -a 256 <file>`; Windows:
   `certutil -hashfile <file> SHA256`): equal to the Kept line. Keep the file; the passphrase stays where it is.
4. Note the run number from the run page's address (`…/actions/runs/<number>`).
Stop if: the run fails, any difference is reported, there is no Kept line, or the sha256 differs. Nothing on staging
changed.

**Row 0, attempt 1 (9 Dec, run 48269530981, #23): failed safely, nothing kept.** Dump and restore succeeded; 173
checks, one different: `data public.deletion_worker` (row count equal). Likely cause, accepted by the reviewer: the
deletion worker's heartbeat (`record_deletion_worker_run`, scheduled at :07 :22 :37 :52 by `vercel.json`) was written at
the 09:22 tick, after the dump's snapshot and before the source fingerprint (data dump 09:22:02–09:22:32, fingerprint
09:22:32–09:22:52). `KEEP_STAGING` was `no`. **The strict verification stays unchanged.**

**Row 0, retry (Paul):** start the run just after a worker tick, at :23–:25 (or :08–:10, :38–:40, :53–:55), so the
~3-minute dump and the fingerprint finish before the next tick; nobody uses staging (website or apps) during the run;
keep_staging ticked. In the first step's log ("Run actions/checkout", its env block) `KEEP_STAGING: yes` must show; if
it shows `no`, cancel the run (nothing is changed). `ops/080-staging-preflight` still `5a637985`, `db-backup.yml` blob
`9278d319` (rechecked 9 Dec). If it fails the same way, stop and report; no change to the checks.

**Follow-ups (recorded, not authorized; separate from 0.8.0):**
- F-BK1 snapshot-consistent backup verification: compute the source fingerprint from the same database snapshot as
  the dump (e.g. an exported snapshot used by both), so writes during a backup can never cause a false difference and
  no mixture of states is ever accepted. The reviewer rejected the before/after acceptance proposal.
- F-BK2 input visibility: a `run-name` showing source and keep_staging, and an early log line, so a run that will not
  keep anything is visible before it starts.

**Row 0 done (9 Dec): backup run 48274113276 (#25)**, from `ops/080-staging-preflight` `5a637985`, started 09:45:53 UTC:
173 checks, 0 different, encrypted artifact kept; both downloaded fingerprints matched (Paul, reviewer). The preflight
must use it before **21:45 UTC on 9 Dec** (12 h), or a new backup is needed.

**Row 0b, attempt 1 (9 Dec, preflight #323, run 48278067492): stopped at R2, nothing changed.** R1 and secret placement
passed. (Correction, 9 Dec: the earlier note that "the backup evidence passed" was not supported. The backup-proof step
never fails its job, and its result is reported only at R8, which #323 never reached. With the defect found in attempt 2
it would have failed too. The run is no longer retrievable: API 404.) Cause: the script made its sessions read only only through `PGOPTIONS`, which libpq
sends as the `options` startup parameter; Supabase's session pooler (Supavisor) ignores it (supabase/supavisor#206),
so the session was writable and R2 refused. Correction **#386** (`fix/080-preflight-readonly` `e826a6d3`, `.github/`
only): every session sets `default_transaction_read_only = on` itself; R2a (marker, with its reason) and R2b
(`transaction_read_only = on` AND a probe write refused) separately; rehearsal 22/22.
**M2 — done (9 Dec, Paul: "M2 merge authorized"; reviewer accepted #386 at `e826a6d3`).** Gates rechecked before the
merge: head `e826a6d3`, tree `a9e023c3`, clean; checks on the head all success, both Vercel statuses "Canceled by Ignored
Build Step"; int `20f15ad3` an ancestor; diff only `.github/scripts/rel080-preflight.sh`,
`.github/scripts/device-fixtures/accounts.mjs`, `.github/tests/rel080-preflight.sh` (`src`, `supabase`, `mobile`,
`docs` unchanged). Merged with the head pinned → int **`687cae97`** (parents `20f15ad3` + `e826a6d3`), tree
**`a9e023c3`** (identical to the reviewed head; diff empty). Post-merge push CI: Workflow checks 48282980045 and Website
checks 48282979995 success; combined status success; both Vercel deployments "Canceled by Ignored Build Step"; no
deployment created. staging-web `bf46015e`, `cand/080-app-7` `4cc1d65a`, `cand/080-app-8` `56c55b2f` unchanged;
the 12 migration fingerprints and staged 0136 `9dcb217f91830e37` unchanged. Row 0b retry uses int `687cae97` and still
needs Paul's go, before 21:45 UTC.

**Row 0b, attempt 2 (9 Dec, preflight #324, run 48284162205, int `687cae97`): 8 of 9, nothing changed.** R1, R2a,
R2b and R3–R7 ok (R2 correction proven on real staging). R8 FAIL: the backup proof's job-log download got HTTP 401
(`staging-backup-proof.py` line 91). Cause: GitHub redirects the log request to a signed storage address on another
host; urllib copied the `Authorization: Bearer` workflow token onto the redirected request (Python issue 33661) and the
storage host rejected it. The job-scoped token (expired with the job) was sent to that host. Backup #25 itself is
unaffected (verified, kept). Correction **#387** (`fix/080-backup-proof-redirect` `2a669216`, `.github/` only): redirects
followed by the script, token to the GitHub API only, https only, ≤ 3 hops, signed query never printed, one-line
failures; backup decision unchanged; test `staging-backup-proof-http.py` 64/64 (in Workflow checks), guard mutations
all caught; rel080-preflight 22/22.
**M3 — done (9 Dec, Paul: "M3 merge authorized"; reviewer accepted #387 at `2a669216`).** Gates rechecked: head
`2a669216`, tree `ad7c4b3c`, clean; checks all success, both Vercel "Canceled by Ignored Build Step"; int `687cae97` an
ancestor; diff only `.github/scripts/staging-backup-proof.py`, `.github/tests/staging-backup-proof-http.py`,
`.github/workflows/workflow-checks.yml`. Merged with the head pinned → int **`7554922d`** (parents `687cae97` +
`2a669216`), tree **`ad7c4b3c`** (= reviewed head; diff empty). Post-merge push CI: Workflow checks 48289009640 (new
step 64 passed) and Website checks 48289009605 success; combined success; both Vercel skipped, no deployment.
staging-web `bf46015e`, cand 7 `4cc1d65a`, cand 8 `56c55b2f`, the 12 fingerprints and staged 0136 unchanged. Row 0b
retry uses int `7554922d` and needs Paul's go (backup #25 until 21:45 UTC).

**Row 0b, attempt 3 — done (9 Dec, preflight #325, run 48290330411, int `7554922d`): `READY (9 of 9)`.** R1–R8 ok;
R8 verified backup #25 (run 48274113276, sha256 `8a1b9b7e…3950b`, 1.6 h old). Reviewer verified the logs.

**Row 1 — done (9 Dec, Paul: "I authorize applying 0123 booking confirmations on staging"; Staging database #326, run
48293062214, int `7554922d`).** File `0123_booking_confirmations.sql` = `c2eee0851880eb31` (register). Preflight P1–P7 ok;
`applied 1 migration(s)`; postcheck Q1–Q10 all ok; Q4 8 bookings in the baseline, 0 with a ledger row; **Q5
`booking_confirmation_health`: 0 owed, 0 queued, 0 recovered in 24 h**; demo seed applied; 11 migrations still pending
(0124–0135, no 0131), so api/smoke/cancel not run (expected). Reviewer verified the logs. staging-web `bf46015e`,
cand 7 `4cc1d65a`, cand 8 `56c55b2f` unchanged. Next: row 2 (0124, push delivery OFF), authorized 9 Dec.

**Row 2 — done (9 Dec, Paul: authorized 0124 "keeping push delivery OFF"; Staging database #327, run 48295968245, int
`7554922d`).** File `0124_push_infrastructure.sql` = `a7256a44b05ee5a1` (register). Preflight P1–P5 ok (P3 push_sender
absent, P5 0 unread notices); `applied 1 migration(s)`; postcheck Q1–Q8 all ok (Q4 push_sender: exactly the seven sender
functions, no table right; Q8 statement 10 s, lock 1 s, idle 15 s); demo seed applied; 10 pending. Reviewer verified
the logs. Push delivery OFF: no schedule calls the sender (vercel.json schedules only the deletion retry; staging-web
`bf46015e` has no push route), push_sender is nologin with no token minted; `PUSH_ENABLED` / `EXPO_ACCESS_TOKEN` absence on
Vercel courtbook-staging is Paul's check. Next: row 3 (0125 M1 expand), authorized 9 Dec.

**Row 3 — done (9 Dec, Paul: authorized 0125; Staging database #328, run 48298529812, int `7554922d`).** File
`0125_m1_expand.sql` = `364c0798c5d3cd9b`. Preflight P1–P4 ok (P3 pre-M1 policies; P4 0 staff, 1 admin); `applied 1
migration(s)`; postcheck Q1–Q4 ok (13 functions, SECURITY DEFINER, signed-in only; policies and cancel_booking unchanged;
desk_occupancy returns when, never who); demo seed; 9 pending. Reviewer verified the logs.

**Row 4 — website moved (9 Dec, Paul: "Staging website switch authorized at exactly `62c3fefb…`"; rows 4–6 back to back
and full `deployed_accept` after 0130 accepted; #388 accepted by the reviewer, kept separate).** Before: staging-web
`bf46015e`, deploy branch `62c3fefb`, int `7554922d`, staging at 0125 (no staging-db run after #328), main `b3640276`;
`[no-deploy]` does not block staging-web (D8 `bf46015e`, D3 `8e696abf` (two parents), D2 `f0cf203a` all "Deployment has
completed" on courtbook-staging, skipped on courtbook). Move: `git push origin 62c3fefb…:refs/heads/staging-web`,
fast-forward `bf46015e..62c3fefb` at 12:53 UTC. Gate 1: courtbook-staging "Deployment has completed" (12:53:49 UTC);
courtbook (production) "Canceled by Ignored Build Step"; main still `b3640276`. Gate 6: staging-web `62c3fefb`; int,
candidates 7/8 unchanged; rollback `c0de10eb` on `deploy/080-a4b-staging-rollback`. **Row 4 — done.** Gates 2–5 (Paul,
9 Dec): `/api/health/m1` = `switched` with commit `62c3fefb645c4a179c4e111610e48621295d61a8` (three reloads);
`/api/health` `{"ok":true}`; a private window gets the Vercel login; `m86_worker_check` #329 (run 48308849169, reviewer
verified): WORKER CHECK PASS (expected active), last run 0.4 min ago on the new website's schedule, gate open, nothing
needs attention; staff calendar shows today and the existing bookings; admin fault tool loads (no cancellation done).
Next: row 5 (0126), authorized 9 Dec.

**Row 5 — STOPPED (9 Dec; Staging database #330, run 48310612881, int `7554922d`). 0126 IS APPLIED (committed, recorded
from `7554922`).** P1–P4 ok (0 staff, 1 admin); the served-website check ok (3 rounds, `62c3fefb`, contains `f8b59950`);
`applied 1 migration(s)`; postcheck Q1 (read own only), Q2 (owner only), Q3 (guards definer) ok; **Q4 STOP**: `expire_stale_holds
move_price_plan push_category push_text`. Not run (after the postcheck): the behavioural probes, the demo seed. Cause
(reviewer, confirmed by Main on a 0001–0126 scratch database): Q4's regex matched the string literal `'bookings'` in
0124's `push_category` / `push_text` (CASE over the argument, no table read). Correction prepared in draft **#389**
(`fix/080-m1-0126-q4-verify` `7a32d5a1`): Q4 corrected, `m1_0126_state.sql` V1–V5, action `m1_0126_verify` (phrase
`verify 0126 m1 restrict on staging`; applies nothing; probes rolled back), cases 33/33. **Revision 2 (`9a0bd4ac`,
review of rev 1):** the probes make their own booking and paid payment of a temporary player and a temporary staff member
(8 required rows: setup; owner 1/1; staff 0 booking and 0 payment through the tables; 1 through desk_bookings; paid
through desk_payment_states; cancel not_found; row unchanged; no data = all STOP), with 8 negative controls; Q4 back to
the original test, exempting only push_category(text) and push_text(text, boolean) by exact signature and 0124 body;
V1 checks 0126 applied after 0125. Cases 43/43; CI all success (Workflow, Website, Database checks incl. the suite).
**M4 — #389 merged (9 Dec, Paul: "I authorize merging #389 at exactly this revision"; reviewer accepted `9a0bd4ac`).**
Gates: head `9a0bd4ac`, tree `5de79f67`, clean, all checks success, Vercel skipped; int `7554922d` an ancestor; diff only
`.github/workflows/staging-db.yml`, `supabase/live/m1_0126_{postcheck,probes,state}.sql`, `supabase/tests/ci-suites.txt`,
`supabase/tests/m1/m1_0126_verify_cases.sh`. Merged with the head pinned → int **`8bb968f8`** (parents `7554922d` +
`9a0bd4ac`), tree `5de79f67` = reviewed head (diff empty). Post-merge push CI: Workflow checks 48341730885, Website checks
48341730603, Database checks 48341730803 (stage-compat, browser-journeys, database-regression incl. 43/43) all success;
both Vercel "Canceled by Ignored Build Step", no deployment. `src`, `mobile`, `public`, `package.json`, `next.config.ts`,
`vercel.json` unchanged; the 12 fingerprints and staged 0136 unchanged; staging-web `62c3fefb`, main `b3640276`, cand 7
`4cc1d65a`, cand 8 `56c55b2f` unchanged; no staging-db run since #330. Next: `m1_0126_verify` from int `8bb968f8`. Not done and not authorized:
merging #389, the verification run. 0126 not re-applied, its file unchanged, no privilege or policy changed, the
website not rolled back. **0127 (row 6) waits until `m1_0126_verify` passes.** Meanwhile on staging: staff and admins
read bookings and payments only through the 0125 functions (Q1–Q3); My bookings shows a load error until 0127.

**Row 5 verification, attempt 1 — STOPPED (9 Dec, `m1_0126_verify` #331, run 48346876816, int `8bb968f8`).** Fingerprint
`fa973f52861563b1` ×3, Q1–Q4 and V1–V5 ok; probe setup STOP `booking: outside_opening_hours`, rows 2–8 not tested; counts
and booking hash identical (nothing changed). Cause (Main, reproduced locally): staging's demo club is at the desk (every
run log: `demo clubs: … (at_desk)`), so the probes' simulated payment was refused (`wrong_payment_mode`,
`payments_no_money_at_desk`) at every open hour, and the hour loop reported only its last error (01:00 local). Correction
draft **#390** (`fix/080-m1-0126-probe-setup` `e6dc94cd`): the probes make their own temporary demo club (Asia/Beirut,
08:00–22:00, 60-minute grid, 14-day window), court, price rule, booking two days ahead at 10:00 local and payment; each setup
step names its error; assertions unchanged; cases 56/56 incl. staging-like settings (at the desk, limited hours, short
window, UTC+14, hidden demo clubs, blocked courts). **M5 — #390 merged (9 Dec, Paul authorized; reviewer accepted
`e6dc94cd`):** gates passed (head `e6dc94cd`, tree `bbad4624`, clean, all checks success, Vercel skipped, int `8bb968f8` an
ancestor, diff only `staging-db.yml`, `m1_0126_probes.sql`, the fixture and the cases test). Merged with the head pinned →
int **`ed52e2a1`** (parents `8bb968f8` + `e6dc94cd`), tree `bbad4624` = reviewed head. Post-merge push CI: Workflow
48354546944, Website 48354546517, Database 48354546235 (incl. 56/56) all success; both Vercel skipped, no deployment.
`src`, `mobile`, `public`, `package.json`, `next.config.ts`, `vercel.json`, the 12 fingerprints and staged 0136 unchanged;
staging-web `62c3fefb`, main `b3640276`, cand 7/8 unchanged; no staging-db run since #331. Next: `m1_0126_verify` retry from
int `ed52e2a1` (same inputs). 0127 not authorized.

**Row 5 — done; M1 verified on staging (9 Dec, `m1_0126_verify` #332, run 48361380490, int `ed52e2a1`; reviewer verified
the logs).** Fingerprint `fa973f52861563b1` (this branch, the applying commit `7554922`, the register); Q1–Q4 ok (Q4:
`expire_stale_holds move_price_plan`; exempt by exact body: push_category, push_text); V1–V5 ok (0126 once from
`7554922`, 13:18:20 after 0125 12:09:16, nothing later; cancel_booking body e442a031, definer, auth yes / anon no; one
read-own policy each, row security on; guards' bodies; the two exempt bodies); probes on a temporary club
(`zz-m1-probe-6f5bf452d6`, 2026-12-11 10:00 Beirut): owner 1 booking / 1 payment; staff 0 / 0 through the tables; 1
through desk_bookings; `paid` through desk_payment_states; staff cancel `not_found`; booking unchanged; counts
(accounts 10, staff rows 0, bookings 32, payments 0, clubs 1, courts 5, price rules 2) and booking hash `7fb87d0c…`
identical before and after. **0126 VERIFIED; nothing was changed.** Next: row 6 (0127), authorized 9 Dec.

**Row 6 — done (9 Dec, Paul: authorized 0127; Staging database #333, run 48365633946, int `ed52e2a1`; reviewer verified
the logs).** File `0127_booking_cutoff_snapshot.sql` = `687ba31a536f6fd5`. Preflight ok (0126 first; the column not there
yet; 1 club with a cutoff); `applied 1 migration(s)`; postcheck ok (the column and its source; recorded on new bookings by
the trigger; players may still cancel); demo seed applied; 7 pending (Main's "8" in the row 6 instructions was wrong: 7 is
right). Rehearsed locally first on a staging-like database. Next: row 7 (0128), authorized 9 Dec; its checks rehearsed
locally the same way (preflight 3/3, postcheck 5/5, seed ok).

**Row 7 — done (9 Dec, Paul: authorized 0128; Staging database #334, run 48366791079, int `ed52e2a1`; reviewer verified
the logs).** File `0128_staff_book_requests.sql` = `bcfd384ef24c8253`. Preflight 3/3 ok; `applied 1 migration(s)`; postcheck
5/5 ok (ledger present, row security on, no client grant; staff_book_req for signed-in staff, not anonymous;
desk_request_outcome; desk_withdraw_request); demo seed applied; 6 pending; demo club still `at_desk`.

**Correction (Paul, 9 Dec): website recovery after 0126 must stay M1-compatible.** 0126 is applied, so the pre-M1
website (staging-web `bf46015e`'s files; rollback commit `c0de10eb` on `deploy/080-a4b-staging-rollback`) must **never** be
served again: its staff tools read the tables directly and lose bookings under 0126. `c0de10eb` is retired (kept as a
record only). Every recovery from here keeps a website at or after the switch commit `f8b59950` (today `62c3fefb`):
- **0128:** `0128_down` (separate approval) with the current website kept; its walk-ins then refuse
  (`desk_update_required`, nothing booked). Never set `NEXT_PUBLIC_DESK_LEGACY_BOOKING=1` (it books without duplicate
  protection). The header of `supabase/rollback/0128_down.sql` still says "roll the website back FIRST"; read it as the
  above (comment-only correction to follow in its own PR).
- **0129 / 0130:** the current website already falls back (0129) or refuses (0130, "Booking is being updated"); undo with
  the website kept, never `NEXT_PUBLIC_UNQUOTED_BOOKING=1`.
- A website defect after 0126 is fixed forward with a new M1-switched build (`0126_forward_fix.md`).

**Row 8 (0129) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0128, demo club at the desk, a
future booking, a block): preflight 2/2, 0129 applied, postcheck 3/3, seed ok. As a visitor and as a player, on that data:
`club_slots`, `club_day_order`, `club_day_summary_for`, `quote_prices` answer without error; the booked hour and the
blocked hours are never offered; with demo clubs hidden every call answers `club_not_found` / nothing; with 18:00–20:00 on a
90-minute grid, one slot per court; a 1-day window offers tomorrow and nothing after. All six 0129 functions are SECURITY
DEFINER, so the 0126 postcheck's Q4 still passes after 0129. Observation (pre-existing, 0036, not 0129): `quote_price` steps
by the club's grid, so a length that is not a multiple of it (60 minutes on a 90-minute grid) is priced as the full step;
booking such a length is refused by the slot check.

**Row 8 (0129) — DONE 9 Dec:** Staging database #335, run `48368522807`, from int `ed52e2a1`: fingerprint
`58b21fe57054eae9`, preflight 2/2, `applied 1 migration(s)`, postcheck 3/3, demo seed; 5 pending (0130, 0132–0135); demo club
still at the desk. Verified independently by the reviewer.

**Row 9 (0130) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0129, seed, demo club at the desk):
preflight 2/2, 0130 applied, postcheck 3/3, seed ok, demo club still at the desk. As players, through `booking_quote` /
`reserve_quoted`: at the desk the quote is 20.00 court, 0.00 fee, 0.00 online, 20.00 at the club; reserving at it books;
the same token replayed answers the same booking (`replayed`), one booking, recorded 20.00/0.00; a second player, or the same
player with a new token, is refused `slot_taken`; a price raised after the quote answers `price_changed` with the new quote
(20.00 → 35.00) and books nothing, and the retry at the new quote books at 35.00; a quote for another time answers
`quote_mismatch`; a tampered lower price answers `price_changed`, nothing booked; the club switched to another payment mode
after the quote answers `price_changed`, nothing booked; a visitor is refused (permission denied); 0.7.x `book_at_desk` still
books (doors open until row 17); 60 minutes on a 90-minute grid is refused `bad_duration`. Race: two sessions on one hour,
one booked, the other waited on the lock (~2.6 s) and was refused `slot_taken`; one booking. CI on int `ed52e2a1`:
`price.sh`, `price_controls.sh`, `price_undo.sh` PASS.

**Row 9 (0130) — DONE 9 Dec:** Staging database #336, run `48377958804`, from int `ed52e2a1`: fingerprint
`d9eda83114a499e2`, preflight and postcheck all OK, `applied 1 migration(s)`, demo seed; 4 pending (0132–0135); demo club
still at the desk. Verified independently by the reviewer.

**Merge M6 (#391, authorized 9 Dec) — DONE:** reviewed head `1e31509b` merged into `int/pilot-26nov-staging`, merge commit
**`dd4b627c`** (parents `ed52e2a1` + `1e31509b`, tree `b63e5246`, equal to the reviewed head's tree). Against `ed52e2a1` it
changes only `supabase/tests/staging_deployed_accept.mjs` (3 lines). Website files equal staging-web `62c3fefb`'s; `mobile/`
equals candidate 8's; all 12 migration fingerprints unchanged; push CI all success (Website checks 48378774305, Database checks 48378774525: web, stage-compat, database-regression, browser-journeys); both Vercel projects skipped (Ignored Build Step); main
`b3640276`, staging-web `62c3fefb`, candidates 7 `4cc1d65a` and 8 `56c55b2f` untouched.

**Row 9a — DONE 9 Dec:** `deployed_accept` #337, run `48383761875`, from int `dd4b627c`, expected_sha `62c3fefb`, worker
active, known_gaps empty: 41/41 ok, 0 FAIL, every fixture removed (verified independently by the reviewer). Paul's manual
desktop acceptance passed: correct price shown and accepted; confirmed at $20, payable at the club; six-hour cancellation
cut-off correct; in My bookings; confirmation notice received; the reserved hour no longer offered; cancelled; offered again.

**Row 10 (0132) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0130, seed, demo club at the desk,
plus a temporary demo club taking a simulated online fee with three players' pre-0132 attempts: one closed by CourtBook's own
timeout, one failed by the provider, one still starting). Fingerprint `542da5b63ee645df`. Preflight 5/5 OK (2 unresolved
attempts reported for information), 0132 applied, postcheck 7/7 OK, seed ok, demo club still at the desk. Backfill: the
timed-out and the starting attempt stay unresolved, the provider-failed one is resolved. As players: the player with the
timed-out attempt reads `unresolved` and is refused a new online-fee hold and a second attempt of that payment
(`other_payment_unresolved`), but still books at the desk club through `reserve_quoted` (confirmed); the provider-failed
player reads `clear` and may retry; a fresh player reads `clear` and may hold. The provider's late success on the timed-out
attempt while the hold was live confirms the booking (confirmed / paid); the same callback again answers `already_recorded`;
the player then reads `clear`. An open attempt aged 25 h no longer blocks its player (`clear`, new hold allowed) and stays in
the sweep (`attempts_to_check`). Two simultaneous attempts on one payment: one started, the other waited on the lock
(~1.6 s) and was refused `attempt_in_progress`; one attempt. Refused: a player calling `payment_state_for` or
`record_attempt_result`, a visitor calling `my_payment_state`. The 0.7.x `hold_slot` at the desk club still answers
`wrong_payment_mode` (unchanged). `0132_down` on a copy: applies cleanly, removes `my_payment_state` and `provider_final_at`,
keeps every booking and attempt, and desk booking still confirms. `d1_window.sh` (the 24-hour rule at and around its
boundary) on that state: 27/27. CI on int `dd4b627c`: Database checks (including the payment simulator and its controls) PASS.
`hold_slot` in 0132 differs from 0110's only by the player row lock (`for no key update`) and rule P.

**Row 10 (0132) — DONE 9 Dec:** Staging database #338, run `48387523297`, from int `dd4b627c`: fingerprint
`542da5b63ee645df`, preflight 5/5 OK, `applied 1 migration(s)`, postcheck 7/7 OK, seed; 0 unresolved payment attempts;
0 real clubs taking online fees; 3 pending (0133–0135). Verified independently by the reviewer.

**Row 11 (0133) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0132, seed, demo club at the desk,
a temporary demo club taking simulated payments, a 0.7.0 desk booking made before 0133). Fingerprint `9936889a3da9f4b1`.
Preflight 4/4 OK, 0133 applied, postcheck 7/7 OK (the door `allowed`), seed ok (the door still `allowed`), demo club still
at the desk. Compatibility with the installed 0.7.0 apps: `hold_slot`, `book_at_desk`, `reserve_quoted`, `booking_quote`
have identical signatures, result types, definer flag and grants before and after; `hold_slot_core` is 0132's `hold_slot`
body unchanged; `book_at_desk_core` is the previous `book_at_desk` body with only the player lock as `for no key update`;
`reserve_quoted` differs from 0130's only by calling the two cores. With the door open, as 0.7.0 does: `book_at_desk` at the
desk club books at 20.00, the same token answers the same booking (`already`), a second player on that hour gets
`slot_taken`; `hold_slot` at the desk club answers `wrong_payment_mode` as before, and at a demo simulated club holds
(21.00); the booking made before 0133 cancels; `reserve_quoted` books. Players cannot call the cores; a player cannot write
the switch (permission denied) and the server key cannot either (`legacy_booking_owner_only`); a real club cannot be
switched to online fees while the door is open (`legacy_booking_open`), a demo club can. On a throwaway copy only (S1 is not
authorized): with the door closed, 0.7.0 `book_at_desk` and `hold_slot` answer `update_required`, `reserve_quoted` still
books, existing bookings still cancel. `legacy/enforce.sh` on that state (its fixture club `other` added): 30/30, LEGACY
ENFORCEMENT: PASS, including `0133_down` and re-applying 0133 (L14, L15); its control (`CONTROL=nodoor`) fails as it must.

**Follow-up F-LC1 (recorded, not authorized; mandatory verification before any real online payment is activated):** the
financial safety of a provider's success that arrives after the 24-hour uncertainty window (0132 rule P). Locally
(`d1_window.sh` E7, E8, X2) such a success is recorded once and owed back (`refund_due`), never confirms a booking, and no
refund obligation is erased. Before activation, verify it end to end with the real provider in its test mode: a late success
after 24 h, and after the hold has ended, while the same player has since paid another booking; exactly one charge per
provider reference; the payment and the charge both `refund_due`; it appears in reconciliation health and the finance check;
the refund is executed and recorded once (no double refund); the player is told; the booking is never revived.

**Row 11 (0133) — DONE 9 Dec:** Staging database #339, run `48394949355`, from int `dd4b627c`: fingerprint
`9936889a3da9f4b1`, preflight 4/4 OK, `applied 1 migration(s)`, postcheck 7/7 OK; the legacy booking doors `allowed`;
0 real clubs taking online fees; 2 pending (0134, 0135). Verified independently by the reviewer.

**Row 12 (0134) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0133, seed, demo club at the desk,
the doors `allowed`, the test suites' fixture club `other` and four fixture accounts). Fingerprint `053a6a591cf2b36d`.
Preflight 4/4 OK, 0134 applied, postcheck 5/5 OK, seed ok, the doors still `allowed`, demo club still at the desk. What
changes, compared on the database: `close_club` gains only the `lock_courts` line before its insert (same signature, definer,
search_path, grants); `expire_stale_holds` gains only the court lock and `order by id`, and loses EXECUTE for authenticated
and service_role (both now `permission denied`). Every caller of `expire_stale_holds` (`hold_slot_core`,
`book_at_desk_core`, `staff_book`, `record_attempt_result`, the blocks and bookings triggers) is SECURITY DEFINER, and
nothing in the website, the app or the workflows calls it. Control on the same state BEFORE 0134: the seeded booking stress
(seed 7, 1,000 operations, 8 workers) fails with five 40P01 deadlocks (club_close, expire, reserve, reserve_compete,
lost_response). AFTER 0134 (these suites close the doors on their own throwaway copy, as S1 will): seeds 7, 42 and 1001
(1,000 operations, 8 workers each) PASS with 0 unexpected errors; seed 2026, 50,000 operations, 16 workers (57,684 calls,
4,111 bookings): PASS, 0 unexpected errors, invariants and the finance check clean. Lock-order audit `lock_audit.sh`
(callbacks vs cancellation, moves vs cancellation, callbacks vs deletion, …): 152/152. `booking_races.sh`: 103/103, and at an
online-fee club (`FEE=1`): 126/126 (with the test shims `run.sh` installs). Payment stress `stress_m12.sh`: 48/48.
`deletion_lock_order.sh`: 5/5. With the doors open, as staging will be: ten rounds of six 0.7.0 `book_at_desk` and six
`reserve_quoted` racing for one hour: exactly one booking per hour, every other call `slot_taken`; eight rounds of
`close_club` racing reservations on every court, cancellations and 0.7.0 bookings into the closing hours: no deadlock, no
unnamed error, no booking under a closure (refusals by name only: `slot_taken`, `block_overlaps_booking`,
`overlaps_existing_block`, `too_many_upcoming`). `0134_down` on a copy applies cleanly and restores both definitions and the
client grants.

**Row 12 (0134) — DONE 9 Dec:** Staging database #340, run `48397537117`, from int `dd4b627c`: fingerprint
`053a6a591cf2b36d`, preflight 4/4 OK, `applied 1 migration(s)`, postcheck 5/5 OK; 1 pending (0135); doors `allowed`.
Verified independently by the reviewer.

**Row 13 (0135) — authorized 9 Dec; rehearsed locally on a staging-like database** (0001–0134, seed, demo club at the desk,
doors `allowed`, no push device rows, as staging). Fingerprint `6dde2a6eceffd4bf`. Preflight 3/3 OK, 0135 applied,
postcheck 10/10 OK (delivery `off`, owner-only switch, `claim_push_work` gated, register and confirm refuse
`push_disabled`, forget open, challenge table and ledger closed to every client role and the sender), seed ok, doors still
`allowed`, demo club still at the desk. With push OFF, as players, visitors, the server key and the sender: registering and
confirming answer `push_disabled` and store nothing; forgetting answers (`stale`); a player cannot switch delivery
(permission denied) nor can the server key (`push_delivery_owner_only`); players cannot read the challenge table or the
ledger; a visitor cannot confirm; the sender claims 0 jobs; afterwards delivery `off`, 0 devices, 0 challenges, 0 outbox rows.
Token ownership, hostile claims, reassignment and revocation (these suites switch delivery on in their own throwaway copy
only): `push_off.sh` 30/30; `p801.sh` 21/21 (F-801-A ledger limits, F-801-B moved token unproven); `push.sh` registration,
ownership and possession checks R1–R14 all ok (42) — its chat checks H1–H10 and F3 need `run.sh`'s full chat fixtures
locally, and the whole suite PASSES in CI on int `dd4b627c` (Database checks 48378774525: `push.sh`, `push_controls.sh`
incl. CONTROL=noproof caught by R12c, `push_undo.sh`); `push_controls.sh` 9/9; `push_undo.sh` 11/11.

**§3d. The 0135 run also runs the post-apply checks.** 0135 is the last migration on the branch, so the same run then builds
the website and runs `api` (`staging_api.mjs`), `smoke` (`staging_smoke.sh`) and `cancel` (`staging_cancel.sh`) against
staging, with throwaway accounts and courts removed after. Two of them use the clock: `smoke` S4 needs 11:00–21:30 Beirut
and `cancel` L needs 08:00–20:00 Beirut; outside those hours each reports a section "not run" as a FAIL, after 0135 is
already committed. Hence: start the run between 11:00 and 19:00 Beirut. Rehearsed on the post-0135 staging-like state in a
separate local database whose clock was set to 13:00 Beirut: `staging_smoke.sh` 58/58 (STAGING SMOKE OK),
`staging_cancel.sh` 30/30 (STAGING CANCEL OK); at the real clock (22:40 Beirut) both fail exactly on the "not run" section.
`staging_api.mjs` needs Supabase Auth and cannot run locally; the database calls it makes were tried on that state as the
same roles: desk booking and its token read-back, `my_agenda`, cancellation, the website's 4-argument `hold_slot` and the
app's token `hold_slot` at the demo club switched to simulated (payment `court_and_fee`/`simulated`, which
`/api/pay/simulate` accepts), the server's `confirm_payment` (confirmed), the owner's own `confirm_payment` refused,
`staff_book`, `move_booking` 4 arguments (`move_needs_reload`), `quote_move` (reprice 20.00 → 30.00): all as the script
expects.

(Row 14's earlier draft is superseded by the completion procedure above.)

**Row 13 (0135) — APPLIED 9 Dec, final verification outstanding:** Staging database #341, run `48401733029`, from int
`dd4b627c`: preflight 3/3 OK, 0135 applied and committed, postcheck 10/10 OK (push-off verified), seed, 0 pending migrations;
then the post-apply checks: website build OK, `api` 54/54, `smoke` 50/51 with S4 "not run" (Beirut time window, counted as
a FAIL by design), so the run stopped and `cancel` did not run. Verified independently by the reviewer. 0135 is neither
re-applied nor undone: what remains is to run the two checks inside their windows (row 14).

**Row 14 — completing the verification (Paul; nothing is applied or undone; throwaway fixtures only):** start between
**11:00 and 19:00 Beirut**, Actions → Staging database, branch `int/pilot-26nov-staging` (`dd4b627c`):
- R14a `verify` — action `verify`, confirm_ref `pwznauyioqykdwodwpvx`, everything else empty. Runs `api`, `smoke` and
  `cancel` in one run (the `apply` step runs only for action `apply`). Must show: API checks all ok (54), `STAGING SMOKE OK`
  (51 checks, S4 included), `STAGING CANCEL OK`. (Equivalent if preferred: action `smoke`, then action `cancel`, each with
  everything else empty; `smoke` needs 11:00–21:30 and `cancel` 08:00–20:00.)
- R14b `check` — action `check`, everything else empty: `(none: every migration on this branch is applied)`.
- R14c `m86_worker_check` — worker_expected `active`, everything else empty: PASS.
- R14d unchanged: doors `allowed`, push `off` (both shown again by nothing here changing them; 0135's postcheck showed `off`),
  demo club at the desk (the scripts restore its mode; their Z1 lines say so), 0 real clubs taking online fees.
Stop rules: any FAIL other than a "not run" outside the window → stop, send the run id; do not retry a red check without
Main reading it. A "not run" means the window was missed: run it again inside the window.

**Follow-up F-TW1 (recorded, not authorized; mandatory test-harness correction before the production release):**
`staging_smoke.sh` S4 (bookings "in progress" around now) and `staging_cancel.sh` L (inside the cutoff, in progress) depend
on the Beirut wall clock and the demo club's opening hours, so a post-apply run outside 11:00–21:30 / 08:00–20:00 reports
"not run" as a FAIL after the migration is committed (#341). Correction: give those sections their own temporary club whose
opening hours and price rules cover the time of the run (as `m1_0126_probes.sql` does since #390), so every section runs at
any hour, without weakening an assertion; regression-test the correction at several clock times (the local rehearsal of
9 Dec used a database whose clock was set to 13:00 Beirut). Until then, every run that includes `smoke` or `cancel` starts
between 11:00 and 19:00 Beirut.

**Row 14 progress (9 Dec, evening; verified independently by the reviewer):**
- `verify` #342, run `48404302411`: API 54/54; `smoke` failed only on the time-dependent S4 section (outside its window);
  both clean-up checks (Z1) passed. To be repeated inside the window (or after F-TW1 is reviewed and authorized).
- `check` #343, run `48406505562`: zero pending migrations, highest applied 0135. **R14b done.**
- `m86_worker_check` #344, run `48407090212`: deletion worker active, heartbeat 8.8 minutes, gate open, nothing needs
  attention. **R14c done.**
Remaining: R14a, the complete `verify` (api, smoke with S4, cancel) inside 11:00–19:00 Beirut.

**Row 14 — DONE (10 Dec; verified independently by the reviewer and by Main from the run log).** R14a: `verify` #345,
run `48518120996`, branch `int/pilot-26nov-staging` = `dd4b627c`, started 09:47 UTC (11:47 Beirut, inside the window),
success: `STAGING API OK` (checks 54, failures 0), `STAGING SMOKE OK` (checks 58, failures 0, S4a–S4h all ok),
`STAGING CANCEL OK` (checks 30, failures 0); every clean-up check (Z1 of api, smoke and cancel) ok; nothing applied or
undone. With R14b (#343) and R14c (#344) above and R14d unchanged (doors `allowed`, push `off`, demo at the desk, no
real club `fee_online`): **0.8.0 staging verification complete through 0135.** Next rows (15 onwards: candidate 8 on
the devices, the basic check with the doors open, S1) each need their own authorization; candidate 8 stays frozen at
`56c55b2f`. Nothing in production changed.

**Follow-up F-UD1 (recorded, not authorized; before the production release):** correct the header comment of
`supabase/rollback/0128_down.sql` ("roll the website back FIRST") to the M1-compatible recovery above. Comment only; the
file's fingerprint is not part of the migration set.

**Follow-up F-QP1 (recorded, not authorized; before the production release):** `quote_price` (0036), and therefore
`booking_quote` (0130), prices a length that is not a multiple of the club's grid as a full grid step (60 minutes on a
90-minute grid is quoted 52.50). No booking results: `reserve_quoted` and every booking path refuse it (`bad_duration`). The
quote should refuse it the same way (a new migration with its own review), and the website should not offer such a length.

**Follow-up F-DA1 (found 9 Dec; the post-0130 acceptance gate depends on it):** `staging_deployed_accept.mjs` was written for
the 0.7.0 calendar. On the 0.8.0 website it stops at S4: the calendar's booking label is now "name, time, kind, [phone],
court" (court last), and the block label "reason, time, court, blocked"; the script looks for "name, court, …". With those
three selectors corrected (test-only, no website change), the local rehearsal against the 0.8.0 website passes in full.
Correction: draft **#391** (`fix/080-deployed-accept-labels` `1e31509b`, test-only, 3 lines); evidence on a database at
0001–0130 + seed (= staging after row 9): controls C1–C3 caught with 0 writes, 41 ok / 0 FAIL, cleanup checksum identical,
isolation 5/5. Its merge into int needs Paul's authorization, before 9a.

**Follow-up F-LB1 (recorded, not authorized; mandatory before the production release):** `live-backup-proof.py`
has the same `get()` and would fail the same way (and send the token to the storage host); apply the #387 correction.
Minor: R7's message still says "for the basic check of candidate 7" (wording only; candidate 8 is the release).

**Follow-up F-RO1 (recorded, not authorized; mandatory, separate review before the production release):** `PGOPTIONS` read-only is also relied on in
`live-db.yml` (live read-only checks), `db-backup.yml` (source fingerprint), `credential-check.py`, and staging-db
`m3_accounts` / `m3_moderator`. Their statements only read, but through the pooler the read-only belt is absent; each
should set it in-session and prove it, as R2b does.

**Row 0b, release preflight (Paul; read only; within 12 h of row 0 and right before row 1):**
1. GitHub → Actions → **Staging database** → **Run workflow** → *Use workflow from* **`int/pilot-26nov-staging`** →
   action **`rel080_preflight`** → evidence **`<run number> <sha256>`** (one space) → every other input empty or at its
   default → Run workflow → approve **staging-db**.
2. Must show: job *Secret placement check* prints `verified staging backup: run <number> …`; job *staging* prints
   R1–R8 each `ok` and `0.8.0 STAGING PREFLIGHT: READY (9 of 9). Nothing was changed.` (R1, R2a, R2b, R3–R8)
3. Stop on any FAIL; the row names the cause (R1 identity, R3 not at 0122, R4 files differ, R5 0123 preflight, R6
   something in flight: wait and rerun, R7 tester missing, R8 backup: take a new one). Nothing on staging changed.

Then row 1 (0123), with its own phrase and go. The release does not wait for the fixture gates (rows 18–20).

**Row 16, basic check (doors open; candidate 9, like 8, books through `reserve_quoted`, which the doors do not affect):**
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
- Between steps 4 and 9, the website's own booking **fails closed**: without 0128 and 0130 it refuses rather than booking unprotected (FINDINGS-7DEC F20). **Correction (9 Dec, stage-compat):** it also *needs* 0127: My bookings, a booking's page and the payment page read `bookings.cancel_cutoff_hours` and show a load error until 0127 is applied (no wrong data, nothing booked). So steps 4, 5 and 6 run back to back, and the full `deployed_accept` runs after step 9 (§3b). It reads availability with the fallback (0129). The 0.7.x app keeps booking through the open door. This is acceptable on staging with test accounts. On live, a separate decision is needed: steps 4–9 back to back, or an A website.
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

## 3d. Device fixture correction before row 18 (10 Dec; in progress, nothing loaded)

The reviewer accepted #394's retire and concurrency corrections at `5b9533de`. Before row 18, one fixture correction
(Aux's pinned `00-common.sql` at `2df7be08`):
1. `app.payment_provider = 'whish'` is set only on a disposable local database (today it also runs in the staging load
   session, where a fee hold at Device Fee Club was accepted inside that session only);
2. `is_demo` is written explicitly for both fixture clubs (`false`: Device Fee Club is a real, non-demo `fee_online`
   club, so the database refuses its fees while staging's provider is `simulated`);
3. a new fixture version, pinned commit and checksums in #394, a full rehearsal, and candidate 9 compatibility;
4. #394's final head goes to independent review and to Paul for merge authorization.

This does not touch candidate 9 and does not delay its builds (row 15/16 do not use fixtures). Row 18 stays
separately authorized and names the new fixture commit as its evidence.

**Prepared (Main, 10 Dec), awaiting Aux's confirmation and independent review:**

| | |
|---|---|
| Fixture commit (row 18 `evidence`) | `fx/080-device-fixtures-c9` **`2af15931f593f79720d3358810aa8d707ce14002`**, version **`dfx-080-c9.1`** (= #392 `2df7be08` + `785c1c3e` correction + a test-only app-check fix); `00-common.sql` sha256 `48d5d725…`, the other 9 staging files unchanged |
| #394 head | **`4cb6346ceaeeaade8f59134f72cf48c709780f87`** (tree `e413412d`): pins the commit above; end-load refuses a load whose session provider was changed by a fixture file |
| Evidence | rehearsal 102/102 (P3 provider stays simulated; P4 the old file refused; P5/P5b is_demo); Aux's selftest 29/29; app-check 5/5 also with candidate 9's app code; merge rehearsal on int clean |

Then: Paul's merge authorization for #394 (separate), and row 18 with `evidence` = `2af15931…`.

**Merged (10 Dec, 22:39 UTC, Paul's authorization: "merge #410 instead of #394", approved head `ccddb0e4`):**

| | |
|---|---|
| Pre-merge checks | #410 head `ccddb0e4c61b684478e21fe5a510382b8f66724a`, base int `dd4b627c` (an ancestor); exactly one commit on #394's `4cb6346c`, changing only `.github/tests/staging-device-fixtures.sh`, `.github/tests/staging-device-fixtures-controls.sh`, `docs/release/FIXTURES-C9-QUALIFICATION.md`; `.github/scripts` and `.github/workflows` byte-identical to #394; `files.sha256` `# ref 2af15931…`, branch `fx/080-device-fixtures-c9` still at it; Aux's confirmation (#392, 20:23 UTC) not withdrawn; expected tree `9bfcbf01` |
| Merge commit | **`27951a1359a0010de7713a875ca3b34c4ba3684f`**, tree **`9bfcbf011514698baf51f7e4421298152e68f870`** (= the approved head's), parents `dd4b627c` + `ccddb0e4`, title `[no-deploy]` |
| Post-merge CI | Workflow checks (credentials) success, Website checks (web) success; Database and Mobile checks not triggered (their path filters: no `src/`, `supabase/` or `mobile/` change) |
| Vercel | `courtbook` and `courtbook-staging`: "Canceled by Ignored Build Step"; no GitHub deployment for the commit |
| Evidence (local, tree identical) | rehearsal 117 of 117; negative controls 4 of 4 caught |
| #394 | **superseded**, closed unmerged (comment 7602879826); branch kept as the reviewed record |

Nothing was loaded, retired or removed. Row 18 (load) stays separately authorized, `evidence` = `2af15931…`.

## 3e. Candidate 9 builds: the staging stage record (10 Dec; prepared, needs Paul's decision)

`.github/tests/website-stage-compat/deployed-stages.txt` says `staging=0122` (last record `383caea0`, 6 Dec) on int and
in candidate 9, but staging has been at 0135 since rows 1–14. The candidate's build workflow checks every app call
against the recorded stage and so stops before approval. Checked by Main on candidate 9's tree: `mobile-stage-compat`
`HEAD:0122:0135` refuses (`club_day_summary` and other 0.8.0 calls missing), `HEAD:0135:0135` passes (0 refused).

Prepared (pushed, nothing merged, candidate 9 not moved):
- **Build ref** `build/080-app-9` **`409fce00a35477c9dc3f34afc4ec17e07e1d22ef`** = `56e79127` + one `[no-deploy]` commit
  changing only that file to `staging=0135`. `mobile/` tree **`ad9636fe`** (identical to candidate 9), so the native
  fingerprint and the app are identical; only the git commit EAS records differs (to be noted against the manifest).
- The same one-line record on `int/pilot-26nov-staging` would correct the record for every later check; it is a separate
  change to int and is **not** prepared as a merge.

**Superseded (10 Dec evening):** Paul approved Aux's `build/080-c9-r1` / `build/080-c9` instead (C9-5). `build/080-app-9` is not used.

## 3c. Row 9a, deployed website acceptance after 0130 (prepared 9 Dec; NOT authorized)

Agreed 9 Dec: the full `deployed_accept`, moved from row 4 to after 0130 (the website's Reserve needs 0130).

**Before (each its own go):** row 9 done (#336); **#391 merged into int at `dd4b627c`** (M6; CI green, Vercel skipped, fingerprints unchanged);
staging-web still `62c3fefb`; nothing else changed on staging since row 9.

**Run (Paul):** Actions → Staging database → Run workflow, branch `int/pilot-26nov-staging`:

| Input | Value |
|---|---|
| action | `deployed_accept` |
| confirm_ref | `pwznauyioqykdwodwpvx` |
| expected_sha | `62c3fefb645c4a179c4e111610e48621295d61a8` |
| worker_expected | `active` |
| known_gaps | empty |
| everything else | empty |

Approve `staging-db`. It creates throwaway accounts, a club, a court and a match (`dep-*-<run>`, `zz-dep-<run>`) and removes them.

**Must show, in order:** "Deletion worker matches" step green; D0a, D0b, D0c, D1, D1b, D1c ok and `preflight passed; writes so
far: 0`; D2; S1a–S8 (calendar: walk-in, contested hour refused, move, block and unblock, cancel, other club refused, phone
size); P1–P5 (sign-in return, 18+, details, a phone on another account refused (P3e), **P4 "Reserve books … (at the desk:
confirmed)"**, cancel); A1–A3; G1–G8; Z1 `every fixture is removed`; `summary: 41 ok, 0 FAIL`; `DEPLOYED ACCEPTANCE: PASS`.

**Stop rules:** any FAIL → stop; no retry; send the run id and the `deployed-accept-screens` artifact. A preflight failure
writes nothing. If Z1 fails, leave the named fixtures; Main removes them in a reviewed step. Recovery is never the pre-M1
website and never `NEXT_PUBLIC_UNQUOTED_BOOKING`.

**Then Paul on his phone** (staging website, `paul.tester@courtbook.test`, demo club at the desk):
W1 the club page shows prices; W2 Reserve a free hour → "Confirmed", pay at the club, the amount equals the price shown;
W3 it appears in My bookings; W4 the same hour is no longer offered; W5 cancel it → cancelled, the hour is offered again.

## 3b. Row 4, the M1 website switch on staging: exact procedure (prepared 9 Dec; NOT authorized)

**Pinned revision.**

| | Commit | Tree | What |
|---|---|---|---|
| Deploy | `deploy/080-a4b-staging-web` **`62c3fefb645c4a179c4e111610e48621295d61a8`** | `ad7c4b3c` | = int `7554922d` (website files identical to candidate 8 `56c55b2f`); parents: 1) `staging-web` `bf46015e` (fast-forward), 2) int `7554922d` (the candidate's history) |
| Rollback | `deploy/080-a4b-staging-rollback` **`c0de10eb446476c3f619484eb6aee577d8a4703f`** | `a3d46523` | = today's `staging-web` (0.7.0 candidate 6); only parent the deploy commit |
| M1 switch | **`f8b599507571fecb487250cbe6239bd1db2e0c04`** | — | an ancestor of the deploy commit; `/api/health/m1` unchanged since |

**Correction (9 Dec).** The first pair (`deploy/080-a4-*`: `9d6880d0` / `5d79fda5`, kept, superseded) had the right files
but `staging-web` as the deploy commit's only parent, so the switch commit was not in its history and 0126's
served-website check W3 (`merge-base --is-ancestor`) would have refused it. The earlier "contained" here was wrong.
Tree evidence with T7 (#388, `release-tree-evidence.sh int/pilot-26nov-staging deploy/080-a4b-staging-web
deploy/080-a4b-staging-rollback staging-web int/pilot-26nov-staging f8b599507571fecb487250cbe6239bd1db2e0c04`): T1–T7 ok,
**PASS**; the superseded pair fails T7. W3 reproduced as the preflight runs it (shallow int clone, unshallow, fetch):
`62c3fefb` ok, `9d6880d0` FAIL. No branch push deployed anything (Vercel builds only `staging-web`). `vercel.json`
identical to today's (deletion retry only; no push schedule).

**Compatibility (stage-compat, local, 9 Dec).**

| Database at | New website (deploy commit) | Effect |
|---|---|---|
| 0125, 0126 | 14 missing | **My bookings, booking page, payment page: load error** (`bookings.cancel_cutoff_hours`, 0127); Reserve fails closed (0130); desk walk-in fails closed (0128); availability falls back (0129) |
| 0127 | 11 missing | player pages work; Reserve and walk-in still fail closed |
| 0128 / 0129 | 6 / 2 missing | walk-in works from 0128; Reserve fails closed until 0130 |
| **0130 on** | **0 missing, 0 regressions** | everything works |
| Old website (rollback) at 0125 / 0126 | 0 / 0 | rollback is safe before 0126. At 0126 the tool cannot see policy conditions: by design the 0.7.0 staff tools lose bookings under 0126, so no rollback after row 5 |

Nothing in this window books without protection or shows another player's data; the player pages fail visibly.
Staging has test accounts only (0 staff, 1 admin; 0 upcoming bookings at row 0b).

**Proposed sequencing (Paul's decision):** rows 4 → 5 → 6 back to back (about 30 minutes); the full `deployed_accept`
moved from row 4 to **after row 9 (0130)**, because at rows 4–8 its booking and walk-in steps must fail by design
(`known_gaps` accepts only `phone_in_use`). At row 4, the gates below instead.

**Before the push (Paul) — PASSED 9 Dec (Paul: all five absent from both Project and Shared variables of
`courtbook-staging`; push off; neither legacy booking override configured).** Vercel → `courtbook-staging` → Settings →
Environment Variables, Preview: **none** of
`NEXT_PUBLIC_UNQUOTED_BOOKING`, `NEXT_PUBLIC_DESK_LEGACY_BOOKING` (both baked into the build: set, they would bypass the
fail-closed paths), `PUSH_ENABLED`, `EXPO_ACCESS_TOKEN`, `SUPABASE_PUSH_SENDER_JWT`. Main re-checks: `staging-web` still
`bf46015e`; the deploy branch still `62c3fefb`; int still `7554922d`; staging at 0125.

**The move (Main, on Paul's "go"):** `git push origin 62c3fefb645c4a179c4e111610e48621295d61a8:refs/heads/staging-web`
(fast-forward; refused by Git if `staging-web` moved). Vercel `courtbook-staging` builds it.

**Gates after the move.**
1. GitHub status on `62c3fefb`: **Vercel – courtbook-staging = "Deployment has completed"** (not skipped);
   **Vercel – courtbook = "Canceled by Ignored Build Step"** (production untouched).
2. Paul, signed in to Vercel, opens `https://courtbook-staging-git-staging-web-paul-bc50.vercel.app/api/health/m1` and
   reloads three times: each shows `{"m1":"switched","commit":"62c3fefb645c4a179c4e111610e48621295d61a8"}`.
3. Same address, `/api/health`: `{"ok":true}`. In a private window (not signed in to Vercel): the Vercel login page
   (deployment protection still on).
4. Staging database → `m86_worker_check`, worker_expected `active` (read only): the deletion schedule still runs on the
   new website.
5. Paul, admin account: the staff calendar of the demo club opens and shows its day; the admin fault tool opens (D9).
   Expected and harmless until rows 6–9: Reserve says "Booking is being updated", the desk walk-in refuses, My bookings
   shows a load error.
6. Main: `staging-web` = `62c3fefb`; int, candidates 7/8 and every fingerprint unchanged.
Then row 5 (0126, its own phrase; its preflight re-checks the served website three times, `m1_switch_sha` =
`f8b599507571fecb487250cbe6239bd1db2e0c04`), then row 6 (0127) at once.

**Security.** The switch moves the website's staff and admin reads to the 0125 functions (static guard
`src/test/m1StaticGuard.test.ts`, green on int). It does not close M1 by itself: the tables stay readable until 0126, so no
real staff account exists before row 5 (P4: 0 staff). `/api/health/m1` returns only the stage and the commit.

**Recovery.**
- (Retired after row 5, 9 Dec: never serve the pre-M1 website again.) Before row 5 only: `git push origin c0de10eb446476c3f619484eb6aee577d8a4703f:refs/heads/staging-web` (fast-forward; T3/T4).
  Vercel rebuilds the 0.7.0 website (compatible at 0125). 0125 stays; `0125_down` becomes possible again (separate
  approval).
- If the build fails or never completes: nothing changed for users (the alias keeps the last Ready build); push the
  rollback commit so the branch matches what is served.
- After row 5: forward only (`0126_forward_fix.md`); a website defect is fixed forward.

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

## §16a — Device acceptance evidence (Paul; recorded by Main 11 Dec; supersedes every earlier "staff calendar untested")

Installed builds: Android #21 (EAS `0455223e`, run `48601529312`) and iOS #23 (run `48631115206`), both from build commit
`b4a7498df46df0557fe6e8f8bc06a185ef26690d` (candidate 9 `56e79127` + stage record + #406 test file). Doors OPEN, staging 0135.

| Session | Result (Paul) |
|---|---|
| Initial device checks | 14/14 passed |
| Booking and cancellation | passed; the staff-calendar row, first reported untested, was then tested and passed |
| Matchmaking | 5/5 passed |
| Additional checks (9) | all 9 passed: (1) Android shows 0.8.0; (2) iOS shows 0.8.0; (3) no push permission prompt on Android; (4) none on iOS; (5) court availability agrees with the website; (6) a booking appears in the staff calendar; (7) a cancellation releases the slot in the staff calendar; (8) an Android booking appears on the iPhone; (9) an iPhone cancellation appears on Android |

**Row 16 (formal B1–B7) is complete on Paul's device evidence.** This is Paul's report, not an independently captured log;
Main and Aux have no device logs of these sessions. Next in order: row 17 (S1), which needs its own authorization phrase.
