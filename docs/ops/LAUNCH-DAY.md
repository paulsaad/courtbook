# From today to the open door: the order (Main, 30 Dec; prepared, nothing done on production)

Every numbered line that changes something has its own GO. "Read only" lines need Paul's approval on GitHub, no more.
Details: database `live-rollout.md` · settings `LAUNCH-CHECKLIST.md` · push and photos `PUSH-AND-PHOTOS-ACTIVATION.md` · reviewers
`reviewer/README.md` · after launch `OPERATIONS.md`.

## A. Before launch day
A4 to A7 run by run: `PRODUCTION-TRIAL.md`.

| # | What | Who | Stops everything if |
|---|---|---|---|
| A1 | 12 sports on staging | done 30 Dec | |
| A2 | 1.0.0 on staging: Android 8, iPhone 9 | accepted 30 Dec, eight of eight checks on both | |
| A3 | Supabase Pro: done 30 Dec, own organization. Daily backups are visible (seven, 31 Dec). **Their times tell the hour: E1–E3 must be finished before that hour on the last evening.** Vercel's renewal (2 Jan) seen | Paul | no daily backup after E3: no launch |
| A4 | The launch commit to `main`, `[no-deploy]`: `main` only moves forward, no website is built | Main, GO | Vercel starts a build: cancel it |
| A5 | GitHub environment `live-db` (branch `main` only, reviewer Paul). `LIVE_DB_URL` in `live-backup` and `live-db`, removed after each session | Paul | — |
| A6 | **Trial of the production tools, read only**: `identify`, then a live backup. The last verified live backup is of 20 November and today's workflow has never read production | Paul approves | not "exactly 0077 with two recorded differences"; or the backup isn't RESTORE VERIFIED |
| A7 | Isolated restore of that backup into a throwaway project (`HOSTED-RESTORE-REHEARSAL.md`) | Paul, Main | anything different |
| A8 | Settings in LAUNCH-CHECKLIST §2 and §3 marked "before". One real e-mail code and one Google sign-in on the old address | Paul | one fails |
| A9 | Production's single admin is Paul's own address | confirmed 30 Dec | |

Apple sign-in can't be tried before C2: only the app has it, and no production app exists until then. If it fails there, it is a setting, and
nobody outside has the app yet.

## A2. The evening before: production is closed
The November website is open to anybody who knows courtbook-three.vercel.app, and the new one would be too. An unknown address is no protection.
| # | What | Who | Check |
|---|---|---|---|
| E1 | Vercel → `courtbook` → Settings → Deployment Protection → Vercel Authentication **on**, scope **All Deployments** (production addresses included; free). Same page: Protection Bypass for Automation → create; the value as secret `VERCEL_BYPASS_LIVE` in GitHub environment `live-db` | Paul | |
| E2 | Supabase, LIVE project → Authentication → Sign In / Providers → **Allow new users to sign up: off**. Vercel's lock doesn't cover Supabase itself, whose public address and key are in the November website's code | Paul | |
| E3 | Workflow **Launch site check**, mode `locked`: nine addresses, all refused to an outsider. And by eye: a private browser window shows Vercel's login | Main | one opens: no launch |
| E4 | Nobody uses the three existing accounts until B19 | Paul | |

Open to outsiders after E1–E3: only what Supabase shows a signed-out visitor, read only. In November's state that is the demo clubs' public data;
from group B on, general lists (sports, towns) and occupied times without names. No outsider can sign in, register or write.

**The snapshot to go back to, by its time, never "the newest":** in Database → Backups, the daily backup whose time is **after E3 and before
B3**. Supabase doesn't publish the hour. Write its time down at B1. None in between: wait for it; the launch doesn't start.
Why: a daily backup that runs during B3–B16 holds a half-migrated database. Seven days are kept, so the right one stays selectable.
Since nothing can write between E3 and B3, that snapshot equals R1.

## B. Launch day (about 4½ hours; keep 6 free)
matchslot.app shows the legal pages the whole time. The production website is locked (A2). No tester uses production; the closed test
(staging) goes on undisturbed.
| # | Step | Minutes | Recovery point |
|---|---|---|---|
| B1 | The snapshot's time written down (A2). **Launch site check** `locked` again. `identify` (read only) | 10 | **R0: Supabase's daily backup, after E3 and before B3** |
| B2 | Live backup 1; two copies, sha256 compared | 25 | **R1: production exactly as it was** |
| B3 | `ledger`, phrase `start the production ledger` | 5 | |
| B4 | A `apply production group A-0078-0093` | 15 | |
| B5 | B `apply production group B-0099-0104` (demo clubs hidden first) | 10 | |
| B6 | C `apply production group C-0111-0112` (photos paused first) | 5 | |
| B7 | D `apply production group D-0105-0114 inactive payment tables` | 10 | |
| B8 | E `apply production group E-0115-0125` | 15 | |
| B9 | Live backup 2 | 25 | **R2: before the new website** |
| B10 | Website: the commit that dates the legal texts, on `main` without `[no-deploy]`; workflow **Launch site check**, mode `inside`, then `locked` once more | 25 | the domain still shows the legal pages |
| B11 | F `apply production group F-0126-0135`, with the website's address | 10 | from here the November website is never promoted again |
| B12 | G `apply production group G-0136-0149 and close the legacy booking route` | 15 | |
| B13 | H `apply production group H-0150-0162` | 15 | |
| B14 | I `apply production group I-0163-0174` | 15 | |
| B15 | J `apply production group J-0175-0178` | 10 | |
| B16 | `stage_attest`; its record committed to `main`, `[no-deploy]` | 10 | |
| B17 | Live backup 3 | 25 | **R3: the finished launch database** |
| B18 | Check by hand: sign in by code and by Google, the Admin page opens for Paul, no club is visible to a visitor, Arabic, delete-account page | 20 | |
| B19 | Opening, in the order of LAUNCH-CHECKLIST §4: scope back to **Standard Protection**, domain **moved** in one step, new sign-ups **on**; workflow **Launch site check**, mode `open`, matchslot.app; bypass secret deleted in Vercel and GitHub | 25 | the same move back |
| B20 | `LIVE_DB_URL` removed from both environments; `worker_check` active, at least 20 minutes after B19 (the lock can keep the schedule out) | 5 | |

One approval per group: ten, plus the read-only ones. A group never starts by itself.

**Stop at any point** (the eight conditions in `live-rollout.md`). Every group's end is a stable state while the public sees only the legal
pages, so the rest can wait for another day. After 6 hours, stop at the end of the current group.
**Going back, before B19** (its own GO): Supabase → LIVE project → Database → Backups → **R0, by the time written down at B1** → Restore. The
project is unreachable meanwhile. Then `identify` must say exactly 0077 again. Files are not part of it: no migration and no step above touches
one, so they are simply still there. This restore is practised once on the throwaway project (HOSTED-RESTORE-REHEARSAL, step 5).
Our own R1 to R3 can't be restored over production: the tool refuses it on purpose. They are the second way, into a new project, and then
the website and the apps need the new address; that is still possible before C1.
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
| C5c | Club photos: first run of **Club photos backup**, then with every weekly backup | Paul approves |
| C6 | First real club, published on the day the apps are public or later | Paul |
