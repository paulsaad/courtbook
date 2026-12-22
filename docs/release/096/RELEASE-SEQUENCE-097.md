# MatchSlot: next staging release (s14 + builds 6/7) and the path to public launch (Main, 22 Dec 2026 night)

**Nothing here has been run.** Every protected step names its authorization. Where a step needs Paul, it says so.

## A. The definitive integrated staging candidate

| Item | Value |
|---|---|
| Candidate | `prep/097-staging-candidate-2` **`75110714`** (= `10f2ce30` + two test-only fixes; all guards green, run 50939913555): Aux's `aux/097-staging-ota` through `b81af4fa`, plus Main's website Arabic (`b8916f82`, `10f2ce30`) |
| Database stage | **s14** = s13 (0162) + `0163_lesson_requests.sql` sha256 `4d6c32f5…` + `0164_admin_phone_access.sql` `911445f8…` + `0165_s14_internal_helper_grants.sql` `f8cd8cbf…` |
| Manifest | `docs/club/090/backend-manifest-0163.json` (phrases, pre/postchecks); schema after a local build **`31b13cd56e6efdff22d4b14048e08498`** |
| Client functions | **332** (s13 326 + 5 lesson-request calls + `admin_player_contact`) |
| Mobile requirements | `mobile/release/requirements.json`: owned by **Aux**. Main proposed the s14 values (`e621ca61`, `136c5ede`); Aux **adopted** them (`d8b47c7c`) |
| Website compatibility | stage-compat at 0165: staging website `4f807928` 0/0/0/0/0; candidate website 0/0/0/0/0 |
| Mobile compatibility | stage-compat at 0165: **c5 `bc699b09` 0/0/0/0/0**; candidate app 0/0/0/0/0. c5 never calls the request functions and never reads another account's profile |
| Native build requirements | builds 6/7 from the candidate (Aux's N1–N11: camera, Arabic-ready native layer, iOS permission texts). **Not OTA-compatible with builds 4/5** (option A, Paul) |
| Release guards | green on the candidate lineage (`136c5ede`, `ac950b76`): mobile `checks` + `localdb`, web, stage-s14 (with its controls), database-regression, browser-journeys, stage-compat, backup-dump. all green on `75110714` |

## B. Database execution sequence for s14 on staging (each step on Paul's authorization)

**Timing:** after both closed-test builds (Paul's joint-build window: one `stage_attest` at int `9201bb0c`, no staging-db run in between), then "GO int refresh-balance", then the candidate is merged to int.

1. **Read-only preflights** (staging-db `apply` runs each preflight before its file; also runnable on its own):
   - `c090_0163_preflight`: 0162 recorded, nothing after; `lesson_requests` absent; `lessons_no_overlap` present; btree_gist present.
   - **Conflict check:** pairs of overlapping scheduled lessons for one linked player must be **0**. 0163 stops if any exist; each must be resolved with Paul first.
   - pg_cron present (information only).
2. **Existing-data checks** (read only):
   - `ct_094_check`;
   - `exposure_audit`;
   - `photo_status`, the new read-only action on `fix/097-photo-status`, once it is on int.
3. **Backup and recovery verification:**
   - `db-backup` of staging at 0162. It is verified by restore and compare, and the c090 backup gate refuses an apply without it.
   - The recovery point is recorded as `<run id> <sha256>`.
4. **Apply, one file at a time, each with its own phrase, byte for byte the manifest at `expected_sha`:**
   - `apply 0163 lesson requests on staging`;
   - `apply 0164 admin phone access on staging`;
   - `apply 0165 s14 final hardening on staging`.

   The postcheck runs after each.
5. **Targeted post-migration verification:**
   - `c090_016{3,4,5}_postcheck`: the CR-3 constraint and trigger; `lesson_requests` closed to clients; profiles own-row; `admin_player_contact` recorded; no admin self-membership; 332 functions; 9 helpers closed;
   - then `verify` (api, smoke, cancel);
   - `ct_094_check` again;
   - `deployed-stages.txt` updated in the same reviewed change.
6. **Fresh stage attestation:** `stage_attest` at the int commit that carries the candidate.
7. **Website deployment:** `staging-web` to the candidate's website, then `deployed_accept`. This includes the requests UI, the masked deletion board, and Arabic only if `NEXT_PUBLIC_LOCALES=en,ar` is set on courtbook-staging (Paul's choice).
8. **Mobile release coordination (Aux):**
   - builds 6/7 (2 EAS builds; Paul's GO; the EAS allowance with spare);
   - device acceptance on Paul's phones;
   - coaching product acceptance (Paul).

**Rollback / containment:**
- 0163–0165 are forward-only.
- Containment without a database write: the website and the apps do not call the new functions until deployed. Builds 4/5 and c5 are unaffected (stage-compat 0).
- A defect in 0164's policies: restore from the step-3 backup (Paul's separate GO) or apply a reviewed forward fix.

## C. Retention: the 14 decisions, mapped to the database

| # | Tables / objects | Today | Draft 0166 action (`dev/097-retention`) | Dependencies handled |
|---|---|---|---|---|
| R1 | `bookings`, `club_ledger`, drawers | kept, no period | **not drafted**: the clubs' records; an export per club and counsel (L7) first | — |
| R2 | `bookings.guest_name/guest_phone` (walk-ins) | until the club removes them (0146) | replaced by "Former customer", no phone; booking row, price and payments kept | check `player_id or guest_name` kept |
| R3 | `booking_notes.body` | 400 days (0141) | already enforced | — |
| R4 | `match_messages` | no period | deleted N days after the game; a message under an open or held report stays | `reports.message_id` set null |
| R5 | `notifications` | no period | read and unread, separately | — |
| R6 | `lesson_requests` | no period | decided / withdrawn / expired / lapsed, deleted | `notifications` cascade |
| R7 | `lessons`, `lesson_participants`, `lesson_messages`, `lesson_chat_reads` | no period | lesson chat alone, or whole lessons | cascades; `lesson_requests.lesson_id` set null |
| R8 | `coach_clients` (archived) | until the coach changes them | deleted | `lesson_participants.client_id` set null ("Former client") |
| R9 | `coach_applications`, `club_applications` | partly | personal content erased, decision rows kept | no-action foreign keys: erasure, not deletion |
| R10 | `reports` rows | text cleared at 180 days | closed, not on hold, text already cleared, deleted | `moderation_log` set null; `photo_evidence` cascade (hold guards) |
| R11 | `photo_decisions` | no period | **not drafted**: append-only by trigger (0111) | — |
| R12 | `admin_support_access` (incl. phone reads) | no period | deleted N days after the read | — |
| R13 | GitHub backup artifacts | 30-day default | workflow setting | — |
| R14 | Gmail mailbox | no rule | operations | — |

**How the draft works:**
- Every period ships NULL (not enforced).
- `retention_preview(jsonb)` is the dry run, for any trial period.
- `retention_purge` runs in batches. Each rule runs in its own sub-transaction, and its errors are recorded.
- The 15-minute worker records the counts.

**Test:** `retention097.sh` **6/6**, and the dry run equals the purge rule by rule.

**Enabling:** each enabled rule needs Paul's period, the privacy-policy sentence in the same release, a reviewed migration, and a preflight.

**Closed-test accounts (draft 0167):**
- an explicit tester register;
- the end date Paul announced, plus 60 days;
- exclusions shown with their reason: kept, admin, staff, coach, activity at a real club, already closing;
- an exact authorization phrase;
- deletion through the normal account closing.

`closed_test_testers.sh` **5/5**. **The clock has not started.**

## D. Shortest safe path from a successful closed test to public launch

| Step | Who | Needs |
|---|---|---|
| 1 | Paul + counsel | decisions L1–L11 (DECISIONS-097), retention periods, club and coach terms (D9) |
| 2 | Main | production migration path 0093 → s14, rehearsed locally (done for 0162; repeat with s14). A live backup first (J4) |
| 3 | Paul | production configuration: auth URLs, SMTP (Resend), push keys (FCM/APNs, Expo), Google Vision, Apple key, deletion schedule (J2) |
| 4 | Main + Paul | domain move: `matchslot.app` from the legal-only site to the production website; the legal-only project kept 2 weeks as rollback |
| 5 | Aux + Paul | production builds (2) from the main-line candidate; store privacy declarations checked against the provider register v2 |
| 6 | Main | monitoring: Sentry alerts, the retention health row, push health, deletion worker |
| 7 | Paul | admin accounts: organisation-wide 2FA (Sentry; deferred), strong sign-in for admin accounts |
| 8 | Main + Paul | Arabic on (`NEXT_PUBLIC_LOCALES`, the app's release control) after Paul's review of the Arabic text |

**No new paid service is needed for this path.** Production backups by `db-backup` (GitHub Actions) on a schedule, verified by restore: the J4 decision. Whether the Supabase Free plan keeps any backup of its own is TO VERIFY in the dashboard; nothing here relies on it.
