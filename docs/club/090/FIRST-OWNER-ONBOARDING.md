# Existing clubs after the roles migration: first-owner onboarding (WS5, 11 Dec; draft 0150; nothing applied anywhere)

## The problem
Draft 0140 makes every existing club member a **manager**, so right after it no club has an owner. What managers and receptionists do keeps working: bookings, walk-ins, check-in, cash, cancellations, hours, closures and inviting receptionists.

What waits for an owner:
- the online-money pages;
- refund settlement, waivers, and voiding other staff's entries;
- financial reports and CSV;
- managing managers;
- the club's access log;
- proposing a co-owner or a transfer.

## The rule
**MatchSlot assigns each club's first owner explicitly, one club at a time, after confirming outside the system who owns
the club.** The database never guesses. A receptionist or manager is never promoted because they happen to be the only member.

| | First-owner assignment | Ownership transfer (or adding a co-owner) |
|---|---|---|
| When | the club has **no** owner | the club **has** an owner |
| Who acts | a MatchSlot admin, with a written reason | the current owner proposes; the person accepts; a MatchSlot admin approves |
| Function | `admin_set_club_owner(club, person, reason)` | `request_ownership_transfer` → `accept_ownership_transfer` → `approve_ownership_transfer` (0140) |
| Person | anyone with an account (need not be a member yet) | must already be a member of the club |
| If the club already has an owner | refused: `owner_exists` | — |
| Same person again | `unchanged` (safe to repeat) | — |
| Audit | `owner_assigned` in the club's access log, with the reason | `transfer_requested`, `transfer_approved` (or refused) |

## Sequence for staging (and later production); nothing here is authorized
1. **Before 0140** (read only): list every club and its members (`club_staff`) and record, per club, who MatchSlot believes owns it and how that was confirmed (contract, phone call, in person). Clubs with no confirmed owner are **left without one**.
2. **Apply 0140–0143 together** in one approved window (website and native club workspaces stay hidden until step 5).
3. **Preflight** (`club_ownership_preflight()`, admin, read only): one row per club with members by role, upcoming bookings, ledger entries, payments, whether contact details exist, and `needs_owner_decision`. It proposes no person.
4. **Assign first owners** for the clubs with a confirmed owner: one call per club, each with its reason. If anything interrupts, **run the preflight again**. An assignment either happened completely or not at all (one transaction), and repeating it answers `unchanged`.
5. **Report** (`club_owner_assignment_report()`, admin, read only): every assignment, its reason, and whether the person is still the owner. Paul signs it off, then the club workspace may be shown.
6. **Clubs left without an owner** (disputed, unconfirmed, no staff) keep booking and reception work. Their owner-only work is done by nobody until an owner is confirmed. MatchSlot support acts only under the emergency rules (`docs/club/ROLES-AND-EMERGENCY-9DEC.md`).

## Cases tested (`supabase/tests/club090/first_owner.sh`, 29 checks; controls `oldassign`, `nolock`)

| Case | What the test shows |
|---|---|
| No staff | needs a decision (P2); an owner who is not yet a member can be assigned (A8) |
| One member | needs a decision; the member is **not** assumed to be the owner (P3) |
| Several members, bookings and money | counted (P4); naming one manager promotes exactly that person, the others keep their roles (A6) |
| Identified future owner | assigned though not a member (A2); the existing receptionist stays receptionist (A3) |
| Disputed / unconfirmed | left without an owner. Desk work continues (O1, O2); owner-only work is refused to managers (O3); members can still be removed (O4); nobody can promote themselves (O5) |
| Active bookings / payment records | a walk-in and a cash payment at an ownerless club (O1) |
| Incomplete contact | flagged (P5) |
| Unpublished / still onboarding | listed as inactive, not counted as needing a decision yet (P6); can be given its owner before publication (A10) |
| Interrupted onboarding | a rolled-back assignment leaves no owner and no log row (A7); resuming assigns once (A8); a repeat answers `unchanged` (A4) |
| Accidental duplicate | a second, different first owner is refused (A5); two admins at the same moment: the second waits for the first and is refused, leaving exactly one owner (A9, deterministic) |
| Closing account | cannot be made owner (A11) |
| Second owner | only through the transfer path (T1) |
| Audit | report and access log (R1–R4) |

Negative controls:
- `oldassign` (0140's behaviour, a second owner silently added) fails A5 and A9.
- `nolock` (no lock on the club's members) fails A9.

## Open product decisions (not decided here)
- **OD-1.** Who may confirm ownership for MatchSlot (Paul only, or any MatchSlot admin), and what evidence is enough.
- **OD-2.** Whether a club may go live without an owner. Proposed: **no for new clubs**. For existing clubs, they keep running until their owner is confirmed.
- **OD-3.** Whether an ownerless club's money pages should be visible to MatchSlot support in the meantime. Today they are visible only to the owner.
