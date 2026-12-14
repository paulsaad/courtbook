# Pilot operations, scope and risks — additions of 14 Dec (WS37–WS40, WS29, Main)

The base documents stay authoritative: `docs/club/090/PILOT-CHECKLISTS-090.md` (Main, §1–§9: adding a club, opening,
first booking, first day, pausing, outage, incorrect booking, complaint, security incident) and Aux's `docs/pilot/`
(first-day club guide, support and troubleshooting, issue triage). Below only what today's changes add.

## Onboarding a club (WS37) — additions

| Step | Website | App | Check |
|---|---|---|---|
| Show reception the booking sheet | notes, shorten, Arrived/No-show, cancel | the same on `desk/booking/[id]` | a note added on one is seen on the other |
| End of day | Money → "End of day: by staff member" | `desk/staff-close` | the green line "staff rows add up" on both |
| Closing / reopening a court | calendar → block → Remove block (reception may) | calendar → tap the closure → Reopen | after reopening, the grid shows the time free on both |
| Proposals | desk proposes **in the app**; the player answers on the website or in the app | | the player sees the proposal on /me |

## Incident procedures (WS38) — additions

| Symptom | First action | Then |
|---|---|---|
| "The block was not removed" on the website | Reload; if it persists, the account may have been removed from the club — check Team | If staff should have access: re-invite. If not: expected (the refusal is correct) |
| End of day shows "do NOT add up" | Do not close the day on paper only; tell the owner | Compare `club_staff_close` rows with the period report; triage **Financial** |
| A player says the club's proposed time "disappeared" | Expired, withdrawn, or the time was taken (the booking stays as it was) | Check the proposal status on the booking; propose again if needed |
| Push sender monitor e-mail (after activation only) | Open Healthchecks.io: "fail" with a reason, or "down" (no runs) | Reasons: disabled → intended?; queue age → check the sender's logs; no runs → Vercel cron/deployment |

## Scope (WS39)

| In the 0.9.0 pilot | Out (later or by decision) |
|---|---|
| Player booking, games, coaches, notifications (in-app), the interactive **map in the app** (OpenFreeMap, $0) | Google Maps or any paid map |
| **Essential mobile club management** (calendar, walk-in, move, shorten, notes, arrivals, closures and reopening, money recording, drawer, staff close, team, reports) | Mobile: cancel after check-in, others' drawers, owner money entries, prices/settings/coaches/logo (website by decision D6) |
| Website club workspace incl. today's reception additions | Website: desk *propose* a new time (deferred) |
| Push: built, **off**; photos: built, **off**; online payments: **off** | Dark mode, full Arabic translation |

## Risk register (WS40)

| # | Risk | Likelihood | Impact | Mitigation in place | Owner |
|---|---|---|---|---|---|
| R1 | A database change differs from what was reviewed | Low | High | manifest sha256 + `expected_sha` per file; promotion verify incl. 0001–0135; Aux delta check (gap F7 open) | Main / Aux |
| R2 | Staging promotion stops half way | Low | Medium | one file per run, preflight/postcheck, forward recovery documented | Paul authorizes; Main runs |
| R3 | Double booking | Very low | High | exclusion constraint; 41 + 8 race checks; journeys | database |
| R4 | Money counted wrong between staff | Low | High | ledger version, request ids, staff-close reconciliation; 75 planted defects caught | database |
| R5 | A removed staff member keeps acting | Low | High | rank checks per call; revocation suites; website/app refusals never shown as success (F1, #478) | database + clients |
| R6 | Push silently stops after activation | Medium | Medium | Healthchecks.io recommendation (not yet configured) | Paul D3 |
| R7 | Backups not restorable | Low | High | staging gate; B2 proposal R1–R9; monthly restore on Paul's computer | Paul D4 |
| R8 | Layout broken on small phones / large text | Medium (found today) | Medium | F4 fixed; the test can now fail (F5) | Main |
| R9 | Vendor free tiers change (Healthchecks.io, B2 10 GB) | Low | Low | $0 caps; fallback options documented | Paul |
| R10 | Two development sessions mistaken for two approvers | — | High | only Paul approves environment gates | Paul |

## External services (WS29)

| Service | Used for | Cost today | Account owner | Status for the pilot |
|---|---|---|---|---|
| Supabase (staging `pwznauyioqykdwodwpvx`, live `lgujfbwunokobjxlvpuf`) | database, auth, API | existing plan | Paul | in use |
| Vercel (Pro) | website, cron | existing plan | Paul | in use; push cron (#468) not merged |
| GitHub | code, CI, workflows, approvals | existing | Paul | in use |
| Sentry (Developer) | errors, uptime A4, 1 cron monitor (deletion-retry) | $0 | Paul | in use |
| Healthchecks.io (Hobbyist) | auth-mail monitor (L20); recommended for push | $0 | Paul | push check not created |
| Backblaze B2 | proposed backups | $0 within 10 GB | Paul (to create) | proposal #466 |
| Expo / EAS | app builds and updates | existing | Paul (Aux runs) | builds pending |
| Apple, Google | stores, push | existing | Paul | push off |
| OpenFreeMap | app map tiles | $0, no account | — | in app (#436/#444) |
| Google Cloud (WIF) | photo screening | inert while uploads paused | Paul | off |
