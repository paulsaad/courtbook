# MatchSlot 0.9.0: Aux overnight qualification (14 Dec)

**Branch:** `aux/090-overnight`, which is P12 plus tonight's corrections. Draft PR: see the report.
**P12 is unchanged:** #473, `cand/090-app-p12` `65d06c92`.
**Not done:** no merge, freeze, build, OTA, deployment, credential change or activation.

## WS1 Baseline

| Item | Value |
|---|---|
| P12 head / tree | `65d06c92d36fa30b0340545972d06af011df694c` / `8d13b60c164d4da0e9782ac08b17c92413b959c6` |
| P12 qualified code / tree | `fa0759b7` / `f352a32849f19828516b59e3ec7ad6a10425cdbe`. The mobile tree `dfa344ca` is identical at the head |
| Native fingerprints (P12) | staging `8bc51445fe839a8fd6442c7787a03dbb27db6462`, pilot `76f56534835646eca7f6b8658f8260a99fa7c37a` |
| Database | **`ae0d9b0491245be5e59a8613edd449c6`** (Aux, from a clean 0135 + the 14 drafts, 13 Dec) |
| Backend in P12 | #467 `club/090-c9` `852f69d32b025003bf696f17248fbe9030c7e428` |

### #467 vs Main's #472 `prep/090-final-4` `b23ca75e`

The comparison is `git diff 852f69d3 b23ca75e`: 162 files.

| Category | Difference |
|---|---|
| Backend SQL (drafts, migrations, manifest) | **none** |
| Backend runtime code | `src/app/api/internal/push/send/route.ts` + `src/lib/push/monitor.ts`: Sentry check-ins around the push sender, active only when push is enabled. `src/lib/push/expo.ts` (channel mapping) is **unchanged** |
| Shared contracts | website now calls `report_content` (kind `game`) and reads `club_media` logos. Both are calls the app already makes. No RPC argument or answer changed |
| Website only | A+ website (#470): pages, components, styles, tests |
| Infrastructure preparation | `supabase/live/c090_*` pre and post checks, promotion tools, staging fixture scripts, workflow `staging-db.yml` |
| Tests only | new and updated suites (`route_matrix`, `session_revocation`, `clock/*`, `perf`, web e2e) |
| Documentation | `docs/release`, `docs/club`, `docs/design` |
| Mobile | **none** |

**Conclusion:**
- The database and the shared contracts the app uses are the same as #467.
- The app is **not** affected by #472.
- A matching fingerprint alone does not prove this; the file comparison above does.
- #464, #466, #469 and #472 are not integrated.

## WS4–WS6 Club owner

See `CLUB-OWNER-PARITY-090.md`.
- **Answer: yes.** Daily operations can be run from the phone. One essential gap, G1 (reopen a closed court), is corrected on this branch.
- **F1** (a decision for Main and Paul): who may close or reopen courts.
- **WS6:** the dark staff header is kept. The club logo now sits beside the role on the overview. The new reopen action asks before it acts.

## WS7 Map

No change. Everything in `MAP-VERIFICATION-090.md` still holds (unit and map tests are in the jest run).

- **The web render is a schematic**, labelled as such. It is not proof of MapLibre rendering.
- **North Lebanon detail:** OpenFreeMap serves OpenStreetMap data, capped at zoom 14 (about 2 km). Main roads are normally mapped in OSM. How complete small streets are in Batroun, Tripoli, Chekka and Amioun could **not** be checked from here, because this workspace cannot reach the tile host. It stays open (MAP-9) until physical session 4 on the phones.

## WS8 Booking safety

Inherited and rerun tonight in the player journeys:
- races;
- lost answers;
- double taps;
- price acceptance;
- cancellation cut-off;
- recovery.

The panel shows court, date, time, length, price, pay at the club and cancellation before Reserve (screenshot 08). The button reads "Reserve: you pay at the club". The fee stays 0 at the desk (the quote is the only source).

## WS9 Availability words

The player contract (`club_slots`, `club_day_slots`) returns only free starts (`free_minutes`). Blocks are readable by staff only (0068). There is no safe way to tell booked from closed for players, so **"Not free" stays**. Nothing was added to the payloads.

## WS10 Lost-response files

| File | Blob | sha256 |
|---|---|---|
| `mobile/lib/testFaults.ts` | `c42ac1d7` | `ff5f297c2a1229a5…` |
| `mobile/lib/pendingReservation.ts` | `e9f8fa34` | `072a3a898ee098ec…` |
| `mobile/lib/testBuild.ts` | `ad42c4db` | `a9d92766f16c8cea…` |
| `mobile/lib/appIdentity.ts` | `c4cc01a9` | `436248220aecbabd…` |

- **UNCHANGED** at 8ed86be5 (P11), 65d06c92 (P12) and every commit on this branch.
- **Negative controls on the script itself:**
  - one byte changed → CHANGED, rc 1;
  - file removed → MISSING, rc 1;
  - file replaced → CHANGED, rc 1.

## WS12–WS13 Notifications

- **Channels:** the server mapping (#467, unchanged in #472) gives `messages`, `games` and `bookings`; its test reads the app's `ANDROID_CHANNELS` (18/18).
- **Tap routing:** `pushTaps` covers one navigation per tap, account switch → Home, and a deleted target → the screen's own "not available".
- **Lock screen:** the server's texts are generic ("You have a booking update.").
- **Permission card preview:** the real component under a sample ticket, inert, on the test-build component page (screenshot 50).
- **Card refactor:** the card's words now sit in a leaf module re-exported unchanged. The wording and the E1–E6 tests are unchanged.

## WS14 Photos

Uploads are off. The tests listed in P12 remain green: the off switch, the build and update guards, removal still possible, pre-approval and the race suites (inherited).

## WS17 Arabic

`ltrLayout` (6 tests). Screens 29 and 30 show Arabic content inside the English left-to-right layout. A new native build is needed.

## WS22 The midnight failure

**Main's `club090/test.sh` M7, M7c and M12e.** The suite ran from 21:59:58 to 22:00:06 UTC, which is **23:59:58 to 00:00:06 in Beirut**: it crossed midnight. The cause is in the test:
- `D` is the SQL expression `((now() at time zone 'Asia/Beirut')::date - 2)`, evaluated again in each statement;
- the inserts used the day before midnight, the reports the day after, so the reports read an empty day (`0/0/0/0`).

It is a **test fixture fault, not a business-time defect**. **Fix (Main's file):** compute `D` once as a literal date at the start.

**Mobile.** The app code has no fixed offset. It uses `midnightIn(day, tz)` and `formatInTimeZone`, and the DST tests pass. Several e2e journeys build day bounds with a fixed `+02:00`, which is valid only in winter (Beirut DST is late March to late October). The new owner journey uses `midnightIn`; the older ones are test debt for the summer, not pilot-relevant.

## WS23 Release and dependencies

Unchanged and passing: native config, release excludes (push, photos and payments switches refused), store artwork (icon C, separate staging artwork), Arabic left-to-right plugin.

`npm audit --omit=dev`: 0 high or critical, 26 moderate:
- build and test tooling: glob, minimatch, jest;
- `css-what` inside react-native-svg's CSS parser. The app does not parse untrusted SVG CSS.

No material runtime risk. The suggested "fixes" are downgrades, so none is applied.

## WS24 The website suite from Aux's workspace

`portal.sh` failed only because the root `node_modules` was a link to another checkout: Turbopack does not resolve `next` through it. The same commit passes in a checkout with its own packages.

**Setup rule for integrated runs:** every checkout that builds the website needs its own root `npm ci`. `mobile/` may share nothing either; for web exports, install `react-native-web` with `--no-save`.

## WS25 Web and phone, compared (one list for Main)

1. **Home emblem.** The website draws it 64 **high**; the app 64 **wide** (54 high). Pick one reading of "emblem 64".
2. **Ticket notches.** Website 22 px, app 14 px. Same anatomy otherwise: stub 84, radius 18, floating shadow.
3. **Staff rights for closing courts.** Website: all staff. Phone: managers and owners (F1).
4. **Cancel after check-in.** Website only, by decision E3.

Everything else matches the shared spec: colours, red use, tabs without the red bar, 64/24/12 lockup, status pills, report rows, initials, logos.
