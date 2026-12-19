# demo-093: reviewer and demonstration club (Main, 19 Dec, WS7)

One synthetic club where Apple and Google reviewers, and Paul in demos, can see each part of MatchSlot working,
with no real club or person involved. Nothing has been created on staging. Each write needs Paul's phrase in the
`staging-db` workflow.

## What it contains

| Part | Content |
|---|---|
| Club | "Cedars Sports Club (demo)", Tourza. Padel ×2, tennis, squash, football. 30-min grid. Off-peak $30 (07–17), peak $40 (17–23). Pay at the club |
| Roles | **Reviewer** = owner of the club **and** an approved independent coach (tennis, padel). Manager. Receptionist. Two players, Maya and Karim |
| Coaching | 2 offerings (individual tennis 60 min $30; group padel 90 min $15, up to 4). Weekly hours Mon/Wed 16–21, Sat 9–13. Maya and Karim linked as clients |
| Upcoming, refreshed weekly | The reviewer's padel booking (tomorrow 18:00). Maya's squash booking. A desk walk-in (Ofcom drama number). Karim's open padel game: the reviewer has joined, one seat left, 2 chat messages. Maya's individual tennis lesson (paid $30 cash). A padel group lesson with Maya and Karim, with 2 lesson-chat messages |
| Mark | `fixture_generation = 'dfx-093-demo.1-g1'` (0148's fixture mark). This leaves it out of MatchSlot's money lists and the owner preflight |

### Sign-ins

There are five email/password sign-ins, all with fixed ids `d0930000-0000-4000-8000-0000000000KK`. Each address is a
plus-address of the MatchSlot contact mailbox:

`matchslot.contact+demo-reviewer@gmail.com`, `…+demo-manager@…`, `…+demo-reception@…`, `…+demo-maya@…`, `…+demo-karim@…`

Anything staging emails to these addresses, including a password reset, reaches Paul and never a stranger. All five
use one password, the GitHub secret `STAGING_REVIEWER_PASSWORD`, which is never printed.

### Isolation

- The demo accounts belong to no other club.
- No other account is on the demo club's staff.
- The demo game has demo players only.
- The coach's clients are the two demo players only.
- No administrator gets a notice. The coach approval is written as server work, not sent through the application
  queue.

verify.sql checks all of this (checks 10–14), and a control in the rehearsal proves the checks catch a breach.

## Files

| File | Does |
|---|---|
| `setup.sql` | Once: people, club, courts, prices, staff, coach, offerings, hours, linked clients. One transaction. Refuses a second run |
| `refresh.sql` | Weekly and before each store submission: adds only what the next 7 days lack. Idempotent. Past items stay as history |
| `verify.sql` | Read only (rolled back): 14 checks |
| `remove.sql` | End of the review period: cancels upcoming items, removes the staff, unlists the coach, hides the club. Money rows and logs are unchanged |

The staging driver is `.github/scripts/demo-093.sh`. Its reviewed sha256 values are in
`.github/scripts/demo-093/files.sha256`, and the sign-ins are created by `.github/scripts/demo-093/accounts.mjs`.

### Tests

- Local suite: `supabase/tests/demo093/demo093.sh`, 10/10 passing (D1–D10).
- Staging step rehearsal with a stand-in Auth API: `.github/tests/staging-demo-093.sh`, 15/15 passing (refusals, an
  API outage part way, re-run, check, remove, real data unchanged).
- Both run in CI (Database checks).

## Paul's steps (after S12 is published and the follow-up is on staging)

1. **GitHub → Settings → Environments → staging-db → Add secret:** `STAGING_REVIEWER_PASSWORD`. Use at least 12
   characters, made for this purpose only, because Apple and Google will see it. Do **not** add it as a repository
   secret; the guard refuses that.
2. **Actions → Staging database → Run workflow:** set action `demo_093_setup` and authorize
   `set up the demo club on staging`.
   You should see 5 lines `account …: created`, then `demo-093 verify PASS: 14 of 14 checks`, then
   `demo-093 setup: done and verified`.
3. **Weekly, and the day before each store submission:** run action `demo_093_refresh` with authorize
   `refresh the demo club on staging`.
   You should see either `already current` or a list of what it added, then `verify PASS`.
4. **When review is over:** run action `demo_093_remove` with authorize `remove the demo club on staging`.
   You should see `club hidden, sessions ended`.
5. **Any time, read only:** `demo_093_check` reports whether the club exists, the number of sign-ins and the number of
   open sessions. `demo_093_verify` runs the 14 checks.

A schedule could run the weekly refresh unattended, but each run would stop at the staging-db environment approval. It
is not proposed: Paul runs step 3.

## Text for the store review notes

The tab names (Home, Courts, Games, Bookings, Profile) are taken from the app. Aux will confirm the exact entry path
to the coaching and club workspaces before the text is submitted.

The app opens on staging for the closed test. A production store build needs this same club on production at launch;
see the production readiness list.

> Sign in with email: matchslot.contact+demo-reviewer@gmail.com / password: (the value of STAGING_REVIEWER_PASSWORD).
> This account owns the demo club "Cedars Sports Club (demo)" and is also an independent coach.
> - Book a court: Courts → Cedars Sports Club (demo) → a free slot → Book. Your upcoming padel booking is under Bookings.
> - Games: Games → the padel game you joined → its chat.
> - Coaching: your coaching workspace → lessons (an individual and a group lesson), clients (Maya, Karim), the group lesson's chat.
> - Club management: the club workspace → today's courts, a walk-in booking, staff and settings.
> - Account deletion: Profile → Account and privacy → Delete account (please do not complete it on this account, or the demo is lost; any
>   other account you create can be deleted).
> Payments are made at the club; the app takes no card payments.
