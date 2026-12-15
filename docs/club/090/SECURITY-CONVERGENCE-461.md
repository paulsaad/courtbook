# Final security convergence of 0.9.0 (13 Dec, Main): #461 over the reviewed baseline #458

**Baseline kept:** #458 at `983b821bea222686ebde6c9174179dabf6b2bbb3` (reviewed, not frozen).
**Final backend revision:** `club/090-c7` (#461) at **`d9842d48`** (drafts identical to `879f8ae5`; the later commit is the
helper inventory document only). Manifest local_build **`7fe3137f099901f0b74a3273b12c8dff`** (reproduced on the
integrated tree with `fp_build.sh`). 14 files, 0136–0149, 0144 last, numbering unchanged.

## 1A. Release blocker: `my_clubs` for suspended or closing staff (found by Aux)

| | Before | After |
|---|---|---|
| `my_clubs()` (0142) | every membership of the caller | none while the caller is barred (`club_powers_barred`: suspended or account under closure); back on unsuspend / cancelled closure |
| `club_staff` read policy | own row OR `club_rank_at_least(club, 1)` | `club_rank_at_least(club, 1)` only (already admits a non-barred member and an admin; false when barred or on a retired fixture) |

Effect: an open club screen (website or app) that re-reads the club list or the person's own membership gets nothing at
once, with the same token. Legitimate staff, owners, players, admins and restored accounts are unchanged (M1, M3, M4, M6,
M8–M10). Retired device-test fixture: `my_clubs` still names it (Aux's line only); every club read refused there (R3).

## 1B. Coach listing C-1, C-2, C-3 (0153)

| Finding | Correction | Checks |
|---|---|---|
| C-1 suspended / closing / blocked coaches still listed | `coach_profile_listable`: active, not blocked, account not barred; used by `coach_listed_at`, `coach_visible_to_me`, `coaches_directory`, `coach_card` | S1–S5, D1–D2, K3 |
| C-2 direct table reads ignored club visibility; a coach approved only at a hidden club exposed WhatsApp | listed = approved at a club `club_id_readable_by_me` (published + demo switch, member, admin, history; never a retired fixture); the `coaches` and `coach_clubs` read policies and the availability policies use it | H1–H6, U1–U4, R1–R2, Y1–Y2 |
| C-3 the coach could undo an admin block (`active` is the coach's own pause) | separate block (`blocked_at`, `blocked_by`, `block_reason`), guard trigger (only an admin or server work changes it, on insert and update), `admin_block_coach` / `admin_unblock_coach` (reason required, moderation log `coach_block` / `coach_unblock`); Reports page buttons | K1–K14 |

Why in 0153 and not a new draft: 0153 owns club visibility and the retired-fixture rule; a new file would renumber the
grants hardening (must stay last). Direct writes reviewed: `coaches` insert/update policies unchanged (own row; WITH CHECK
= USING), block columns guarded; `coach_clubs` insert pending only, delete by the coach; availability writes own only.

**Residual, documented, not changed:** `report_content` still accepts a report on a now-hidden coach (no contact data
returned; an id must be known); club staff (rank ≥ 1) still see their own club's coach schedule while the coach is
suspended; the coach's dashboard does not yet say that an admin has hidden the listing (0.9.1 wording, needs the new
column on the website).

## 1C. W-1 (#460) in the integrated tree

Coach page WhatsApp button above the tab bar; name and price wrap at 320 px with 160 % text. Browser journey
`coach_contact`: 320/360/390/430 px × text 100/130/160 % × safe area 0/34/48 px (Chrome's own safe-area emulation,
verified on the page): inside the screen, above the tab bar, uncovered, a tap opens wa.me with the coach's number (new tab
intercepted), the last line clears the button, name and price never touch, desktop at the foot: **187/187**; control
(old layout forced) → C2 fails in 36 cases. Added to the CI browser-journeys job with its control. Native check: Aux.

## Evidence on the integrated tree (#459 `prep/090-final`)

| Run | Result |
|---|---|
| club090 matrix (58 suites, each with its own exit code) | **56 passed + build**, 0 failed, 0 timeout (`matrix_6a843a06`) |
| core suite with every draft in reviewed order | 407 / 0 |
| privileges helper_grants / strict / inventory | PASS / PASS / PASS (inventory after the CG correction, d9842d48) |
| revocation_api through PostgREST | 81 / 81 |
| coach_visibility | 56 / 56; controls listed, policy, guard, myclubs CAUGHT |
| negative controls (all suites) | **69 / 69 CAUGHT**, 0 not applied (`controls_fin3`, on 0d7cc381) |
| promotion rehearsal (`staging-promotion-090.sh`) | **59 / 59**; Z1 end schema = straight build `7fe3137f` |
| live interruption path (`live_interrupt_090.sh`) | **97 / 97** |
| website: tsc, vitest | clean; 2417 passed, 1 skipped (pre-existing skip) |

## Aux

Exact correction and contract notes sent on #456 (comment 7673150184). Asked: rerun the my_clubs journey (8/10 → 10/10
expected), check the native coach screen (button above the tab bar, small phone, largest text, home indicator), re-attest
on the final integrated commit once posted.
