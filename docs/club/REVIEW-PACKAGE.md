# Club roles and reception money: architecture review package (campaign WS7)

**For:** Paul and an independent reviewer (ChatGPT).
**Status:** prototypes only, on disposable databases (`proto_club_roles`). **Nothing here is a production migration.** Production work waits for Paul's decisions in §9.

Where the detail lives:
- `docs/club/ARCHITECTURE.md` (roles, #321);
- `docs/club/RECEPTION-AND-MONEY.md` (money, #335).

This page is the map, the evidence, and what changed on 7 Dec.

## 1. How to reproduce everything (local, about 5 minutes)

```
# courtbook_test must be candidate 2: on cand/080-2
PSQL="sudo -u postgres psql" bash supabase/tests/run.sh
bash supabase/prototypes/club_roles/test.sh                 # roles: 130 checks + 23 concurrency checks + controls
bash supabase/prototypes/reception_money/test.sh            # money: 54 checks + 4 concurrency checks + control
bash supabase/prototypes/reception_money/conservation.sh 7  # 600 random operations, C1–C7 checked every 50
CONTROL=before bash supabase/prototypes/reception_money/conservation.sh 7   # the money schema before 7 Dec: must FAIL
```

## 2. Roles and permissions: every question the review asks, and where it is answered

| Topic | Design | Evidence (prototype tests) |
|---|---|---|
| **Every permission** | Ranks: 1 receptionist, 2 manager, 3 owner; MatchSlot admin separately. Every staff path in the candidate was inventoried: 38 functions, 33 RLS policies and 15 direct table writes. Each is mapped to a minimum rank (ARCHITECTURE §3, §A, matrix §B) | R1–R21 receptionist; M1–M14 and MC1–MC4 manager, own club and another club; O1–O5 owner; P1–P6 player; A1–A2 admin |
| **Invitations** | Created by the inviter, with the token shown once. Accepting needs confirmation by the inviter. Every case: expired, revoked, reused, wrong account, already a member, rank above the inviter's (§5, §E) | I1–I27 |
| **Ownership transfer** | Requested by the owner to an existing member; accepted by the recipient. A stale request is closed as refused. There is always exactly one owner (§F) | T1–T21 |
| **Admin recovery** | `admin_set_club_owner`, with a reason, logged, and not usable by a non-admin | T and L cases; A1–A2 |
| **Revocation** | Re-checked on every call. A revoked member's next call is refused, including a retry of an earlier request | V1–V10; conc.sh (a role removed during an operation: §6.2) |
| **Audit** | `club_access_log`: append-only, with `request_id` and origin. The owner reads it by name; nobody else outside the club can (§G) | L1–L7 |
| **Multi-club isolation** | Every check is per club. Staff of club A have rank 0 at club B | X1–X7, MC1–MC4 |
| **No old path left** | No function except the old helper still calls `is_staff_of` | Z1–Z2 |
| **Concurrency** | The membership row is locked `FOR SHARE` by `club_can`, so a role change waits for operations in flight, and the operation after it sees the change. The known bound is documented (§6.3) | conc.sh: 23 checks. Controls `nolock`, `silent`, `reuse`, `noowner` and `nomin` must each fail |

## 3. Reception money and financial authority

| Topic | Design | Evidence |
|---|---|---|
| **Who may do what with money** | Receptionist: record payments, void their own within 24 h while their drawer is open. Owner: refunds, waivers, adjustments (with reasons), and the report. Manager: the report for today and yesterday only. Admin: read | F-series rights checks in test.sql; club_roles R, M and O cases |
| **One definition of what is owed** | `booking_money(booking)` is used by the desk, the report and the dashboard | C1 (below) |
| **Append-only ledger** | Integer cents. Update and delete are refused by a trigger. A void is its own entry, at most one per payment | test.sql F6; conservation C5 (the update and the delete are both refused) |
| **Retried taps** | `(club, request_id)` is unique; the same request returns the first answer | F1b |
| **Two desks, one booking** | The booking row is locked, so exactly one full payment succeeds. Cash racing an online confirmation is refused | conc.sh M1, M2. Control `nolock` must fail M1 |
| **The cash drawer** | expected = float + net cash in that drawer. Any difference needs a note | F18; conservation C4 |
| **The report** | Five dates: booked, played, received, refunded, settled. Days are Beirut local days | test.sql §13; conservation C3 |

## 4. Ledger conservation: what was added on 7 Dec

`conservation.sql` makes 600 random operations, with a fixed seed. They are made through the prototype's own functions, as the person doing them:
- walk-ins;
- partial and full payments, in cash and by card;
- voids, waivers, adjustments (+ and −), refunds;
- moves to dearer and cheaper times;
- cancellations by the club and by the player;
- no-shows;
- drawers closed, exact and short, then reopened.

About a third of the operations are refused, as they should be (paying more than is owed, refunding more than is due, voiding after the drawer closed, and so on).

After every 50 operations it checks:

| # | Invariant |
|---|---|
| C1 | For each booking, the ledger's sums by kind are exactly what `booking_money` reports |
| C2 | "Outstanding" and "refund due" are never negative, and never both above zero |
| C3 | The report over the whole period equals the ledger: received, refunded, adjusted |
| C4 | Every closed drawer: expected = float + net cash recorded in it |
| C5 | The ledger only grows: earlier rows are unchanged (checksum), there is one row per recorded operation, and updates and deletes are refused |
| C6 | Money the club kept (paid − refunded) never exceeds what is owed after credits, unless the excess is shown as owed back |
| C7 | What is still owed takes into account what was handed back |

**It found two defects in the money prototype (#335 at fb861573). Both are fixed, in the prototype only.**

1. **Outstanding ignored refunds, and refund due ignored credits.**
   - Effect: a booking paid in full, moved to a cheaper time (the owner hands back the difference), then moved back, showed **nothing owed**. The difference was lost.
   - Effect: a booking could show both an amount owed and an amount owed back (C2).
   - **Fix:** one balance. `net = due − (paid − refunded) − waived − adjusted`.
     - Outstanding = max(net, 0).
     - Refund due = max(−net, 0), but never more than the money the club kept. A waiver is not cash to hand back.
2. **A payment could be voided after part of it had been handed back.**
   - Effect: the club then recorded handing back money it no longer recorded receiving.
   - **Fix:** the void is refused with `refunded_ask_owner`. The owner corrects it with an adjustment.

**Evidence.**

| Run | Result |
|---|---|
| Fixed schema, seeds 1, 2, 3, 4, 5, 7, 99, 424242 | All pass C1–C7 |
| `CONTROL=before` (the fb861573 schema), seed 7 | Fails C2 from operation 150 onwards |
| test.sql, fixed schema | 54/54 |
| test.sql, the fb861573 schema | 52/54: the new checks F12d (a refund, then a dearer move, is owed again) and F12e (a payment partly handed back cannot be voided at the desk) fail; the other 52 pass |

## 5. What is not designed yet, or is a bound

- **Moves.** A move records its price difference through a hook (`record_price_change`) that the real move function would call. The production change would edit `move_booking_priced` in a migration.
- **The drawer is per person, not per till.** A club with one shared till and two receptionists would need a till-level session. Paul to decide (RM9).
- **Currency.** USD only (RM1/RM2). Lebanese pounds at the desk would need a currency per entry, and a rate recorded at the time.
- **Online money is MatchSlot's** (payments and `fee_charges`), and it is checked separately (WS1/WS4, #338). The club ledger never records it.

## 6. Decisions for Paul

These are unchanged since 6 Dec. Recommendations are in ARCHITECTURE §8 and §C, and in RECEPTION-AND-MONEY RM0–RM10:
- **D1–D6:** roles and ranks; managers and the report; who invites whom; ownership transfer; admin recovery; audit retention. The proposed retention is 24 months; it is a proposal, not an authorized production policy.
- **RM0–RM10:** partial payments; no overpayment; voids; owner-only refunds, waivers and adjustments; the late-cancellation rule; no-shows; per-person drawers; price changes on moves.
- **Sequence C0–C4** for the production migrations, with the E1–E8 checks at each step.

Nothing is migrated until these are decided.
