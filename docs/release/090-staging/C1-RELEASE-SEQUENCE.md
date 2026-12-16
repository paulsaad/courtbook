# 0.9.0 combined candidate c1: freeze amendment, stage attestation, website deployment, acceptance, rollback

Prepared 16 Dec by Main. **Nothing below has been run.** Each step marked AUTH needs Paul's explicit authorization,
in order; any STOP condition ends the sequence where it is.

## Identities

| Name | Commit | Tree | What |
|---|---|---|---|
| Frozen build B (today) | `58318699493359476b0cb094a6e06c0638e52186` | `19f54cbc…` | int head; builds Android 4 / iOS 5 come from it |
| #500 | `7c1ce0f4` | | website correction (fail-closed staff bar) |
| #506 | `95a11186` | | OTA candidate (#502 + map error fallback) |
| **K** (c1, #508) | `529982b9787fde7176f2277e457e20f551f7dcd0` | `81af6b1541987ccbd25749354c0855f37d81c5fd` | merge of #500 and #506 + contract amendment; carries record #382 unchanged |
| A′ (local reference) | rebuilt on demand | `22c74665821b880fb36d3bb879bb768b4f1de19f` | K with `deployed-stages.txt` as at 233947bb (`staging=0135`): the "frozen, pre-record" reference for post-freeze-check |
| **W′** | `d639de72921269789a5b105e8f39c4bf5f20ccdc` | = K's tree | website for staging-web; parents `b25abf11` and K (fast-forward); on `prep/090-staging-web-c1` |
| **RB** | `d7937ca11565a695a749a0e0e820dd06c42af8a8` | `5bf2654d…` = b25abf11's | website rollback; parent W′ (fast-forward); on `prep/090-staging-web-c1-rollback` |
| R | (made in step 5) | | K + the record naming the new attestation run |

What K changes against B:
- `src/` (7 files: WorkNav + tests, payments and settings pages);
- website journey tests (4);
- `mobile/` (20, JavaScript only);
- `docs/release/090/release-contract-090.json` (3 pins).

What K leaves unchanged against B:
- migrations;
- `supabase/` schema files;
- workflows and `deployed-stages.txt`.

Consequences:
- Schema fingerprint `ae0d9b04…`: unchanged by construction (migrations tree `d6095cd4` identical).
- Native fingerprints: unchanged per Aux (staging `858f6a5a` / ios `36abc53a`); Aux to confirm on K. The installed
  Android 4 / iOS 5 builds stay valid.
- Website API routes (`src/app/api`): byte-identical to b25abf11, so the 0.8.0 and 0.9.0 apps' website calls are
  unchanged.

## Preconditions (no action; all must hold)
- P1: ChatGPT review of #500 at `7c1ce0f4` and of #508 at K (merge + contract amendment): no blocker.
- P2: Aux confirms on K:
  - release-verify;
  - native fingerprints;
  - preflight;
  - Android 4 / iOS 5;
  - the contract amendment;
  - where the OTA is published from (the record commit R, or `aux/090-ota-3`).
- P3: CI on K green (website, database incl. browser journeys, mobile, workflow). Stage-compat at 0149.
- P4: Locally rehearsed:
  - `CONTRACT_REF=K release-verify K numbered --integrated`: **PASS**;
  - `post-freeze-check A′ K`: **PASS** (record only);
  - `post-freeze-check A′ <K + dummy record>`: **PASS**;
  - `post-freeze-check 58318699 K`: **FAIL**, as it must.
- P5: No staging-db run in flight; no other staging-db run between steps 3 and 6 (the gate uses the newest runs).

## Steps

**1. AUTH-1: amend the freeze.** Fast-forward `int/pilot-26nov-staging` `58318699..529982b9`. The push is refused
unless it is a fast-forward.
- After the push:
  - int head = K;
  - `CONTRACT_REF=K release-verify K numbered --integrated` PASS;
  - CI on the push green;
  - Vercel ignores both projects ("Canceled by Ignored Build Step").
- Effect: nothing deployed, built or applied.
- STOP if any check fails.

**2. AUTH-2: deploy the website.** Fast-forward `staging-web` `b25abf11..d639de72` (W′).
- Vercel `courtbook-staging` builds W′: status Ready.
- `https://staging.matchslot.app/api/health/m1` returns `"commit":"d639de72921269789a5b105e8f39c4bf5f20ccdc"`.
- The production project `courtbook` stays "Canceled by Ignored Build Step".
- STOP (and roll back, §Rollback W) if the build fails or the served commit differs.

**3. AUTH-3: deployed acceptance (Paul runs it).** GitHub → Actions → **Staging database** → Run workflow:
- branch `int/pilot-26nov-staging`;
- action `deployed_accept`;
- confirm_ref `pwznauyioqykdwodwpvx`;
- expected_sha `d639de72921269789a5b105e8f39c4bf5f20ccdc`;
- worker_expected `active`;
- known_gaps empty.

It must be green. It connects, so it also keeps a stage attestation at K.

**4. Paul's manual check** (10 minutes; checklist below). STOP on any failure (Rollback W).

**5. AUTH-4: stage attestation (Paul runs it).** Staging database:
- branch `int/pilot-26nov-staging`;
- action `stage_attest`.

Read only.

**Expect** `STAGE ATTESTATION: staging=0149 contiguous=yes applied=141 applied_sha256=9b0a041c4afb27734ecc20e85cd331ab06aefde3d6a4abcba5ffa9bb05bfc32b` at sha K.

**6. AUTH-5: stage record R.** Main writes one commit on int: `deployed-stages.txt` `staging_attested_run_id=<step 5's run ID>`
(the digest is unchanged); then fast-forwards int `K..R`.
- Checks:
  - `post-freeze-check A′ R` PASS (one path);
  - `CONTRACT_REF=K release-verify R` PASS;
  - the stage gate (`stage-evidence-fetch.sh` + `stage-attestation-check.mjs` from R) says **PROVEN** with step 5's
    artifact (the artifact zip has to be supplied by Paul or the reviewer: artifact downloads are blocked here);
  - CI green.
- Steps 5–6 make the OTA possible (Aux's gate). The website does not need them.

**7. Aux (separate authorization, Aux's WS12 procedure):** publish the 0.9.0 staging update (#506 code) from the
commit Aux confirmed in P2. It must happen within 24 h of step 5's read time, and no other staging-db run may come
between them.

## Rollback

**W (website).**
- Fast-forward `staging-web` `d639de72..d7937ca1` (RB, whose tree is exactly the website deployed on 15 Dec, b25abf11).
- Check: `/api/health/m1` serves `d7937ca11565a695a749a0e0e820dd06c42af8a8`.
- Authorization text: `deploy d7937ca11565a695a749a0e0e820dd06c42af8a8 to staging-web`.
- No database or app effect.

**F (freeze).** int is never rewound.
- If c1 is abandoned after step 1: one commit on int whose tree is B's (`19f54cbc…`) restores the frozen content.
- Then repeat steps 5–6 for it if a build or update needs the gate.
- The installed builds are unaffected (they came from B).

**O (update).** Aux's WS12 rollback: republish the previous update group, or roll the channel back. The installed
builds keep working without any update.

**Database.** Nothing in steps 1–7 changes the database. `deployed_accept` creates and removes its own throwaway
accounts, club, court and match, as on 15 Dec.

## Manual check after step 3 (Paul; staging; desktop and phone)
1. **As yourself (admin):** open `/staff/batroun`.
   - The top bar shows only **Calendar, Payments, Settings**.
   - Each opens; none says "Not found".
2. **Same account:** open `/staff/batroun/overview` from the address bar → "Not found" (D-A1, unchanged).
3. **As a club owner:** all seven sections are in the club navigation, and each opens.
4. **As a manager:** Payments is not offered; opening it directly says it is for the club's owner.
5. **As a receptionist:**
   - not offered Payments, Reports or Settings;
   - opening Settings directly says it is for managers and owners;
   - Overview shows no money figures.
6. **Phone, as the owner:** the club menu has the same sections, with no sideways scrolling.

Steps 3–6 need the test accounts (TEST-ACCOUNTS.md) or existing staging staff accounts.

**Fail** if any offered link answers "Not found" or "not staff", or a page shows another club's data.

## Authorization texts
> AUTH-1: I authorize fast-forwarding int/pilot-26nov-staging from 58318699 to 529982b9787fde7176f2277e457e20f551f7dcd0.
> AUTH-2: deploy d639de72921269789a5b105e8f39c4bf5f20ccdc to staging-web
> AUTH-3 / AUTH-4: Paul runs deployed_accept and stage_attest himself.
> AUTH-5: I authorize recording stage_attest run <run ID> on int/pilot-26nov-staging.

If K changes after review (for example, Aux amends the contract), W′, RB and A′ are regenerated and this table is
re-issued.
