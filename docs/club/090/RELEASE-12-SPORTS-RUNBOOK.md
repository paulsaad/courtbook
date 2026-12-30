# The 12-sport release on staging: every run with its exact inputs (Main, 30 Dec)

Start: Release B closed, staging at 0176 (attested by run 52657384944), int at `576b0f97`. Workflow "Staging database", branch
`int/pilot-26nov-staging`, always `confirm_ref = pwznauyioqykdwodwpvx`. `<int>` = the full commit after step 1.
The four new sports stay OFF all the way through; nothing here switches one on.

| # | GO | Run | Inputs | Goes on only if |
|---|---|---|---|---|
| 1 | `GO int 09a93fd9` | git push by Main (fast-forward) | `09a93fd9c607a0eb119890c6daaf7f19e9400d4e` | int's own CI is green |
| 2 | `GO 12 sports on staging: 0177 and 0178` | "Database backup (verified)" | staging, keep_staging on | RESTORE VERIFIED, source stage 0176, Kept line |
| 3 | same GO | `apply` 0177 | authorize `apply 0177 sport capabilities on staging`, expected_sha `<int>`, evidence `<run id> <sha256>` of 2 | preflight 4 rows, postcheck 6 rows OK; attestation 0177, 169 applied |
| 4 | same GO | backup again | | RESTORE VERIFIED, source stage 0177 |
| 5 | same GO | `apply` 0178 | authorize `apply 0178 s19 final hardening on staging`, expected_sha `<int>`, evidence of 4 | postcheck 4 rows OK; attestation 0178, 170 applied |
| 6 | `GO website staging 9975b9d2` | staging-web moves to W17 `9975b9d2` (tree of 09a93fd9); then `deployed_accept`, expected_sha `9975b9d2792e840eb92b964ffb9c1a213906862b` | | Vercel built it; the served commit is W17 |
| 7 | same GO as 2 | `stage_attest`; Main adds its record on int | | staging=0178, 170 applied |
| 8 | `GO OTA check and publish: 12 sports` | "Mobile update (Expo)" `check`, then `publish` | ref int, app `staging`, platform `all`, approved_builds `e69c55fe-6af3-4cbc-a159-ac28de2ad719,dac348cc-37f8-4056-9f4f-d80f50a79117` | the check is green; both phones show the update |
| 9 | | Paul, 5 minutes, both phones | below | |

The attestation is good for 24 hours: do 7 and 8 on the same day.

**Phones.** Profile → About shows the new update. Profile, at the bottom: Sign out, then sign in again (English and Arabic).
Courts, Find a game and Coaches list the same sports as before: no yoga, swimming, skiing or personal training. Book and cancel.
Closed-test app: open it, book, cancel. Website (staging), as admin: /admin/sports shows 12 sports, four of them off. Do not switch one on.

## Why the four stay off now
The closed-test app shares staging's database and does not know what each sport allows: it would offer a yoga game, which the
database refuses. So they are switched on only on production, by Paul, when the new website and the 1.0.0 apps are the only ones in use.

## Stop conditions
A check row not OK; a backup not verified; `lock timeout` (nothing applied: run again); W17 not served within 15 minutes; an
ordinary account gets an error. Between any two rows it is safe to stop for days: every state in between was tested.

## Undo, each its own GO
- Website: staging-web to `prep/w17-rollback` `eb766da3`. W16 works at 0178 (0 missing, 0 refused).
- Database: website back first, then `docs/ops/undo/staging-undo-0178-0177.sql` in the STAGING project's SQL Editor. One
  transaction; refused elsewhere, after a later stage, or once a new sport is on or used. Tested: exactly 0176 again.
- App: `rollback-to-previous` of the two update groups (Aux).

## What was tested on this exact content
- Rules: `capabilities.sh` 10/10, with races and the control without 0177. Checks, controls and undo: `rollback_s19.sh` 19/19.
- Swimming lanes through the app's own booking function (`lanes.sh`, 9/9): eight players, one lane, same moment: one booking, seven
  "slot taken"; overlap refused; the lane beside is free; walk-in, player and block at once: exactly one holds the lane.
- Yoga, personal training, skiing: no court, no game; skiing takes a level, the other two none; lessons work, and a lesson at a club
  still needs that club's approval.
- c6.1's own code against 0178: native 33/33, gateway 23/23, ledger 16/16 (29 Dec).
Known and intended: switching a sport off later stops NEW lanes, lessons and games; an existing lane can still be booked until the
club deactivates that lane.
