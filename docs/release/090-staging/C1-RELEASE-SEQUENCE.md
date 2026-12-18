# 0.9.0 combined candidate c1: freeze amendment, stage attestation, website deployment, acceptance, rollback

> **Superseded for the release by c3 (16 Dec, afternoon), kept for its rollback detail.** Paul widened 0.9.0 to the
> club-first onboarding: the candidate becomes `cand/090-c3` = c1 `e4af0b01` + #511 + #510, with stage **s9**
> (0150 → 0151 → 0152 → 0153, schema `35ecdb95…`). The c3 sequence differs from the steps below in three places:
> 1. **Step 2 (staging database)** becomes four runs, in order, each with a verified backup, its preflight and postcheck,
>    and its own phrase: `apply 0150 club applications on staging`, `apply 0151 staff account deletion on staging`,
>    `apply 0152 club reports and policy on staging`, `apply 0153 s9 hardening on staging`. Then the stage attestation.
> 2. **Step 3 (staging website)** also sets `ADMIN_NOTIFY_EMAIL` = `courtbook.contact@gmail.com` in the staging
>    project's server variables (Paul's decision 1), with the same GO. Nothing is e-mailed before it is set.
> 3. **Step 4 (OTA)** carries #510 (app registration, declaration, Report this club); still JavaScript only, published from
>    int at the record commit (rule B).
> #508 `e4af0b01` stays the recovery point. Nothing is authorized.

Prepared 16 Dec by Main. **Nothing below has been run.** Each step marked AUTH needs Paul's explicit authorization,
in order; any STOP condition ends the sequence where it is.

## Identities

| Name | Commit | Tree | What |
|---|---|---|---|
| Frozen build B (today) | `58318699493359476b0cb094a6e06c0638e52186` | `19f54cbc…` | int head; builds Android 4 / iOS 5 come from it |
| #500 | `122ba5e8` | | website correction (fail-closed staff bar, `7c1ce0f4`) + journey follow-up (`122ba5e8`, test only) |
| #506 | `95a11186` | | OTA candidate (#502 + map error fallback) |
| C (contract) | `529982b9787fde7176f2277e457e20f551f7dcd0` | `81af6b15…` | merge of #500 (`7c1ce0f4`) and #506 + the contract amendment: **CONTRACT_REF** |
| **K** (c1 head, #508) | `e4af0b019d349bb47bf1e74c6d1fad0392f43a64` | `e2719a06c28a3c421bac104548fca353690b9890` | C + #500's test-only follow-up `122ba5e8` (club_nav.mjs only); same contract blob; carries record #382 unchanged |
| A′ (local reference) | rebuilt on demand | `62b39dff5b2473c0e5fb8bcdcf99116fed51a6c3` | K with `deployed-stages.txt` as at 233947bb (`staging=0135`): the "frozen, pre-record" reference for post-freeze-check |
| **W′** | `a2ad4f5a80b2dedcab09c8cf9f6b4ceb21b6d48a` | = K's tree | website for staging-web; parents `b25abf11` and K (fast-forward); on `prep/090-staging-web-c1-2` |
| **RB** | `5b218ff4cc04f9ed471f82de06efdd38230aaa06` | `5bf2654d…` = b25abf11's | website rollback; parent W′ (fast-forward); on `prep/090-staging-web-c1-2-rollback` |
| R | (made in step 5) | | K + the record naming the new attestation run |

What K changes against B:
- `src/` (7 files: WorkNav + tests, payments and settings pages);
- website journey tests (4);
- `mobile/` (20, JavaScript only);
- `docs/release/090/release-contract-090.json` (3 pins, in C).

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
- P1: ChatGPT review of #500 at `122ba5e8` and of #508 at K (merges + contract amendment C): no blocker.
- P2: Aux confirms on K:
  - release-verify;
  - native fingerprints;
  - preflight;
  - Android 4 / iOS 5;
  - the contract amendment;
  - where the OTA is published from (the record commit R, or `aux/090-ota-3`).
- P3: CI on K green (website, database incl. browser journeys, mobile, workflow). Stage-compat at 0149.
- P4: Locally rehearsed:
  - `CONTRACT_REF=C release-verify K numbered --integrated`: **PASS** (with the old CONTRACT_REF 498c3154 it fails on exactly the two amended pins, as it must);
  - `post-freeze-check A′ K`: **PASS** (record only);
  - `post-freeze-check A′ <K + dummy record>`: **PASS**;
  - `post-freeze-check 58318699 K`: **FAIL**, as it must.
- P5: No staging-db run in flight; no other staging-db run between steps 3 and 6 (the gate uses the newest runs).

## Steps

**1. AUTH-1: amend the freeze.** Fast-forward `int/pilot-26nov-staging` `58318699..e4af0b01`. The push is refused
unless it is a fast-forward.
- After the push:
  - int head = K;
  - `CONTRACT_REF=529982b9 release-verify K numbered --integrated` PASS;
  - CI on the push green;
  - Vercel ignores both projects ("Canceled by Ignored Build Step").
- Effect: nothing deployed, built or applied.
- STOP if any check fails.

**2. AUTH-2: deploy the website.** Fast-forward `staging-web` `b25abf11..a2ad4f5a` (W′).
- Vercel `courtbook-staging` builds W′: status Ready.
- `https://staging.matchslot.app/api/health/m1` returns `"commit":"a2ad4f5a80b2dedcab09c8cf9f6b4ceb21b6d48a"`.
- The production project `courtbook` stays "Canceled by Ignored Build Step".
- STOP (and roll back, §Rollback W) if the build fails or the served commit differs.

**3. AUTH-3: deployed acceptance (Paul runs it).** GitHub → Actions → **Staging database** → Run workflow:
- branch `int/pilot-26nov-staging`;
- action `deployed_accept`;
- confirm_ref `pwznauyioqykdwodwpvx`;
- expected_sha `a2ad4f5a80b2dedcab09c8cf9f6b4ceb21b6d48a`;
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
  - `CONTRACT_REF=529982b9 release-verify R` PASS;
  - the stage gate (`stage-evidence-fetch.sh` + `stage-attestation-check.mjs` from R) says **PROVEN** with step 5's
    artifact (the artifact zip has to be supplied by Paul or the reviewer: artifact downloads are blocked here);
  - CI green.
- Steps 5–6 make the OTA possible (Aux's gate). The website does not need them.

**7. Aux (separate authorization, Aux's WS12 procedure):** publish the 0.9.0 staging update (#506 code) from the
commit Aux confirmed in P2. It must happen within 24 h of step 5's read time, and no other staging-db run may come
between them.

## Rollback

**W (website).**
- Fast-forward `staging-web` `a2ad4f5a..5b218ff4` (RB, whose tree is exactly the website deployed on 15 Dec, b25abf11).
- Check: `/api/health/m1` serves `5b218ff4cc04f9ed471f82de06efdd38230aaa06`.
- Authorization text: `deploy 5b218ff4cc04f9ed471f82de06efdd38230aaa06 to staging-web`.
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
> AUTH-1: I authorize fast-forwarding int/pilot-26nov-staging from 58318699 to e4af0b019d349bb47bf1e74c6d1fad0392f43a64.
> AUTH-2: deploy a2ad4f5a80b2dedcab09c8cf9f6b4ceb21b6d48a to staging-web
> AUTH-3 / AUTH-4: Paul runs deployed_accept and stage_attest himself.
> AUTH-5: I authorize recording stage_attest run <run ID> on int/pilot-26nov-staging.

If K changes after review (for example, Aux amends the contract), W′, RB and A′ are regenerated and this table is
re-issued.
