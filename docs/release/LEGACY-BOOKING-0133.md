# Legacy booking clients: expand, switch, restrict (0133, switch, 0136)

Status: **draft, local only**. Nothing is applied anywhere remote.

## The hole

0130 made booking at an accepted price possible: `booking_quote` gives the price, then `reserve_quoted` books at exactly that price. But the older functions `hold_slot` and `book_at_desk` stayed callable by any signed-in account. They recompute the price and never check what the player was shown.

So an old app (0.7.x), or any hand-made request, can still book without an accepted quote, after enforcement is meant to be on. Hiding the button in new clients does not close this hole. Measuring how many players still use old clients does not close it either.

## The mechanism

| Step | What it does | Who does it |
|---|---|---|
| **0133 expand** (migration) | Moves the reviewed bodies to `hold_slot_core` and `book_at_desk_core`, which no client role can call. The public `hold_slot` and `book_at_desk` become doors with one rule: open only while `app_settings.legacy_booking = 'allowed'`. A missing row or any other value means closed: `update_required` (fails closed). The migration sets `allowed`, so nothing changes for existing installs. `reserve_quoted` calls the cores, so it works whatever the door says. A trigger refuses `fee_online` on any real (non-demo) club while the door is open (`legacy_booking_open`). | Migration (reviewed workflow step) |
| **Switch** | `update app_settings set value = 'refused' where key = 'legacy_booking'` | Reviewed workflow step with its own phrase. Clients cannot write `app_settings` (L9). |
| **0136 restrict** (staged) | `legacy_booking_allowed()` becomes `false` whatever the setting says. The doors keep their names and signatures, so an old client gets a named refusal, never "function not found". | Migration, only after the switch has run and been accepted. It sits in `supabase/staged/` until the 66 test files that book through the doors have moved to `reserve_quoted`. |

**Flags fail closed.**
- The door opens only on the exact value `allowed`.
- Rolling back 0136 does not reopen it: the setting is gone (L13).
- Commercial online fees for a real club are refused by the database until the door is closed (L3c, M3b). So commercial booking cannot start before enforcement.

**Not affected:**
- staff walk-ins: `staff_book_req`, and `staff_book` behind `NEXT_PUBLIC_DESK_LEGACY_BOOKING`;
- cancellations and hold releases;
- reads of existing bookings.

## Compatibility matrix

| Client | Books with | 0130 only | 0133, door open | Switch on (door closed) | 0136 |
|---|---|---|---|---|---|
| App 0.7.0 / OTA 2 (staging installs) | `hold_slot`, `book_at_desk` | books | books | **`update_required`**: the app shows its generic refusal; existing bookings readable and cancellable | same as switch |
| App 0.8.0 (Aux #354) | `reserve_quoted` | books at the accepted price | books | books | books |
| Website B (#355 successor) | `reserve_quoted`; `hold_slot` only if `NEXT_PUBLIC_UNQUOTED_BOOKING=1` | books | books | books. With the variable set: `update_required`, shown as "This version of MatchSlot can no longer book…". **The variable must be unset.** | same |
| Website before 0130 (`staging-web` today) | `hold_slot`, `book_at_desk` | books | books | **`update_required`** | same |
| Desk (staff) | `staff_book_req` (0128) | walk-ins | walk-ins | walk-ins (L7) | walk-ins |
| A hand-made API call | anything public | unquoted possible | unquoted possible | **refused** (L4) | refused |

## Order (also in the release graph)

1. 0130 (and 0132, 0133) applied.
2. Website B and app 0.8.0 are the supported clients. Their acceptance passes against the door-open database.
3. **Switch** (closes the door), then the acceptance again. The 0.7.x staging installs now see `update_required`. That is expected. Installs are updated through the 0.8.0 build, not by waiting for a usage figure.
4. Real clubs may be set to online fees only now. Before this, the database refuses it.
5. **0136**, once the test suites book through `reserve_quoted`.

## Tests

`supabase/tests/legacy/enforce.sh` (L1–L15). `CONTROL=nodoor` (the door never closes) makes L4, L8, L8b and L10 fail.

| Checks | What they prove |
|---|---|
| L1, L3b | The door open: legacy and quoted booking both work |
| L2 | The same public signatures |
| L3 | The cores and the door's reader are not callable by players, anonymously or with the server key |
| L3c | Online fees refused for real clubs while the door is open |
| L4 | Switch on: refused by name, and nothing created |
| L5 | `reserve_quoted` still books, both modes |
| L6 | Existing bookings readable and cancellable; holds releasable |
| L7 | Walk-ins work |
| L8, L8b | Missing or wrong value: closed |
| L9 | Players cannot open the door |
| L10 | Online fees allowed once the door is closed |
| L11, L12 | 0136 closes the door for good, and quoted booking still works |
| L13 | Rolling back 0136 does not reopen it |
| L14, L15 | 0133's rollback, then 0133 applies again |

Updated for 0133:
- `fee_online_tests.sql` M3b: a direct switch of a real club to online fees is refused;
- the mutation harnesses: the in-force definitions are now 0132 and 0133.
