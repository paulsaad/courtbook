# MatchSlot 0.9.0 — Campaign IV privacy package (WS1–WS4, WS6, WS21 inputs)

Draft, branch `club/090-campaign4`. Nothing here is applied anywhere. Engineering facts only; the legal questions are
listed separately at the end (WS20/WS21: Paul and counsel decide those).

## WS1 — who a walk-in removal applies to

**Rule.** A removal applies only to the bookings the member ticks, one by one. A name or phone number never decides who
someone is. Round 2 (`914ff1b5`) widened a removal to every booking with the same name and phone; that behaviour is
removed.

**Signature.** `club_remove_guest_details(p_club uuid, p_bookings uuid[], p_reason text, p_request uuid)`.

| Case | Result | Test |
|---|---|---|
| same name, no phone, two different people | only the ticked booking changes | privacy.sh I1 |
| same name, different numbers | only the ticked booking | I2 |
| a shared family phone | only the ticked booking; the relative's stays | I3 |
| typo in the name or number | irrelevant: selection is by booking | I4 |
| Arabic-Indic and Latin digits | irrelevant: selection is by booking | I5 |
| a changed number (old and new bookings) | both, but only if both are ticked | I6 |
| several bookings of one person | 1–200 ticked; duplicates refused (`bad_selection`) | I7, G-checks |
| another club's booking among the ticked | the whole request is refused (`not_found`); nothing changes | I9 |
| an account holder's booking (app, or with `player_id`) | refused (`use_account_deletion`): the account-closure path applies | I8 |
| already removed | refused (`already_removed`); nothing changes | I10 |
| still ahead, or money still open | refused (`has_upcoming_bookings`, `money_open`) | G-checks |

- **Control `byname`** (the round-2 widening restored) fails I1, I8, I10 and G8.
- **Reason.** One of five codes: `asked_at_desk`, `asked_by_phone`, `asked_by_email`, `asked_through_matchslot`,
  `legal_request`. Free text is not accepted.
- **Reference.** The database generates `RR-YYYYMMDD-<id>`. The member types nothing that is stored.

## WS2 — concurrency

`privacy_races.sh`: 19 checks. Each pair runs in two real sessions, in both orders. The second session is proven to be
waiting on a lock before the first commits.

| | first | second | outcome |
|---|---|---|---|
| W1 | removal / demotion | demotion / removal | the removal stands / the removal is refused `forbidden`; nothing removed |
| W2 | removal / membership removal | the other | the same |
| W3 | removal / ownership transfer | the other | recorded with the rank held at the moment it ran |
| W4 | removal + new walk-in with the same name | — | the new booking is untouched |
| W5 | note / removal | the other | the note is erased / the note is refused `customer_removed` |
| W6 | payment / removal | the other | the removal succeeds once nothing is owed / the removal is refused `money_open` |
| W7 | free-text correction / removal | the other | the text is erased / the correction is refused `reason_not_allowed_after_removal` |
| W8 | cancellation / removal | the other | the removal succeeds once nothing is ahead / the removal is refused and the details are kept |
| W9 | move / removal | — | refused (still ahead) |
| W10 | the same request id twice | — | the second replays the first; one request is recorded |
| W11 | two request ids, same booking | — | the second gets `already_removed` |

- **How authorization holds.** `club_member_can` reads the membership row `FOR SHARE`, so it stays valid until commit.
- **Control `nolock`.** With rank read without the share lock, W1a, W1b, W2a, W2b, W3a and W3b fail.
- **Account closure** is not a race here: a closed account's booking is never a guest booking (I8).

## WS3 — where identifying text can be written

| Store | Written by | Can it hold a name? | Control |
|---|---|---|---|
| `bookings.guest_name/phone` | desk | yes, by design | erased on removal |
| `booking_notes.body` | desk | yes | erased on removal; a new note is refused after removal |
| `club_ledger.reason` (corrections, voids, refunds, waivers, adjustments, price changes) | desk / owner | yes | erased on removal; after removal only the reviewed list (`ledger_reason_codes`, trigger); `club_redact_text('ledger_reason')`; website field hints and suggestions say "no customer names" |
| `cash_sessions.difference_note` | desk | yes | `club_redact_text('drawer_note')`; field hint |
| `club_access_log.reason` | functions; admin text on transfers and onboarding | staff names, possibly | `club_redact_text('access_log_reason')`; append-only except this one change |
| `customer_removal_requests` | function | no: reference, code, booking ids | — |
| `blocks.reason`, `club_date_hours.note`, `club_invitations.note` | staff | possibly | editable or deletable by staff (not append-only), so no redaction path is needed; UI warning recommended (open item P-1) |
| monitoring (`src/lib/monitoring.ts`) | website | no | allowlist rebuild: path only, no query, no body, error text withheld unless it is a fixed message |
| website `console.error` | routes | no customer text; codes and ids only | reviewed (grep) |
| database errors (`raise … using detail`) | functions | no: counts, amounts, code lists | reviewed |
| **Vercel request logs** | platform | **yes**: `/staff/<club>/customers?q=<name or phone>` is a GET | **open item P-2**: make the search a POST, or accept it with Vercel's retention. Outside the code; Paul decides. |

`club_redact_text` details:
- only the owner or an admin may call it;
- it sets `'[removed on request]'` and changes nothing else;
- the redaction is logged by kind and id (`text_redacted`), never with the text itself;
- the ledger and access-log immutability triggers allow exactly this change, and only under the transaction-local flag.

Audit is not weakened. Every row, amount, actor and timestamp stays. Only the text becomes the fixed redaction string.
Covered by privacy.sh X1–X3 and L1–L3; the `noflag` and `wide` controls fail.

## WS4 — money on a booking whose customer was removed

- **Corrections, voids, refunds, adjustments, waivers, price changes.** All are still allowed (money is never blocked).
  The reason must come from the reviewed list. Covered by F1–F5.
- **Concurrency.** Money writes lock the booking `FOR UPDATE`. The ledger trigger reads the booking `FOR SHARE`, so a
  removal running at the same moment is waited for and then seen (W6, W7).
- **Reports, CSV, drawer reconciliation, day totals.** Unchanged by a removal, because amounts are never touched
  (privacy.sh R1–R3). They show "Removed customer" in place of the name. No path restores the old name: it is not
  stored anywhere after the update.
- **Traceability.** The booking id, ledger ids, reversal links (`voids_id`), drawer (`session_id`), request ids and the
  removal request's booking list all stay.

## WS6 — fixture retirement with populated reasons

**Defect.** `914ff1b5`'s `retire.sql` compared the whole ledger row, `reason` included. The account closures inside a
retirement redact reasons on the players' bookings, so any fixture with a populated reason could never retire.
Reproduced: G3 fails on the old file.

**Fix.** The comparison now works as follows:
- the ledger is compared without `reason`: id, club, booking, kind, method, amount, currency, recorder, time, drawer,
  reversal link and request id must be byte-identical, and so must the row count, total and links;
- every reason that changed must now be `'[removed on request]'`, and only on a booking whose customer is now removed;
- drawers are compared byte-for-byte;
- earlier access-log rows are compared byte-for-byte.

**Evidence.** dfx090.sh G3a–G3f:
- generation 2 is used with 5 free-text reasons and a drawer note;
- exactly the 4 player-booking reasons are redacted; the walk-in's reason is kept;
- tamper controls: a closure that also redacts the walk-in's reason is refused whole, and so is one that clears the
  drawer note.

**Never un-retired.** A new rule in 0153 (`fixture_retired_permanently`) makes the mark permanent for every caller,
server work included. The existing check keeps a retired club inactive.

## Open items for Paul (policy, not engineering)

- **P-1.** Add a "no customer names" warning to the block reason, closure note and invitation note fields.
  Recommended; small.
- **P-2.** Customer search in the URL appears in Vercel's request logs. Options: POST search (keeps the name out of
  logs, but loses back-button state), or accept it with the platform retention.
- **P-3.** Retention period for `customer_removal_requests` (references and booking ids only). Legal question.
- **P-4.** Whether a removal request needs an identity check beyond the member's confirmation checkbox. Legal or
  operational question.
