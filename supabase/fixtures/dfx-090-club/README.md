# dfx-090-club.1 — 0.9.0 club-mode device fixture (DRAFT, local only)

Implements Aux's corrected plan (`docs/native/DEVICE-ACCEPTANCE-090.md` §1 on `cand/090-app-p1`, 11 Dec night) for
the Galaxy A17 (lane **A**) and the iPhone 11 (lane **I**). **Nothing here has been loaded anywhere but a local scratch
copy of `club090`.** On staging it runs only through the reviewed workflow (12 Dec, below) with Paul's phrase for each
write, after the 0.9.0 drafts are applied there.

**Staging workflow (12 Dec, Paul's priority 2; not run):** `staging-db.yml` actions `club_fixture_090_check | _load |
_verify | _retire | _revoke | _recover` → `.github/scripts/club-fixture-090.sh`. Identity: the 0.8.0 fixture's proof
(database, API, service key, same project) and the staging marker. The three files must match
`.github/scripts/club-fixture-090/files.sha256`. Sign-ins: nine per generation through Supabase Auth, fixed ids
`df09GG00-0000-4000-8000-0000000000KK`, confirmed e-mail, password from `STAGING_DEVICE_PASSWORD`. Phrases:

| Action | Phrase (authorize) | Evidence |
|---|---|---|
| load (then verify) | `load club fixture dfx-090-club.1 on staging` | `g<N> <YYYY-MM-DD HH:00>` |
| verify (rolled back) | — | `g<N> <YYYY-MM-DD HH:00>` |
| retire (then: no sign-in, no session, clubs hidden) | `retire club fixture dfx-090-club.1 on staging` | `g<N>` |
| revoke sessions (without retiring) | `revoke club fixture sessions on staging` | `g<N>` |
| recover (a load that failed after its sign-ins) | `recover club fixture dfx-090-club.1 on staging` | `g<N>` |

Local rehearsal: `.github/tests/staging-club-fixture-090.sh` (20 checks: refusals, load and verify, revoke, retire,
recovery, everything outside the fixture identical).

| File | What it does |
|---|---|
| `load.sql` | One generation `gN` in ONE transaction: 9 synthetic accounts (`club.*.gN@courtbook.test`), Fixture Cedars and Fixture Tripoli (real, not demo, approved with the reason "dfx-090-club.1 synthetic fixture", at the desk, no contact phone), synthetic memberships, and every §1.3 starting record relative to the session start **T** (on the hour, 08:00–14:00 club time). Desk states through the database's own functions as the synthetic accounts; only already-started times are written directly. |
| `verify.sql` | 40 checks: every §1.2 role, §1.3 record (court, times, customer, status, money from `booking_money`), the two drawers, lane isolation (V2), phones (V3), clubs (V4). Fails if any check fails. |
| `retire.sql` | Permanent retirement in ONE transaction: memberships removed; each account closed through the real closure path (`delete_account_data`) and its sign-in deleted; remaining walk-ins cancelled by the club; clubs hidden and marked `fixture_retired_at`. The ledger and access log are proved unchanged inside the transaction. Idempotent. |

**Retired means excluded** (0153, WS6): the clubs read policy, the courts/prices read policy (`club_id_readable_by_me`),
the platform read gate (`club_rank_at_least`), the admin onboarding list, the owner preflight, `club_balances` and
`payments_summary` leave a retired fixture out — for every caller, an admin by status included. Fixture clubs (live or
retired) are never in platform money or commercial lists. The marks (`fixture_generation`, `fixture_retired_at`) are
server work only: a signed-in insert resets them, a signed-in update is refused (`onboarding_record_read_only`).

**Telephones.** Every customer number is in Ofcom's TV/radio-drama mobile range **+44 7700 900000–900999**, which Ofcom
reserves and does not allocate to any subscriber: non-dialable to a real person by construction. The phone rule accepts
it (`+44 7700 900101`, `0044 7700 900101`, Arabic-Indic digits all match the same customer). Fixture clubs have no
contact phone; fixture accounts have no phone. **Aux: K7's "local `0…`" spelling cannot exist for a UK number; the
three spellings become `+44 …`, `0044 …` and Arabic-Indic.**

**Deviation from §1.3 (Aux to confirm):** B4 is **18:00–20:00 ($72)** with two $36 cash entries. A literal double charge
on a $36 booking cannot be recorded: the desk refuses a payment above what is owed (`more_than_owed`), a protection the
fixture must not bypass. F3 voids the second entry; afterwards B4 owes $36.

**Lifecycle:** load gN right before the session → `verify` → sessions → `retire` gN → load gN+1 for the next session.
One live generation at a time (the loader refuses otherwise). Spent records are never reused.

**Local proof:** `supabase/tests/club090/dfx090.sh` (23 checks + 2 controls): load/verify, refusals, lane isolation
during a session, C7, retirement (roles, accounts, sign-ins, hidden; a generic scan of every stable client-callable read
as admin, player and visitor; direct table reads; admin and money lists), a retired token reads nothing, ledger and
access log unchanged, the next generation with fresh ids, a load and a retirement killed half way (nothing changed,
rerun finishes), and everything outside the fixtures identical at the end.
