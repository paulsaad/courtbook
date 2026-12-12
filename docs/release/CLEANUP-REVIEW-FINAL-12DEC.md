# Final review of the protected clean-ups (web_accept, deployed_accept), 12 Dec (Paul's priority 8)

Successor of #438 (`54d7ff34`). Nothing ran on staging. Both clean-ups keep their earlier guarantees (positive
ownership, check and delete in one transaction, interruption leaves nothing half-removed); this review adds two things.

## 1. Cascade parents are locked before the check

Read from the catalogue at 0135 (int) and at the 0.9.0 final stage (s8): every foreign key that points at a table the
clean-ups delete from, with its delete action.

| Parent deleted | Children the database deletes by CASCADE | Locked before (old) | Locked now |
|---|---|---|---|
| clubs | availability_rules, availability_exceptions, club_favourites, club_media, club_staff, coach_clubs, courts, price_rules, staff_book_requests; at s8 also club_weekly_hours, club_date_hours | yes | yes |
| courts | blocks, price_rules (both also reference the club) | **no** | yes |
| bookings | notifications, notice_outbox, staff_book_requests; at s8 also booking_changes, booking_desk_events, booking_notes, booking_proposals | **no** | yes |
| payments | none (fee_charges and payment_attempts: NO ACTION → a loud failure, never a silent deletion) | **no** | yes |
| profiles / auth.users | 24 per-account tables (push, photos, prefs, levels, messages, players, notifications, …) | yes | yes |
| matches | match_players, match_messages, match_hidden, conversation_reads, conversation_heads, notifications | yes | yes |
| match_messages | reports.message_id SET NULL | **no** | yes |
| reports | photo_evidence (CASCADE), moderation_log.report_id SET NULL | **no** | yes |

Why it matters: a child insert takes a key-share lock on its parent row. With the parent locked FOR UPDATE, the insert
waits, and after the clean-up commits its parent is gone and it fails. Before, a real person's notification about a
test booking (bookings were not locked; the person's own profile is not a test row) could be added between the check
and the deletion and then removed by the cascade.

Proof (`web_accept_fixtures_local.mjs`, 41/41 at 0135 and at s8):
- **F11a** with the clean-up's locks held, that notification cannot be added (it waits; lock timeout in the test);
- **F11b** control: with the earlier lock list (no booking lock) the same insert succeeds at once;
- **F11d** a desk request at a test club made by a real person (staff_book_requests cascades from clubs and bookings)
  now stops the clean-up, named.

deployed_accept locks its bookings, payments, games and messages the same way (12/12 at 0135 and at s8; its control
still fails D1 without the real-person check).

At s8, the clubs' NO ACTION children (club_access_log, club_ledger, cash_sessions, club_invitations, transfers,
removal requests, desk events, notes, proposals, block series) make a test club that has any of them **refuse** to be
deleted: the whole clean-up rolls back and says so. That is the safe failure (nothing of a real person is ever removed
by it); it needs the 0.9.0 web_accept to extend its selection if its journeys start writing those rows.

## 2. Records without foreign-key protection are reported

37 uuid columns at 0135, 75 at s8, hold an account, club, booking, game or court id **without** a foreign key (audit
trails, outboxes, tokens, storage owners: e.g. `apple_tokens.profile_id`, `push_outbox.profile_id`,
`notice_outbox.match_id`, `storage.objects.owner`, `club_access_log.subject`, `club_ledger.recorded_by`). Nothing
cascades into them. After each clean-up, web_accept now lists every such row still naming a removed id, read from the
catalogue (never a hand-kept list), and prints it. It deletes none of them: removing audit and outbox rows is a
separate decision. **F11c** plants one (`apple_tokens` of a test account) and checks it is named and kept.

Proposal (not done): after a staging run, Paul reads the list; if it only ever names outbox and token rows of test
accounts, the clean-up may delete those two kinds by id in the same transaction (a reviewed change).

## 3. Commands

    PSQL="sudo -u postgres psql" TEMPLATE=<db> node supabase/tests/web_accept_fixtures_local.mjs
    PSQL="sudo -u postgres psql" TEMPLATE=<db> node supabase/tests/deployed_accept_cleanup_local.mjs
    PSQL="sudo -u postgres psql" bash supabase/tests/accept_cleanup_local.sh        (CI: courtbook_test at 0135)

`<db>`: a local 0135 build with the seed, and the 0.9.0 s8 reference build (`build.sh club090_ref` with FIXTURE=0,
DRAFT_0144=1).

## 4. Review of #440 (12 Dec, later): reconciliation, catalogue check, independent proof

**Findings fixed**
- deployed_accept's `REAL_ROWS` lacked protections web_accept had: coaching links, desk requests, reports by or handled
  by a real person, a real person's game attached to the run's booking. Added, each with a negative control (D1).
- Both scripts compared `coach_clubs.coach_id` (a `coaches.id`) with account ids. Corrected to the coach's account.
- Neither script considered rows the database would **modify**: `ON DELETE SET NULL` children (a real person's credit
  entry, report or payment that names a test account) were changed silently.

**Catalogue check (`supabase/tests/lib/cleanup_collateral.sql`), shared by both clean-ups, inside their transaction
after the locks and before any deletion.** From the rows each clean-up deletes explicitly:
1. the full `ON DELETE CASCADE` closure, to a fixed point (the catalogue has cascades three levels deep:
   profiles → coaches → coach_clubs and availability; profiles → push_devices → push_token_challenges → push_outbox);
2. every row kept but changed by `SET NULL` / `SET DEFAULT`;
3. each removed or modified row must name only test accounts and clubs (every foreign key to profiles, auth.users or
   clubs). Anything else refuses the clean-up, named by table and count. `NO ACTION` references are not followed: such
   a row makes the deletion itself fail (all or nothing).
Hand-written checks stay as readable first-line reasons; the catalogue check is what makes the list complete.

**Independent proof (`lib/cleanup_diff.mjs`, local rehearsals):** every row of every table in public, auth and storage
copied before and after a clean-up; no row removed, changed or added names a real account or club (F12, D6). The proof
has its own control (F12b: a real person's row changed between the copies is named).

**Rows without foreign keys** are still reported, never deleted. The scan runs right after the commit and again after
a settle time (`ORPHAN_SETTLE_MS`, 15 s); what appeared in between is reported as such (F11f).

| Rehearsal | 0135 (seeded) | 0.9.0 s8 |
|---|---|---|
| web_accept_fixtures_local | 45/45 | 45/45 |
| deployed_accept_cleanup_local | 18/18 | 18/18 |

Controls: `CONTROL=nocollateral` (the catalogue check answers nothing) → F11e and D5 fail; `CONTROL=nocheck` → D1
fails; F11b (old lock list) lets the real row in; F12b.
