# Store reviewers on production (prepared 30 Dec, nothing created)

Apple and Google need working sign-ins and something to do with them. Production has no public test club and must not show one.
So: one club marked demo (hidden from everyone by the demo switch), with both reviewer accounts on its staff. Staff see their own
club; nobody else does. Tested on a rolled-out copy of production (`reviewer_club.sh`, 14 checks).

| # | Who | Do | See |
|---|---|---|---|
| 1 | Paul | Supabase, LIVE project → Authentication → Users → **Add user → Create new user**: a club address and a player address, each with its own new password, **Auto Confirm User** on | two users |
| 2 | Paul | In the production app: sign in with each ("Sign in with a password"), confirm 18+, accept the community rules | Home |
| 3 | Paul | GO; then SQL Editor: `reviewer-club-setup.sql` with the two addresses typed in | `review club ready`, last column `false` |
| 4 | Paul | Player account: find MatchSlot Review Club, book, cancel. Club account: the calendar shows it. A third account: the club isn't there | as written |
| 5 | Paul | Type addresses and passwords into Play Console and App Store Connect only | — |
| 6 | Paul | After approval: `reviewer-club-pause.sql`, and a new password for each account | club inactive |

The passwords never go into chat, the repository or a document. The notes for the reviewers are in Aux's store package; the
club's name there must read "MatchSlot Review Club".
Not included: a coach. If a reviewer asks for lessons, that is an addition of its own.
Every new version is reviewed too: before each submission, `active = true` again.
