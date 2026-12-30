# From today to the open door: the order (Main, 30 Dec; prepared, nothing done on production)

Every numbered line that changes something has its own GO. "Read only" lines need Paul's approval on GitHub, no more.
Details: database `live-rollout.md` · settings `LAUNCH-CHECKLIST.md` · push and photos `PUSH-AND-PHOTOS-ACTIVATION.md` · reviewers
`reviewer/README.md` · after launch `OPERATIONS.md`.

## A. Before launch day
| # | What | Who | Stops everything if |
|---|---|---|---|
| A1 | 12 sports on staging | done 30 Dec | |
| A2 | 1.0.0 on staging: two builds, phone check | Paul, Aux | a red check |
| A3 | Supabase Pro bought, a night or more before B; the first daily backup is visible under Database → Backups. Vercel's renewal seen | Paul | no daily backup: no launch day |
| A4 | The launch commit to `main`, `[no-deploy]`: `main` only moves forward, no website is built | Main, GO | Vercel starts a build: cancel it |
| A5 | GitHub environment `live-db` (branch `main` only, reviewer Paul). `LIVE_DB_URL` in `live-backup` and `live-db`, removed after each session | Paul | — |
| A6 | **Trial of the production tools, read only**: `identify`, then a live backup. The last verified live backup is of 20 November and today's workflow has never read production | Paul approves | not "exactly 0077 with two recorded differences"; or the backup isn't RESTORE VERIFIED |
| A7 | Isolated restore of that backup into a throwaway project (`HOSTED-RESTORE-REHEARSAL.md`) | Paul, Main | anything different |
| A8 | Settings in LAUNCH-CHECKLIST §2 and §3 marked "before". One real e-mail code and one Google sign-in on the old address | Paul | one fails |
| A9 | Supabase → Authentication → Users: production's single admin (counted 6 Dec) is Paul's own address | Paul | it isn't: nobody could approve a club; tell Main |

Apple sign-in can't be tried before C2: only the app has it, and no production app exists until then. If it fails there, it is a setting, and
nobody outside has the app yet.

## B. Launch day (about 4½ hours; keep 6 free)
The public site shows the legal pages the whole time. No tester uses production; the closed test (staging) goes on undisturbed.
| # | Step | Minutes | Recovery point |
|---|---|---|---|
| B1 | `identify` (read only) | 5 | |
| B2 | Live backup 1; two copies, sha256 compared | 25 | **R1: production exactly as it was** |
| B3 | `ledger`, phrase `start the production ledger` | 5 | |
| B4 | A `apply production group A-0078-0093` | 15 | |
| B5 | B `apply production group B-0099-0104` (demo clubs hidden first) | 10 | |
| B6 | C `apply production group C-0111-0112` (photos paused first) | 5 | |
| B7 | D `apply production group D-0105-0114 inactive payment tables` | 10 | |
| B8 | E `apply production group E-0115-0125` | 15 | |
| B9 | Live backup 2 | 25 | **R2: before the new website** |
| B10 | Website: the commit that dates the legal texts, on `main` without `[no-deploy]`; workflow **Launch site check**, old address | 20 | the domain still shows the legal pages |
| B11 | F `apply production group F-0126-0135`, with the website's address | 10 | from here the November website is never promoted again |
| B12 | G `apply production group G-0136-0149 and close the legacy booking route` | 15 | |
| B13 | H `apply production group H-0150-0162` | 15 | |
| B14 | I `apply production group I-0163-0174` | 15 | |
| B15 | J `apply production group J-0175-0178` | 10 | |
| B16 | `stage_attest`; its record committed to `main`, `[no-deploy]` | 10 | |
| B17 | Live backup 3 | 25 | **R3: the finished launch database** |
| B18 | Check by hand: sign in by code and by Google, the Admin page opens for Paul, no club is visible to a visitor, Arabic, delete-account page | 20 | |
| B19 | Domain to the new website (LAUNCH-CHECKLIST §4); workflow **Launch site check**, matchslot.app | 20 | two clicks back |
| B20 | `LIVE_DB_URL` removed from both environments; `worker_check` active | 5 | |

One approval per group: ten, plus the read-only ones. A group never starts by itself.

**Stop at any point** (the eight conditions in `live-rollout.md`). Every group's end is a stable state while the public sees only the legal
pages, so the rest can wait for another day. After 6 hours, stop at the end of the current group.
**Going back, before B19** (its own GO): Supabase → LIVE project → Database → Backups → last night's daily backup → Restore. It puts the
database back in place; the project is unreachable meanwhile. Nobody uses production that day, so last night's copy is the same as R1. Then
`identify` must say exactly 0077 again. Our own R1 to R3 can't be restored over production: the tool refuses it on purpose. They are the second
way, into a new project, and then the website and the apps need the new address; that is still possible before C1.
After the first real booking: only forward.

## C. After it
| # | What | Who |
|---|---|---|
| C1 | Two paid `pilot` builds from `main`, within 24 hours of B16 (the build refuses an older attestation) | GO, Aux |
| C2 | Production app on two phones: sign-in by code, Google and **Apple (its first real try)**, deletion page, both languages | Paul |
| C2b | All 12 sports on (`SPORTS-ACTIVATION.md`), before anybody outside uses the app | Paul, GO |
| C3 | Push on, then photos on, each with its own GO | Paul |
| C4 | Reviewers' club and accounts | Paul, GO |
| C5 | App Store submission. Google Play: production access can be asked for from 16 January at the earliest (14-day closed test) | GO, Aux |
| C5b | Resend Pro, before anybody outside can sign up | Paul |
| C6 | First real club, published on the day the apps are public or later | Paul |
