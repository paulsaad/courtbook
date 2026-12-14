# 0.9.0 final mobile convergence (Aux, 15 Dec, WS1–WS10)

Nothing was merged, frozen, promoted, migrated, deployed, built, published or activated. Main's branches are unchanged.

## WS1 Baseline

| Item | Value | Verified |
|---|---|---|
| #483 head at start | `a1517d3dfc24ff2836e6f13edcc0613b330c982b` | `gh api` and `git ls-remote` agree |
| App code at start | `3a8cd818`, tree `facc64a2`, `mobile/` tree `9f0062b6` | |
| Backend | #467 `852f69d3`: drafts `8e2f2d37`, migrations `c986c569` | identical in Main's review head `4e2ebc6d` (#481) |
| Database fingerprint | `ae0d9b0491245be5e59a8613edd449c6` | rebuilt from the files by `schema-fingerprint.sh` (drafts and numbered states) |
| Native fingerprints | staging `8bc51445…`, pilot `76f56534…` | clean `npm ci` checkout, both states (drafts, numbered) |
| Native dependencies | unchanged | `package.json` / lockfile identical to P12 |

The app's head moved today only for:
- one text in `mobile/lib/desk/notes.ts` (WS4 finding, below);
- release tooling;
- tests and documents.

No native file changed.

## WS2 Release-checker correction (Main's F7)

**Reproduced independently** (throwaway commits, never pushed): the promoted tree + an extra `0150_*.sql` → PASS; promoted + an edited applied `0135_*.sql` → PASS.

**Cause:**
- `supabase/migrations/` was allowed as a whole folder.
- The numbered branch checked only the 14 reviewed files.
- The reviewed table was read from the candidate itself.

**Correction:**

`scripts/release/expected-delta.sh` (delta review against P12):
- **Exact backend states.**
  - *Pinned:* drafts and migrations byte-identical to P12.
  - *Numbered:* against P12, the only changes under `supabase/drafts` and `supabase/migrations` are the 14 reviewed drafts deleted and the 14 reviewed names added, byte for byte.
- **0001–0135 equal the applied files**, by Main's digest `9d690edf56c022ce`, computed independently and matching.
- **The reviewed table is read from P12** and must equal Main's manifest row for row.
- **`requirements.json` may differ from P12 only** in `stage.drafts` and `stage.numbered`. `deployed-stages.txt` may differ only in `staging=0149`.
- **Switches** are parsed from every `eas.json` profile, every workflow, any committed `mobile/.env*` and `app.json`. The old keyword filter, which a trailing "# check" defeated, is gone.

`scripts/release/release-verify.sh` + `docs/release/090/release-contract-090.json` (new) compare exact identities:
- the whole `mobile/` tree: app code, native configuration, assets, the four lost-response files and the build profiles, as one hash;
- the drafts and migrations trees;
- the manifest blob;
- the `requirements.json` sha256;
- the 0001–0135 digest;
- with `--integrated`, the website `src` tree and, once pinned, the integrated root trees.

`scripts/release/schema-fingerprint.sh` (new) builds a fresh database from the candidate's own files. The shim, the fingerprint SQL and the draft order come from P12, so a candidate cannot change how it is measured.

`scripts/release/post-freeze-check.sh` (rewritten): the build tree must be byte-identical to the frozen tree promoted, recomputed from the frozen tree alone (its own `promote_090.sh` when present, then `number-stage.mjs`, then the stage record).

**Independent negative controls:** `scripts/release/release-gate-controls.sh`.
- 32 planted defects, each a separate throwaway commit.
- Every named gate must refuse each one; the two genuine states must pass.
- Result: **32 of 32 caught.** The fingerprint gate also refuses a schema-changing extra migration.
- One control initially did not plant: `mobile/.env` is ignored by git. The harness now reports such a control as NOTSET instead of trusting it; it was corrected to force-add the file and is caught.

| Required rejection | Controls |
|---|---|
| 1 extra migration | 1a (numbered), 1b (drafts state), 1c (extra draft) |
| 2 missing migration | 2a, 2b |
| 3 historical modified | 3a (0135), 3b (0001), 3c (0093 removed) |
| 4 rename / reorder | 4a rename, 4b contents swapped, 4c list order, 4d renumber to 0150 |
| 5 changed hash | 5a, 5b, 5c (draft edited and its reviewed sha rewritten to match) |
| 6 unexpected app code | 6a new file, 6b edit inside an allowed file, 6c file in an allowed test folder |
| 7 native configuration | 7a `app.json`, 7b `package.json` |
| 8 lost-response files | 8 |
| 9 database fingerprint | 9 (recorded value), 1a (built schema) |
| 10 feature activation | 10a `eas.json`, 10b workflow line ending "# check", 10c committed `.env`, 10d `approvedFeatures` |
| 11 missing intended change | 11a Home order reverted, 11b closure screen removed |
| 12 preparation-only files | 12a prep document, 12b harness screen; after freeze: 12c live line, 12d unrelated file |

`expected-delta.sh` is a path review: an edit inside an allowed file (6b) passes it by design and is refused by `release-verify.sh`. A release is accepted only when both pass.

## WS3 Post-freeze records (one manifest for both sides)

Rehearsed on the **integrated** tree:
- Main's review head `4e2ebc6d` + app `a1517d3d`;
- one conflict, `supabase/tests/m1/m1_0126_verify_cases.sh`, Main's side taken;
- integrated commit `03f829bf`, tree `be238952`.

The promotion was run with Main's own `promote_090.sh promote`, then `number-stage.mjs`, then the stage record.

Results:
- `promote_090.sh verify`: VERIFIED.
- `release_set.sh`: PASS.
- `post-freeze-check.sh`: PASS.

**The promotion changes four records, not three.** Main's `promote_090.sh` also edits `supabase/tests/candidate/release_set.sh`. That is correct and deterministic, but it was missing from yesterday's "three records" statement.

| Path | By | Old → new | Why | Functional? |
|---|---|---|---|---|
| `supabase/drafts/*` → `supabase/migrations/0136–0149` | Main, `git mv` | drafts `8e2f2d37`, migrations `c986c569` → no drafts, migrations `d6095cd4` | the staging-db workflow applies numbered files | database only |
| `supabase/tests/candidate/release_set.sh` | Main, fixed text substitutions | sha256 `7392fab6…` → `62b74eae…` | the release-set guard must accept 0132–0149 | test guard |
| `mobile/release/requirements.json` | Aux, `number-stage.mjs` | sha256 `2254a617…` → `8a151987…` | `stage.drafts` := numbered names, `numbered` := true | build guards only; not in the JS bundle; native fingerprints unchanged |
| `.github/tests/website-stage-compat/deployed-stages.txt` | recorded after A5 | `staging=0135` → `staging=0149` | the build workflow's database-stage job | CI record |

**Determinism:**
- `number-stage.mjs` re-serialises `requirements.json` byte-identically except for the two keys (checked).
- The same input gives the same output hash in the app-only and in the integrated rehearsal.

**Expected build trees:**
- first rehearsal, on `a1517d3d`: integrated `55d73e6e` (`1c61f7eb` if the stage record follows in its own commit); app branch alone `5d254302`;
- **final rehearsal, on `189ffec1`**: integrated commit `f189184f`, tree `5ce7c10e` → build tree `529543d0`.

On the final rehearsal, `promote_090.sh verify` reports VERIFIED, `release_set.sh` PASS, `post-freeze-check.sh` PASS, `release-verify.sh --integrated` PASS in both states, and the fingerprint is `ae0d9b04`.

These trees change with any later commit to either side. They are pinned only for the agreed final integrated commit.

`number-stage.mjs` cannot hide anything:
- it writes only the two keys;
- it refuses unless the 14 files have the reviewed sha256;
- an extra or edited migration is refused by `expected-delta.sh`, `release-verify.sh` and `post-freeze-check.sh` (controls 1a, 3a, 5c).

**Integrated src tree:** `2d21907e` = Main's `d45bd7e9` + the app's 9-line privacy-page map text (`src/app/privacy/page.tsx`, accepted by Main in #482). The contract records it.

## WS4 Main's website and backend (#481, review head `4e2ebc6d`)

- **Migrations:** drafts and migrations trees, the manifest and the 14 sha256 are identical to #467. Draft 0144 is applied last (built and checked: `XP0`, and "stage final (0144 last), schema ae0d9b04" on every club run).
- **No unexpected app or database change:** `mobile/` in #481 is #467's (the app successor replaces it on integration); the lost-response files are unchanged in the integrated tree.
- **Website calls compared with the app's** (same functions, same parameters): `shorten_booking`, notes, `accept_reschedule`/`decline_reschedule`, `staff_block`, the reopen delete with read-back (`select("id")`, 0 rows = not removed).
  - The website's proposal readers are line-for-line the app's (unknown never assumed accepted).
- **Notification channels:** Main's `ANDROID_CHANNEL_BY_TEXT` (messages, games, bookings) equals the app's `ANDROID_CHANNELS` ids.
- **Switch defaults:** off on both sides.
- **Role restrictions:** as the database (reception rank 1 for close/reopen; series rank 2).

**Cross-platform journey** `mobile/e2e/club090/cross-platform.mjs`: the app's desk plus Main's website code imported unchanged, final-stage database. **20 of 20.**

Proposals made in the app and answered on the website:
- open → accepted, at the server's price;
- replay → the first outcome;
- lost answer → "couldn't confirm", then a re-read shows accepted;
- declined, withdrawn, expired;
- **6 cancel/accept races** → always cancelled, nothing revived, no second booking, no money entry;
- the desk moves the booking after proposing → `booking_changed`;
- prices: same length keeps the booking's price (0091 rule); a longer proposal followed by a price change → `price_changed`.

Other checks:
- texts compared: the proposal outcome texts are identical on both platforms;
- shortening choices are identical for 400 random bookings;
- shortening replayed once;
- notes across platforms, including the owner withdrawing;
- a closure made through the website's call and reopened in the app; the website's later delete removes nothing; no money changed.

Planted control (the website reading a lost answer as accepted): caught by XP4.

**Finding (app side, fixed):** for `customer_removed`, the server's definite note refusal, the app showed "If you're not sure the note was saved, pull down to refresh". That invites retrying something that can never succeed. It now uses the website's words (`mobile/lib/desk/notes.ts`, commit `9a55ea86`; unit test added).

The other text differences are platform instructions only ("pull down" vs "close and open again"). The journey checks that every server reason is a definite refusal on both sides or "couldn't confirm" on both, with an identical first sentence.

**Remaining website gap (not an app issue):** staff cannot *propose* a new time on the website (the desk moves directly); the player's side is on both.

## WS5 Booking and financial safety

Re-verified on the final code (`ad8ad27e`) against Main's review head at the final stage. Sources:

| Risk | Where it is handled | Evidence (today) |
|---|---|---|
| Double submission | `lib/pendingReservation.ts`: one stored attempt per player; a second Reserve refused while one is open (submit check + store write) | lost-response control C3 caught |
| Lost reservation response | same file: the attempt (token) is written before sending; "absent" only after the quiet time; a retry reuses the token | lost-answer gate 15/15, controls C1–C6 caught |
| App killed during a request | stored attempt + `SEND_WINDOW_MS`; resolved by a token lookup on next start | recovery 5/5 |
| Session expired / another account | `ownerBoundLookup`: no read unless the stored session is the attempt's owner ("not-asked", never an answer) | recovery 5/5; unit tests |
| Interrupted payment recording | `lib/desk/payments.ts` `recordPayment`: the pending record (durable store, `lib/desk/durableStore.ts`, fail-closed on damage) is written before the send and removed only on a decision; the same draft id is reused, so the server replays | payments 74 (2 skips: servers without 0132); money adversarial 9/9 |
| Stale booking information | moves, shortening and proposals send the seen court/start/end and expected price; the server refuses `booking_changed*` / `price_changed` | club journeys 210; XP9, XP10b |
| Club switch during a request | `lib/desk/context.tsx`: queries keyed by account + club + rank; memberships read fresh at entry; payment records scoped per account and club | `deskSequences.test` (16 seeds × 40 steps); revocation 11/11 |
| Staff → player mode | separate stores and keys (desk scope vs player reservation store); neither clears the other | unit tests |
| Return after revocation | memberships re-read on entry and focus; `reopenCourt` re-reads `my_clubs` before "already reopened" | revocation 11/11; reopen 36/36 |

Success is shown only on a server confirmation or a recovery read that finds the record. An unresolved local state is labelled as unresolved and is never shown as a booking or a payment.

## WS6 Lost-response gate

- **The four files:** unchanged at every ref today. Main's checker requires exactly four; its self-test passes 10/10.
- **Imports:** `testFaults.ts` is imported by `pendingReservation.ts` and `app/_layout.tsx`, so it **is in every bundle, inert.**
- **Availability:** `available = installedVariant === "staging"`. `installedVariant` comes from the native bundle ID (`lib/appIdentity.ts`, `lib/variant.ts`), which an update cannot change. `setFault` refuses anything but "off" when unavailable; the reservation and lookup wrappers pass straight through when off or unavailable.
- **Fixture gate:** even in the staging app, a fault acts only for a dfx-090 account (id pattern + `@courtbook.test`) at a club with a server-set `fixture_generation`, read fresh.
- **UI:** the profile switch and `/design-preview` are behind `TEST_BUILD` (`__DEV__`, the preview channel or the staging variant). The preview route redirects otherwise.
- **Build exclusions:** `scripts/check-release-excludes.sh` exports real release bundles (Android and iOS) and proves the emulator-only and sample modules absent, with positive controls. Run today: see the report.
- **Unit tests:** `testFaults.test.ts` (production channel: not offered, cannot be turned on; G1–G7 gates).

No new mechanism was added.

## WS7 Club-owner parity

See `CLUB-OWNER-PARITY-090.md` (revision 3).

Receptionist rights:
- single closures and reopening: rank 1;
- recurring closures: rank 2;
- reopening never frees a booking, never removes another closure and never changes money (reopen 36/36, XP17).

## WS8 Visual and accessibility

No redesign.

Genuine **loading** and **error** screenshots are separate (see the package). They are web renderings for preparation, not native acceptance.

## WS9 Native map

- MapLibre 11.5.2 is autolinked on Android and iOS in the local prebuild.
- Android permissions: coarse location only. iOS: when-in-use, reduced accuracy.
- Tiles: OpenFreeMap; no key, no billing.
- Failure paths are covered by unit tests: tiles unreachable → list at once; never ready → list after 20 s; offline → list; clubs without a point still listed; "Try the map again"; Directions independent of the map.
- **Physical approval is not claimed.** Exact phone tests: `PHYSICAL-ACCEPTANCE-090.md` §D.

## WS10 Notifications and photos

- Push stays off: no `EXPO_PUBLIC_PUSH` in any profile; `approvedFeatures.push` not set.
- Permission is asked only from the approved card ("Enable notifications") or from Profile later; "Not now" stores the choice and asks nothing.
- Channels match the server sender. Icon C is pinned, and the launcher icon is unchanged (assets identical to P12).
- Staging and live are separated by bundle ID.
- Unread messages and notices are separate counts.
- Photos: uploads off by switch; the "Profile photos are not available yet." wording; existing avatars still display.
- Evidence: `pushOff`, `pushOffScreens`, `pushExplainer`, `photoUploadsOff`, `playerPhoto` and related unit suites (in the jest total).
