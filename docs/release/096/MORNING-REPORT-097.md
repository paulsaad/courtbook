# MatchSlot: Main's morning handover, 22 Dec 2026

**Scope:** nothing was deployed, published, built or written to any hosted database. c5 (`bc699b09`) is untouched.

**States used below:**
- **implemented**: code on a development branch;
- **tested**: run locally and/or in CI;
- **prepared**: ready to run, needs Paul;
- **deployed / verified on staging**: only where stated.

## 1. Implemented overnight

| Work | Branch, commit | State |
|---|---|---|
| Final legal candidate: Sentry as configured, on top of the Supabase wording | `prep/094-legal-final-4`: text `b942f9cd`, package `0ee919b1` | implemented, tested; **not published** |
| Provider compliance register v2: 13 providers found in the code | `prep/096-register` `74e33f99` | done |
| Supabase sub-processor review (correction below) | same | done |
| Website Arabic: every page, shared vocabulary with the app, legal pages kept English | in the candidate, `b8916f82` + `10f2ce30` | implemented, tested; offered on staging only |
| One integrated staging candidate with Aux | `prep/097-staging-candidate-2` **`75110714`** (= `10f2ce30` + two test-only fixes) | integrated; **all guards green** |
| Admin phone access: bypass audit (views, functions, exports, errors, realtime, self-assignment) | 0164 in the candidate | the one finding was fixed last night (no self-made club membership); no new finding tonight |
| Retention rules R2–R12 with dry run | `dev/097-retention` `7ff29553` (draft 0166) | implemented, tested; **not enabled** |
| Closed-test tester deletion procedure | same (draft 0167) | implemented, tested; **clock not started** |
| Message filter matching + 105-term list (recommended defaults) | `dev/097-message-filter` `3e433100` (draft 0168) | implemented, tested; **not loaded** |
| Read-only photo status for staging (never fails because uploads are on) | `fix/097-photo-status` `ba9bedde` | implemented; to ship with the post-build int bundle |
| Release sequence: s14 execution steps, retention mapping, path to launch | `prep/096-register` `74e33f99` | prepared |

## 2. Tests and results

| Test | Result |
|---|---|
| Legal pages and gate tests on `b942f9cd` | 44/44 |
| Store legal-page checker | 9/9 |
| Legal-only site build (no database keys; Chrome at 4 widths) | 9 PASS |
| Retention draft (`retention097.sh`) | 6/6: nothing happens with periods unset; dry run = purge rule by rule (12 rules, 2,159 rows); held, reported and fresh items kept; a failing rule isolated; idempotent; closed to clients |
| Closed-test testers (`closed_test_testers.sh`) | 5/5: nothing before the end is announced or before day 60; register only; exclusions with reasons; exact phrase; normal closing path |
| Message filter (`message_filter.sh`) | 5/5: 135 cases through the database's own function; game and lesson chat: refused messages never stored, no notice, sender sees only the generic refusal; the empty list refuses nothing. Controls `noshadda` and `rawonly` fail as they must |
| Admin phone (`admin_phone.sh`) | 13/13 with 4 controls (CI `stage-s14`) |
| Lesson requests, CR-3 | 30/30 (CI `stage-s14`): R9 and R25 two accepts at once; R16 overlaps of every duration; R24 repeated acceptance; R27 every path; R28 no deadlock |
| Website suite | 2,809 passed |
| i18n | 13/13 |
| Arabic RTL check (7 pages × 320/390/768/1280 px × 2 languages) | direction correct, no sideways scroll |
| Candidate CI | **all green on `75110714`**: database-checks run 50939913555 (stage-s14 with controls, database-regression, browser-journeys with all controls, stage-compat, backup-dump) + website checks. Mobile `checks` + `localdb` green on `10f2ce30` (no app change since). Two earlier red runs were **test clock flakes, not product defects**, fixed in the tests without weakening them (§3) |

## 3. Security and booking findings

| Finding | Status |
|---|---|
| Admin could make themselves a club member (when admin club changes are allowed) and so see unmasked phones without a record | **fixed** in 0164 last night; test A12 + control |
| Supabase "8 December" sub-processor list | that list is for **Turso Services**, which MatchSlot does not use. The list that applies is Supabase Services **12 Oct 2026**. Since June: Supabase Singapore added; Atlassian, Fly.io and PandaDoc removed. The 2024 TIA predates both lists; the current one is requested (not received) |
| Test-only: ageing lessons with triggers off left CR-3 occupancy stale | the test recomputes it. Real data is unaffected |
| Test-only: R12 assumed "tomorrow 10:00" is under 24 h ahead (false before 08:00 UTC) | start now taken from the clock (2–14 h ahead); same expectation; 30/30 (`75110714`) |
| Test-only: browser-journey control stopped silently once (run 50928826706) | same code passed every journey and control locally (1,532 ok) and in CI; the control now prints the journey's last lines if it ever stops again (`b03b1f9b`) |
| Broader review: security-definer functions without `search_path`; tables without RLS; anonymous grants | none without `search_path`; none without RLS; anonymous can call 17 read-only discovery functions and `forget_push_device` (intended) |
| Coach booking database guarantees | one coach: `lessons_no_overlap`; one player: CR-3 constraint; duplicate requests: token + one pending per pair + per-player lock; unauthorized, outside availability, paused or unlisted coaches: refused (R4, R15, R18, R19) |
| Court booking and lesson at the same time | **not prohibited**; no agreed rule says otherwise. A lesson may use the player's own court booking. No restriction added |
| Telemetry | website already sends no user data, IP or free text (no change needed). The app's native crashes bypass the filter; Aux is asked about the native SDK setting |

## 4. Arabic website
- **Shared engine:** the app's (Aux). The app's 3,147 entries come first, plus 398 website-only entries. A test forbids a duplicate or contradicting entry, so there is one vocabulary.
- **Coverage:** every page is translated as it is drawn, so pages keep exactly the same code. A rendered scan of 10 public pages found 20 English text nodes left, from 90.
- **Kept as written:** chat messages and the legal pages (no binding Arabic without your review).
- **Directions:** phone numbers, e-mails and links read left to right.
- **Not yet reviewed by a native speaker.** Offered only on staging when `NEXT_PUBLIC_LOCALES=en,ar` is set on courtbook-staging.

## 5. Final legal candidate
- **Text** `b942f9cd`; **package** `0ee919b1` (`docs/release/097/LEGAL-FINAL-4-PACKAGE.md`). The package has the changes since the reviewed version, each material statement checked against the code, the tests, publication steps, the external checklist, rollback, and the exact rendered text.
- **Not described, because not deployed:** the new phone-number restriction, player lesson requests, and retention jobs.
- **Open:** D2/L1 (name and e-mail without an address) for counsel before launch; the publication date is set at GO.

## 6. The definitive integrated staging candidate
`prep/097-staging-candidate-2` **`75110714`** (all release guards green):
- **App:** Aux's `aux/097-staging-ota` through `b81af4fa` (the requirements file adopted by Aux).
- **Database stage:** s14 = 0163 `4d6c32f5…`, 0164 `911445f8…`, 0165 `f8cd8cbf…`; schema `31b13cd5`; 332 functions.
- **Compatibility:** c5 and the staging website: stage-compat 0/0/0/0/0.
- **Native:** builds 6/7 required.

## 7. Remaining blockers
- **For the closed test:** your GO AUTH-LEGAL-WEB (and the Vercel switch); then the build GOs.
- **For the next staging release:** the closed-test build window to finish; "GO int refresh-balance"; then the s14 sequence (`RELEASE-SEQUENCE-097` §B), each step with its authorization.
- **Aux:** to acknowledge `75110714` as the shared head (asked on #517).

## 8. Your actions, in order (about 45 minutes in total)
1. **(10 min)** Read `LEGAL-FINAL-4-PACKAGE.md` §1–§2. Reply **GO AUTH-LEGAL-WEB** if you approve.
2. **(2 min)** After my publication commit: Vercel → `matchslot-legal` → Settings → Build and Deployment → Build Command → **Override off**.
3. **(2 min)** Sentry → organisation `courtbook` → Settings → Security & Privacy → **Require Two-Factor Authentication** on (the item you deferred). Turn on 2FA for your own Sentry account first, or you lock yourself out.
4. **(1 min)** Confirm the Supabase sub-processor subscription e-mail arrived. Forward the TIA when Supabase sends it.
5. **(10 min)** Decide the three filter defaults: Kos allowed; shadda kept (خوّل allowed); trash-talk threats blocked. Then decide whether to load the list on staging for the closed test.
6. **(10 min)** The retention periods R1–R14 (DECISIONS-097), or "keep unset until counsel".
7. **(5 min)** Build GOs per Aux's plan (EAS: 4 builds plus spare).
8. **(5 min)** Later: when to turn Arabic on for staging (`NEXT_PUBLIC_LOCALES=en,ar` on courtbook-staging), after you have seen it.

## 9. Before external testing
Legal publication and its external check; checks-only runs; `stage_attest`; the Android build (and iOS); the tester onboarding message (with the 60-day deletion sentence); photo uploads already on.

## 10. Before public launch
- **Decisions:** counsel (L1–L11); club and coach terms; retention periods and their jobs.
- **Production:** migration 0093 → s14 with a live backup; production configuration (auth, Resend, push keys, Vision, Apple); domain move; production builds; monitoring; admin 2FA.
- **Arabic:** your review of the Arabic text.
- **Message filter:** loading the list, if you choose to.
