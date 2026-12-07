# Review findings register (7 Dec, final for this campaign)

Status values:
- **fixed**: a defect, corrected, with a test that fails without the fix.
- **shown**: no defect; the claim is proved by an executed test.
- **residual**: accepted limit, recorded for Paul.

| # | Finding (source) | Status | Where | Evidence |
|---|---|---|---|---|
| F1 | **P0** A player shown $25 could be booked at $40 and told afterwards (ChatGPT on #342, AV-4) | **fixed** | #350, 0130 | `price.sh` Q1–Q19, 54/54; controls (no comparison, no undo) caught; browser `price_acceptance` 11/11 with control |
| F2 | A replayed reservation token whose hold had ended was reported `booked` | **fixed** (`ended`) | #350 | Q19 |
| F3 | Price changes during execution: rule inserts and updates lock the club row; a **rule delete** does not | **shown** (caught by comparing what was recorded) | #350 | Q7a/b, Q7c, Q16a/b |
| F4 | An existing hold could be repriced | **shown**: never; confirmation and attempts use the recorded amounts | #350 | Q17, Q18a–e |
| F5 | HOLD_ENDED_UNCERTAIN: can the player retry, rebook or be charged twice; is it reconciled? | **shown**: the same payment cannot be retried; rebooking is allowed; a late success is recorded once and owed back; the first booking is never revived | #338 | simulator S25–S29 (83 checks; finance check and provider ledger after each) |
| F6 | `/pay` offered "You can try again" after the hold had ended (the server refuses `hold_expired`) | **fixed** | #338 | `attemptNotice.test.ts` |
| F7 | Late charges are found without a callback only through reconciliation of the provider report | **residual**: an operations dependency | §10 W3 | S27 |
| F8 | Confirmations: notice, outbox and diagnostic record failing together could reach the booking transaction | **shown**: no; also for payment confirmation and staff cancellation | #352 | `c0123` C16–C16d, V4 |
| F9 | `WHEN OTHERS` does not catch `query_canceled` | **shown** impossible at commit: PostgreSQL disarms `statement_timeout` before COMMIT | #352 | C17 |
| F10 | `register_push_device`: any account holding another phone's token could delete its registration | **fixed** (folded into 0124) | #352, int | `push.sh` R12–R12h; control `tokendelete` caught |
| F11 | After F10, a stolen token still lets the claimant's notices reach the owner's phone until the owner's next heartbeat | **residual** | §10 D4 | R12e |
| F12 | Walk-in digest joined with `|`: a separator inside a name or phone could merge two requests | **fixed** (JSON array) | #325 | S1, S2 |
| F13 | Walk-in Discard could lead to a duplicate when a request landed late | **fixed** (`desk_withdraw_request` under the request lock) | #325 | D1–D4; browser J12, J13 |
| F14 | Walk-in storage kept guest name and phone per club, visible to the next staff account on a shared browser | **fixed** (per account; other accounts' lists purged; details stored once) | #325 | vitest; browser J11 |
| F15 | Cutoff described as "a later change can only help" (false for lower-then-raise) | **fixed** wording; rule unchanged | #328 | `cutoff_snapshot` L4c, L4d |
| F16 | App shows the club's current cutoff, not `least(recorded, current)` | **residual**: safe (never more generous) but inexact; Aux asked to show `min()` | #345 comment | — |
| F17 | Availability keyset paging repeats or skips a club renamed or moved while the list is read (the cursor club included) | **fixed** (frozen listing: `club_day_order` + `club_day_summary_for`) | #339 | integration B4f–B4k; B4h demonstrates the defect; vitest |
| F18 | `rollback/0125_down.sql` left `m1_admin_support` and `admin_support_access` while claiming to restore 0122 | **fixed** | #352, int | `sequence.sh` 0125 R2 |
| F19 | 0128 and 0129 had no undo | **fixed** (`0128_down.sql`, `0129_down.sql`; `club_day_slots` restored exactly) | int | `sequence.sh` R2 |
| F20 | A website deployed before its migrations could book without protection | **shown**: fails closed for 0128 and 0130 (legacy flags only by deliberate setting); 0129 falls back (reads only); 0127 must precede | #325, #350, #339 | unit tests; stage-compat |
| F22 | The app booked through `hold_slot` / `book_at_desk` (the price defect, natively) | **fixed by Aux** in #354: `reserve_quoted` with the quote unchanged, `price_changed` and `ended` handled | #354 | mobile stage-compat on the integrated database: 0 missing, 0 refused |
| F21 | The authorization fuzz flagged three self-write functions (`accept_photo_rules`, `remove_player_photo`, `set_push_preferences`) that change only the caller's own row | see §9 evidence | int | `authz_fuzz` |
