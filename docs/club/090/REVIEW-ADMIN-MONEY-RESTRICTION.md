# Independent review package: a MatchSlot admin cannot record club money (campaign III, WS3)

**Approved direction (Paul, 11 Dec, items 4 and 5):**
- MatchSlot administrative status alone must not permit recording collections, waivers, refunds or other club financial transactions.
- Financial authorization depends on club membership and role.

This package lists exactly what changed, who may do what, and the evidence. Nothing is applied anywhere: these are drafts in `supabase/drafts`, tested on local databases only.

## 1. The defect (found 11 Dec, campaign II, WS23)

- 0140's club gate `club_can(club, min)` lets a platform admin through when the setting `club090.admin_club_changes` is exactly `allowed`. That setting is decision D-A1, and `allowed` is the draft's value.
- 0141's money writes used that gate. With D-A1 at `allowed`, a platform admin could therefore record a waiver at a club where they are not a member. Reproduced in `test.sh`, S3, before the fix.

## 2. Exact changed objects

| Object | Draft | Change | Commit |
|---|---|---|---|
| `club_member_can(p_club uuid, p_min int) returns boolean` | 0140 | **new**. Membership only, with the caller's `club_staff` row held `FOR SHARE` so that a role change waits for running writes. No admin branch. | `9dfe97e4` |
| `require_club_member_rank(p_club uuid, p_min int) returns void` | 0140 | **new**. Raises `not_authenticated` when signed out (`482bc96f`) and `forbidden` when not a member of sufficient rank. | `9dfe97e4`, `482bc96f` |
| `rank_map` (0140's table of 36 gated functions) | 0140 | gains the kind `money`. `mark_refunded` (rank 3) becomes `money`, and is rewritten to `club_member_can`. | `9dfe97e4` |
| `open_cash_session(uuid, bigint)` | 0141 | gate `require_club_member_rank(club, 1)` | `9dfe97e4` |
| `record_reception_payment(uuid, bigint, text, uuid, bigint, int)` | 0141 | gate `require_club_member_rank(club, 1)`, checked again on every call | `9dfe97e4` |
| `void_reception_payment(bigint, text, uuid)` | 0141 | gate `require_club_member_rank(club, 1)`; the void must also be the caller's own entry | `9dfe97e4` |
| `owner_money_entry(uuid, text, bigint, text, text, uuid, uuid)` (refund handed back, waiver, adjustment) | 0141 | gate `require_club_member_rank(club, 3)` (owner) | `9dfe97e4` |
| `close_cash_session(uuid, bigint, text)` | 0141 | gate `require_club_member_rank(club, 1)`; must also be the caller's own drawer | `9dfe97e4` |

**Every function that writes club money**, found by scanning the database (`insert into club_ledger | cash_sessions`), is either listed above or **not client-executable**:
- `record_price_change` (internal);
- `confirm_payment`, `fail_payment`, `claim_payment_session`, `record_attempt_result`, `settle_payment_on_cancel` (service role; online payments are off).

**Not covered by this rule, on purpose:**
- `complete_fee_refund` (admin) refunds **MatchSlot's own online service fee** (0.8.0 `fee_online`), not club money. Online payments are off.
- **Booking changes with a price effect** (shortening, moving, club prices) are club *changes*, governed by D-A1. The recommendation for the pilot is `refused`, which means read-only for admins. Shortening never refunds money automatically (D-SH1).

## 3. Privilege matrix (from `access_matrix.sh`, integrated tree)

Each cell shows whether the caller gets through (Y) or is refused (–). The admin column shows the result with D-A1 at `allowed`. The admin is also re-checked with D-A1 at `refused`, missing and misspelt (`Allowed`): every money write is refused in all four modes.

| Operation | anon | player | other club's staff | receptionist | manager | owner | platform admin (any D-A1) |
|---|---|---|---|---|---|---|---|
| `record_reception_payment` | – | – | – | Y | Y | Y | **–** |
| `open_cash_session` | – | – | – | Y | Y | Y | **–** |
| `owner_money_entry` (waiver) | – | – | – | – | – | Y | **–** |
| `owner_money_entry` (refund) | – | – | – | – | – | Y | **–** |
| `owner_money_entry` (adjustment) | – | – | – | – | – | Y | **–** |
| `club_staff_close` today (member read) | – | – | – | Y | Y | Y | – |
| `club_staff_close` 8 days ago (member read) | – | – | – | – | – | Y | – |
| `club_booking_ledger` (0152 read) | – | – | – | Y | Y | Y | Y (read) |
| non-money change, e.g. `staff_block` (D-A1) | – | – | – | Y | Y | Y | Y only when D-A1 = `allowed`, logged |

`void_reception_payment` and `close_cash_session` act only on the caller's own entry or drawer, so they are not in the generic matrix. They are covered by `test.sh`, `desk_history.sh` H3b, `money_races.sh` and `conservation.sh`.

## 4. Regression evidence

| Check | Where | Result |
|---|---|---|
| An admin cannot record money even with D-A1 `allowed` | `test.sh` S3 | pass. Before the fix the waiver went through. |
| An admin's non-money change still works under D-A1 `allowed`, and is logged | `test.sh` S3b | pass |
| Signed out: `not_authenticated` on money writes, as on every other club write | `test.sh` S3c | pass |
| Every money row, every caller, 4 admin modes | `access_matrix.sh` | 560/560 |
| A malformed setting (`ALLOWED`, `'allowed '`, empty, missing) is treated as read-only | `access_matrix.sh` (modes) | pass |
| No gated function lost its gate | `gate_audit.sh` (regex includes the member gates) | 4/4 |
| Revoking a role during money writes | `perm_races.sh` | 20/20 |
| Money conservation, with a defect planted on every run | `conservation.sh`, `money_races.sh`, `stress.sh` | pass (see the campaign III matrix) |
| Native contract lists the money writes' errors exactly | `native_contract.py check` | pass (74 operations) |

## 5. What a reviewer should try to break

1. Find any client-executable function that inserts into `club_ledger` or `cash_sessions` and does not call `require_club_member_rank` (the query in §2).
2. Call a money write as a platform admin who is **also** a club member. The member rank applies, as for anyone; the admin status adds nothing.
3. Remove or demote a member while their payment is running. The `FOR SHARE` on the membership row makes the change wait; the next write is refused (`perm_races.sh`).
4. Set `club090.admin_club_changes` to unusual values. Only the exact `allowed` opens non-money changes; money is never opened.
