# 0.9.0 mobile release inputs and compatibility record (Aux, 15 Dec)

The proposed successor is `aux/090-final-day` (draft, DO NOT MERGE, not frozen). It contains every preserved revision
below as an ancestor (checked with `git merge-base --is-ancestor`): P11 `8ed86be5`, P12 `65d06c92`, #474 `a608ea4b`,
#478 `5037e369`, reopen `148be7d9`, notification approvals `6a546e26`, Arabic left-to-right `385a649a`, backend #467
`852f69d3`. None of those branches was modified.

## In the release (what a build is made from)

| Input | Where | Origin |
|---|---|---|
| App code (player and club workspace) | `mobile/app`, `mobile/lib`, `mobile/components` | P12 (A+) + #474 + #478 (reception, hidden-is-not-gone) + today (closure details, Home order) |
| Native configuration | `mobile/app.json`, `app.config.ts`, `eas.json`, `plugins/` | unchanged since P12 (LTR plugin from `385a649a`, MapLibre plugin, notification plugin with icon C) |
| Approved artwork | `mobile/assets` (+ `assets/artwork-approvals.json`) | unchanged since P12 (original launcher icon, icon C, staging copies, club logos) |
| Direction A+ | tokens, `Icon.tsx`, `Ticket.tsx`, tab bar, Home lockup | P12, unchanged tokens |
| Court reopening | calendar chevron → `desk/closure` → `blocks` delete; `reopenCourt` re-reads `my_clubs` before "already" | `148be7d9`, `c47bc0e6`, `7a6aa6cc`, `924d68c0` |
| Receptionist permissions | `lib/desk/access.ts` `close_court: 1` | `c47bc0e6` |
| Map | MapLibre 11.5.2 + OpenFreeMap; List/Map; sport filter; Near me; list fallback | P12 (unchanged) |
| Club logos | `club_media` logos, initials fallback; workspace overview logo | P12 + #474 |
| Notifications (off) | icon C, three channels, card wording, voluntary prompt | `6a546e26` in P12, leaf `lib/push/texts.ts` (#474) |
| Backend dependency | `release/requirements.json`: the 14 reviewed drafts in manifest order, 0144 last, schema `ae0d9b04` | #467, identical through #477 `5c2a0523` |

## Not in the app bundle (tests and tooling; excluded from release bundles by `check-release-excludes.sh`)

Test journeys (`mobile/e2e/**`), unit tests (`mobile/__tests__/**`), release tooling (`scripts/release/*`,
`mobile/scripts/release/*`), Main's lost-response checker and self-test (`docs/release/ws7/*`), documents.

## Preparation-only (must stay out of the successor)

Main's preparation trees #464, #469, #472, #477 as units; `supabase/tools/promotion/*` (Main's promotion tooling, used
by Main at promotion time); the visual laboratory `aux/090-visual-lab`; B2 backup proposal #466. The expected-delta
check refuses any of these paths (control "preparation-only").

## Main's inputs today (WS4, WS21)

| Revision | Database SQL | Manifest | Mobile | Runtime / shared contracts | Other |
|---|---|---|---|---|---|
| #481 prep-6 `4e2ebc6d` (head) | identical | identical | identical (`12cdb536`) | none for the app | website reception parity (`src/lib/desk/reception090.ts`), reschedule helper, staff pages; promotion tool also checks that 0001–0135 are the applied files; club090 final-stage suites |
| #482 joint trial `377c8a80` | identical | identical | = #478's | — | Main's trial of prep-6 + #478: one conflict (his `m1_0126_verify_cases.sh`, his side); lost-response files unchanged |
| #477 `5c2a0523` (was `d529fd86`) | identical to #467 (`supabase/drafts` `8e2f2d37`, migrations `c986c569`) | identical | identical (`12cdb536`) | push channel map `src/lib/push/expo.ts` unchanged since #467; `src/lib/push/monitor.ts` added (#471, active only when push is on) | report updates; `weak_network.mjs` test fix |
| #476 `705f6067` | — | — | — | — | report only |
| #475 `fceb9f4d` | — | — | — | — | website test only |

Aux's own trial merge of this successor (`3a8cd818`) into prep-6 `06b57df8`: the same single conflict, Main's side; merged `mobile/` = the successor's, drafts and migrations = #467's, lost-response files unchanged.

So the app's compatibility record is unchanged: attested against #467's exact drafts, now re-run today with 0144
applied last. Nothing to re-attest from Main's side today.

## Final stage (WS22, WS23)

- Draft 0140–0153 → numbered 0136–0149 in manifest order; draft 0144 (internal helper grants) → 0149, applied last; the
  14 sha256 match the drafts. The app's own runs apply 0144 last (AFTER_SQL). **For Main:** his `club090/build.sh`
  applies 0144 only with `DRAFT_0144=1`; the final qualification record should say it was set.
- Staging 0135: CI `stage-compat` on #478 — 53 / 62 calls missing (0.9.0-only, by design), **0 regressions**.
- Partial promotion: any missing function answers `unavailable` (no booking, payment or closure is claimed); the build is
  refused until the stage is numbered and recorded (`backendStage.js`, `database-stage` job).

## After the freeze (WS43)

Only three records may change between the frozen ref and the build ref, and `scripts/release/post-freeze-check.sh`
refuses anything else:
1. the 14 drafts move to `supabase/migrations/0136–0149`, byte for byte the reviewed files;
2. `mobile/release/requirements.json`: `backend.stage.drafts` → the numbered list, `numbered: true` (nothing else);
3. `.github/tests/website-stage-compat/deployed-stages.txt`: `staging=0149` (the live line unchanged).

Rehearsed today: PASS; 6 controls refused (code change, one byte in a migration, another requirements change, the live
line, a leftover draft, a partial stage). If Main's promotion commit also touches other files, they are reviewed and
added to this list before the freeze, not after.
