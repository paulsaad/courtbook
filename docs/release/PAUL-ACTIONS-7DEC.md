# Paul's administrative action register (7 Dec, §10)

> **Superseded on recovery (F-UD1, 9 Dec):** wherever this document says to roll the website back first, that applied only before 0126. After 0126 (M1 restrict) the pre-M1 website is never served again: undo 0127–0130 with the current M1-switched website kept, and never set `NEXT_PUBLIC_DESK_LEGACY_BOOKING` or `NEXT_PUBLIC_UNQUOTED_BOOKING`. See `0136-AND-RECOVERY-9DEC.md` and the authorization register.

One list, by category and in order. Every row names what must be true first, the exact authorization, and how you will know it worked.

**Already done (not asked again):**
- staging migrations up to 0122;
- the 0.7.0 staging release and OTA 2;
- the Apple and Google developer accounts.

**Not done by anyone:** nothing in this register has been executed.

**The Google Cloud read-only verification has still not been run against the real project.** The offline tests show the check script is correct. They do not show how the project is actually configured.

## 1. Product decisions (no system change)

| # | Decision | Recommendation | Blocks |
|---|---|---|---|
| D1 | Release allocation A/B/C/D (`080-RELEASE-7DEC.md` §6) | accept | the final migration numbers |
| D2 | P-316: drop the 2-minute grace for confirmation recovery (in #326) | accept (14 scenarios; CONTROL=grace shows the defect) | A |
| D3 | P-323 / 0127 cutoff protection in B | accept; the rule is "the more favourable of the cutoff at booking and the club's current one" | B |
| D4 | Push-token residual (#352): until the owner's next heartbeat, a stolen token can show the claimant's notices on the owner's phone. Options: accept for 0.8.0 and turn on Expo push security, or add a possession challenge (silent push with a nonce, about a day of work) before live push | accept for staging; turn on Expo push security before live push | live push |
| D5 | Courts list: clubs with no free time stay listed, with the first three times shown (implemented as directed) | confirm on the staging website | B website |
| D6 | Club management (D): roles C0–C4, reception money RM0–RM10 | your decision; nothing is integrated | D |

## 2. Independent review (ChatGPT), in this order

1. **#352** — the push-token rule, the 0125 undo and the confirmation fault tests.
2. **#326** — candidate 2. Already prepared; its review of P-316 and P-318 is still open.
3. **#350** — price acceptance (P0). Then **#338** (the `/pay` wording) and **#325** (walk-in ids, final).
4. **#339 + #327** — availability, and **#328** — the contract and cutoff wording.
5. **The integrated candidate** (draft PR from `int/080-7dec`) — merges, sequence and evidence.

**Done when:** each review is answered on its PR and every finding is either fixed or answered.

## 3. Google Cloud (photos, release C)

| # | Action | Prerequisite | How |
|---|---|---|---|
| G1 | **Run the read-only check against the real project** | none (read-only, free) | Cloud Shell: paste the one block from #344 (`docs/photos/GCLOUD-READONLY-CHECK.md`) and send me the output and the billing account ID |
| G2 | Budget and billing cut-off, the quotas, then keyless federation (#312) | G1 shows the project as expected; your approval per step | the runbook order: dry-run deploy → drill → arm → quotas → impersonation grant → Vercel variables |
| G3 | One staging upload, then activation | G2 done; pause flag procedure read | separate authorization each |

## 4. Firebase (Android push)

| # | Action | Prerequisite | How / verify |
|---|---|---|---|
| F1 | Create "MatchSlot Staging" and "MatchSlot" projects: Spark plan, Analytics off, no billing account. Add one Android app to each | none | Aux's handover: `google-services.json` goes into expo.dev as a file variable; Aux's doctor line "android push config" turns PASS |
| F2 | One FCM v1 key per project, plus the APNs key, through `eas credentials` | F1 | `eas credentials` shows both for the staging app |
| F3 | Expo access token for the server sender (staging), stored in Supabase Vault | A applied on staging (0124) | the push sender activation step (§5 A8) |

## 5. Staging migrations and website (release A, then B)

Each step runs in GitHub → Actions → Staging database → `apply`, and needs that migration's **own phrase**. Approving the `staging-db` gate alone is not enough.

| # | Step | Prerequisite | Authorization phrase | Verify |
|---|---|---|---|---|
| A1 | 0123 booking confirmations | reviews 2.1–2.2 | `apply 0123 booking confirmations on staging` | the workflow's postcheck is all ok |
| A2 | 0124 push infrastructure (inert) | A1 | `apply 0124 push infrastructure on staging` | the postcheck is ok; no device rows |
| A3 | 0125 M1 expand | A2 | `apply 0125 m1 expand on staging` | the postcheck is ok |
| A4 | **Deploy the A website (M1 switch)** to `staging-web` | A3 | approve the Vercel staging deploy of the A head | stage-compat green; the staff calendar works |
| A5 | 0126 M1 restrict | A4 served (the preflight checks it) | `apply 0126 m1 restrict on staging` | the preflight's served-website check passes; the postcheck is ok |
| A6 | Staging smoke, API and browser acceptance | A5 | `verify` with `confirm_ref` | green |
| A7 | Native 0.8.0 staging build (Aux) | A5, F1–F2 | approve the `mobile-build` run (profile staging) | EAS shows 0.8.0 builds |
| A8 | Push sender activation on staging | A7, F3 | separate authorization (Main documents the steps) | a test notice reaches your staging account |
| B0 | Reviewed workflow steps for 0127–0130 (preflight, postcheck, phrase each) | review 2.3–2.4 | merge approval of that workflow change | the workflow refuses them until then (it does today) |
| B1 | 0127 → 0128 → 0129 → 0130, one at a time | A6, B0 | one phrase each (defined in B0) | the postcheck after each |
| B2 | **Then** deploy the B website | B1 complete (it refuses to book without 0128 and 0130) | approve the Vercel staging deploy of the B head | Courts list, price change and walk-in journeys on staging |

**Undo:**

| Migration | Undo file | Precondition |
|---|---|---|
| 0123 | `rollback/0123_down.sql` | refused while a confirmation is waiting |
| 0124 | `rollback/0124_down.sql` | refused once a device has registered |
| 0125 | `rollback/0125_down.sql` | only before A4 |
| 0126 | none | forward fix only |
| 0127–0130 | `rollback/<n>_down.sql` | roll the website back first |

All of them are rehearsed in `sequence.sh`.

## 6. Website deployment (live)

Not yet. Live needs the staging release above, the legal texts on the final domain and a verified backup. After that, the live steps in `live-db.yml` (none for 0123–0130 exist yet) and a merge into `main`.

## 7. Native builds and device acceptance

| # | Action | Prerequisite |
|---|---|---|
| N1 | Approve the 0.8.0 staging builds (Android and iOS) | A5, F1–F2 |
| N2 | Device acceptance on the Galaxy A17 and iPhone 11 (Aux's checklist A1–A12), including a price change shown before Reserve | N1; B for the price-change lines |
| N3 | Choose the notification icon; declare the DeviceID as "linked" in the privacy forms | none |

## 8. Whish onboarding (real payments)

Real payments stay off until the booking workflow is stable. The fee flow is simulated.

| # | Action | Prerequisite |
|---|---|---|
| W1 | Send the final questionnaire (#349 `docs/launch/WHISH-QUESTIONNAIRE.md`) and get Whish's answers on reference uniqueness, callbacks, refunds and the transaction report | none |
| W2 | Merchant account and sandbox credentials, into the staging environment only | W1 answers reviewed |
| W3 | Run a daily reconciliation of the provider report on staging. It is the only way a late charge after an unknown outcome is found when no callback arrives (simulator S27) | W2 |

## 9. Pilot club onboarding

| # | Action | Prerequisite |
|---|---|---|
| P1 | Choose the pilot club. Collect its courts, hours, prices, cutoff and payment mode (desk) | none |
| P2 | Create the club through the onboarding flow (#343 rehearsal: website, form, staff invitation) on staging first | A and B on staging |
| P3 | Train the desk on the walk-in flow: "Not confirmed yet", Check, Book it now, and Discard, which now checks first and closes the request | P2 |
