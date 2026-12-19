# ct-094: closed-test environment on staging (Main, 19 Dec)

**Purpose.** The 99tests testers (Android closed test, from about 26 Dec) need clubs with courts and free slots,
coaches to find, and games to join, so they can use the app as a real player would. demo-093 (one club for the store
reviewers) is too small for that. ct-094 adds a realistic but clearly invented set. It is additive: real clubs,
demo-093 and earlier fixtures are not touched.

**Status:** nothing has been created on staging. Every write needs Paul's phrase in the `staging-db` workflow.

## What testers will find

| Club (all invented, "(test)" in the name, address "Test club, not a real venue") | Town | Courts | Off-peak / peak per hour | Cancel cut-off |
|---|---|---|---|---|
| North Coast Padel (test) | Batroun | Padel ×3 | $30 / $40 | 6 h |
| Mina Racquet Club (test) | Tripoli | Padel ×2, Tennis ×2 | $25 / $35 | 12 h |
| Koura Tennis Courts (test) | Amioun | Tennis ×3 | $15 / $20 | 24 h |
| Zgharta Five-a-side (test) | Zgharta | Football ×2 | $40 / $60 | 24 h |
| Chekka Sports Hub (test) | Chekka | Padel ×2, Squash, Football 5 | $25 / $35 | 6 h |
| Kousba Padel Garden (test) | Kousba | Padel ×2 | $28 / $38 | 6 h |

**Club rules, all six:**
- 30-minute grid; bookings of 60–120 minutes, up to 14 days ahead;
- pay at the club (nothing is paid in the app);
- a 10-minute hold;
- at most 3 upcoming bookings per player (2 at the football club).

**Already busy.** About a quarter of the evening court-hours (18:00–22:00) are taken by desk walk-ins, plus a daytime
hour every other day. Most slots stay free. The customers are "Walk-in … (test)", with numbers in Ofcom's TV-drama
range (+44 7700 900xxx). That range is never allocated to a person.

**Coaches.** Six approved independent coaches, each with offerings and weekly hours. Their profiles are visible in Find a coach:
- Rami: padel, Batroun;
- Lina: tennis, Amioun;
- Karim: football, Zgharta;
- Maya: padel and tennis, Tripoli;
- Georges: squash, Chekka;
- Nour: padel, Kousba.

They have **no WhatsApp number** (decision C1 in the status report). So a tester can find them but cannot message them,
and lessons are not part of the closed test. The fixture gives them no clients.

**Games.** Four open games per club over 14 days, posted by six test players. Every other game already has a second
player. Join mode is open, so a tester joins at once.

## Accounts
- 14 sign-ins with fixed ids `c0940000-0000-4000-8000-0000000000KK`:
  - owner;
  - desk (receptionist at all six clubs);
  - coach1–6;
  - player1–6.
- Each address is `matchslot.contact+ct-<role>@gmail.com`.
- **No password.** Paul can sign in to any of them with an email code (it arrives in the MatchSlot mailbox). For
  example, he can sign in as the owner to see testers' bookings in the club calendar, or as a coach.
- Testers use their own accounts.

## Lifecycle (staging-db workflow, `action`, `authorize`)

| Action | Phrase | Does |
|---|---|---|
| `ct_094_check` | — | Read only: clubs live, sign-ins, sessions, upcoming tester bookings |
| `ct_094_setup` | `set up the closed-test environment on staging` | Sign-ins (Auth API), then ONE transaction: setup + first refresh, then verify (14 checks) |
| `ct_094_refresh` | `refresh the closed-test environment on staging` | **Weekly.** Fills the next 14 days (walk-ins, games). It skips any slot a tester holds; the database's own constraint refuses the overlap |
| `ct_094_verify` | — | Read only (rolled back): 14 checks, including isolation |
| `ct_094_remove` | `remove the closed-test environment on staging` | At the end: every upcoming booking and game at the six clubs is cancelled by the club (testers are told), coaches are unlisted, clubs hidden, sessions ended |

**Reviewed files:**
- `.github/scripts/ct-094/files.sha256` pins setup, refresh, verify and remove.
- `.github/scripts/ct-094.sh` refuses any other content, a live address, a database without the staging marker, and a stage below s13 (0162, the coach independence guard: setup.sql checks it again inside the database).

**Rehearsal (CI, Database checks):** `.github/tests/staging-ct-094.sh` 16/16. It covers:
- the refusals;
- an Auth outage part way;
- setup, verify and an idempotent refresh;
- a tester's booking on a slot the refresh wanted (skipped, untouched);
- removal (the tester's booking is cancelled by the club);
- everything outside the fixture unchanged.

**Local proof against the real functions:**
- anonymous users see all six clubs and their free slots (`club_slots`);
- a new player books at a test club through `reserve_quoted` (confirmed, the price from the club's rules).
