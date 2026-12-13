# N1 — number 0136: proposed decision and verification (WS2, 13 Dec night)

## Decision sentence (for Paul to accept or change)

> **0.9.0 keeps the numbers 0136–0149 exactly as listed in `docs/club/090/backend-manifest-090.json`; the parked legacy
> restrict stays in `supabase/staged/` under its current name, outside every promotion set and never applied, and is
> given a new number (the next free one at that time) only if Paul later decides to apply it.**

## Verified (measured, 13 Dec)

| Check | Result | How |
|---|---|---|
| No duplicate numbers after promotion | 141 files, every number once, last `0149_internal_helper_grants.sql` | `promote_090.sh promote` on a scratch copy of `prep/090-overnight` (= #455 + WS fixes); `uniq -d` empty |
| Promotion verifier | `PROMOTION 090: VERIFIED` (manifest shas, contiguity, 0149 last, restrict staged, steps in order, 28 generated checks current) | `promote_090.sh verify` |
| Applied migrations not renamed or modified | 0001–0135 byte-identical to int `e7209cba` (the commit staging's ledger was applied from) in #455, p8 `6855d76c` and the trial integration | `cmp` per file |
| Staging ledger consistent | staging: 127 applied, `0001_init.sql … 0135_push_token_possession.sql`, nothing pending, `legacy_booking=refused`, push off | run #359 (22:04 UTC 12 Dec) log |
| No accidental inclusion | the folder on #455/p8 holds 0001–0135 only; drafts live in `supabase/drafts/`; restrict only in `supabase/staged/` (sha256 `9dcb217f91830e37…`, unchanged since 8 Dec on int, #455, p8) | `git show` per ref |
| Guard against the restrict entering 0.9.0 | `sequence.sh` G rule: 0136 in the folder only with the c090 byte check present, the restrict not in the folder, the restrict's sha not in the manifest (61 of 61, control caught) | #455 CI database-regression green |
| Order unchanged | manifest order = stage plan order = workflow `ORDER` (0136 … 0149, 0149 last) | `promote_090.sh verify` |
| 0.8.0 guarantees | doors closed by the setting (S1 done on staging) + owner-only guard on the setting (0133 `legacy_booking_setting_guard`); 0.9.0 keeps `hold_slot`/`book_at_desk` executable only to answer `update_required` (0144 allowlist); legacy closed-matrix and route matrix unchanged | 0133, draft 0144, readiness matrix 53/53 |

## Is the parked restrict still necessary?

Not for the pilot. After S1 the doors are closed by `app_settings.legacy_booking = 'refused'`, and since 0133 only the
database owner (a reviewed migration or workflow step) can change that row: a leaked server key, an admin page or any
client-rights function cannot reopen them. The restrict would make the closure independent of the setting and remove
it. Its remaining value is defence against an owner-level mistake; its cost is a fourth meaning of "0136" and the 66
test files that still exercise the doors through `supabase/tests/fixtures/legacy_shims.sql`.

Recommendation: **not obsolete, not needed for the pilot**: keep it parked (do not retire it tonight). Re-decide after
the pilot. Retiring it later is a docs + staged-folder change only (nothing applied anywhere).

## References that will read ambiguously after promotion (no change proposed now)

- `supabase/migrations/0133_legacy_booking_expand.sql` line 17 says "the RESTRICT step is 0136": an applied migration;
  never edited.
- `supabase/live/b080_0136_{preflight,postcheck}.sql`, `supabase/tests/legacy/{enforce,restrict_checks}.sh`,
  `supabase/tests/candidate/release_set.sh`, `docs/release/0136-AND-RECOVERY-9DEC.md`, `LEGACY-BOOKING-0133.md`: "0136"
  = the restrict. The 0.9.0 checks are prefixed `c090_0136_*`; the two families never share a file name.
- `.github/scripts/rel080-preflight.sh` (R4) hashes `supabase/staged/0136_legacy_booking_restrict.sql` and **fails if any
  `supabase/migrations/013[16]_*` exists**. It is the 0.8.0 staging preflight (staging at 0122), already used and not
  part of any remaining step. On a promoted tree it fails closed (safe). This is also why the restrict must not be
  renamed now: a rename changes a reviewed preflight input for no benefit.

When (if) the restrict is ever applied: rename to the next free number in its own pull request, together with its undo,
its `b080_` checks, `release_set.sh`, `sequence.sh` G and the docs above.
