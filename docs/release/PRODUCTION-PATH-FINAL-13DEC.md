# Production (live) migration path and launch readiness: one reconciled account (13 Dec, Main)

**No production operation is authorized or proposed for now.** This replaces my looser phrase "the live database path
past 0112" with the exact facts.

## 1. Reconciliation: "0093" and "beyond 0112" are both right; they describe different things

| Reference | What it means | Source |
|---|---|---|
| **live = 0093** | the last migration recorded as applied to the production database | `.github/tests/website-stage-compat/deployed-stages.txt`; no later live run exists |
| **"beyond 0112"** | the production **workflow** `live-db.yml` has reviewed steps only up to **0112**. It is **not on `main`** and has never run. Everything after 0112 (and 0.9.0) has no reviewed live step yet | `live-db.yml` header and `.github/scripts/live-steps.sh` on int |

So production is at **0093**. The workflow that would move it can reach 0112 once it is on `main`. Steps beyond 0112 must
be added before 0.9.0 can reach production.

## 2. What is pending on production

From 0093: **34 numbered files** (there are no 0094–0098, 0113, 0120 or 0131), then the **14 0.9.0 files**. That is **48 steps**, each its own
transaction (rehearsed: `live_sequence_090.sh` PASS; `live_interrupt_090.sh` 97/97, each step killed before COMMIT and
re-applied).

| Group | Files | In `live-db.yml` today? | Needs |
|---|---|---|---|
| 1 | 0099, 0100, 0101, 0102, 0103, 0104 | yes | live backup < 12 h |
| 2 | 0105–0110 (inert online-payment schema) | no | **decision L1** (no online payment is activated by them) |
| 3 | 0111 (photo pre-approval), 0112 (Apple token storage) | yes, each with its own live phrase | uploads stay paused |
| 4 | 0114 (L1), 0115–0119, 0121–0124 (notices, coach reports, photo screening, refund backlog, notice retry, read state, realtime, confirmations, push infrastructure, inert) | **no** | L1 for 0114, 0115, 0118; push stays off |
| 5 | 0125 m1_expand, **0126 m1_restrict**, 0127–0130 | **no** | **the production website must already be at ≥ 0.8.0 (M1) before 0126**: 0126 narrows the bookings policy that the 28 Nov website on `main` still reads (to be proven by a stage-compat run of `main`'s website, not yet done) |
| 6 | 0132–0135 | **no** | 0132: L1; 0133 keeps the legacy doors open until a separate live S1 decision |
| 7 | 0136–0149 (0.9.0) | **no** | staging promotion done and accepted first |

**Feature flags on production throughout:** push off; online payments off (no club in online mode); photo uploads
paused; `hide_demo_clubs` as decided; `admin_club_changes = refused` (from 0136); legacy doors: open after 0133 until a
live S1 is decided.

## 3. Dependencies and ordering

1. **Decision L1** (inert payment schema on live: yes or no). With "no", 0115, 0118, 0130 and 0132 are blocked
   (`live_path.sh`) and **0.9.0 cannot reach live**. My recommendation: **yes**. They are inert: no online payment is
   possible without a club in online mode and the payment provider configured, neither of which exists.
2. `live-db.yml` brought to `main` (a reviewed PR) **and extended** past 0112: one step per file, its sha256 pinned, its
   own live phrase, preflight and postcheck. The same pin to the reviewed commit as staging (`expected_sha`; added to
   staging on #459 today).
3. The production website (`main`, `b3640276`, 28 Nov) upgraded **before 0126** to a version proven compatible at every
   following stage. The installed apps on production: none publicly released; testers only.
4. A verified live backup under 12 hours old before each live session (§ backup document on #453).

**Recovery points:** one verified backup per session; each file is one transaction (all or nothing). Several 0.8.0 files
have tested undo scripts on staging. **0.9.0 files have no undo**: forward fixes only, and restore only into a **new**
project, never over live. Erasures (0141, 0146) and the 0136 role collapse cannot be undone in place.

**Operational risks:** the 28 Nov website vs 0126 (above). The longest locks are the 0136 role backfill and the 0148
policy rewrite: run them at the quietest hour. Hosted restore never rehearsed (Free plan, two projects). A failed postcheck
after COMMIT leaves the file applied: stop and report.

## 4. Controlled commercial pilot vs public store availability

| | Controlled pilot (first real club) | Public App Store / Play availability |
|---|---|---|
| Who uses it | one club's staff on the website and their customers through the website, plus invited testers on TestFlight / internal testing | anyone |
| Needs | production at 0.9.0 (48 steps), production website deployed, verified backup, legal pages final on production, club onboarded (`ONBOARDING` doc), support contact working | everything on the left, **plus** store review passed (Apple and Google reviewer accounts, demo club, account deletion in app, privacy labels, screenshots, descriptions), production builds signed and uploaded |
| Calendar | possible once the gates below are green; not before 0.9.0 staging acceptance | **not realistic by 18 Dec**: store review alone takes days and can reject; reviewer account and demo club flows are not yet rehearsed on production |

## 5. Go / no-go for the controlled pilot (all must be "go")

1. 0.9.0 scope frozen (one backend revision and one app candidate), staging promoted 0136–0149, every postcheck OK.
2. Physical acceptance passed on Android and iPhone (booking safety, money, permissions, privacy, date rollover
   D1/D3/D4).
3. L1 decided; `live-db.yml` on `main`, extended and reviewed; `live-db` environment protected (backup doc step 6).
4. Production website compatible at every stage, proven by stage-compat on the exact commit to deploy.
5. Fresh verified live backup (< 12 h), two local copies verified.
6. Live sequence applied step by step, each postcheck OK; live S1 decided.
7. Legal pages (privacy, terms, cancellation, walk-in data notice) approved by Paul / counsel and live on production;
   they claim nothing disabled (push, online payments, photos).
8. The first club's owner verified and approved; courts, hours, prices and staff set up and checked with them;
   existing offline bookings entered without overlap (onboarding plan).
9. Support e-mail answered; an incident contact and a rollback-by-forward-fix plan agreed.

**No-go triggers:** any postcheck STOP; a booking-safety or money test failing on a device; a privacy test failing;
no verified backup; legal pages not final.
