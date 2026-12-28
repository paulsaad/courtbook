# Storage format 2 — migration and rollback contract for runtime 0.10.0 (Aux, 29 Dec; PROPOSAL, not released)

Branch `aux/129-bound-local-signout`. Main accepted the code for the next native release only (#517 8164558280).
The current release stays 0.9.0; `config/releaseRuntime.js` `checkStorageRuntime` and `release/requirements.json`
`storageFormat {version 2, minRuntime 0.10.0}` refuse any 0.9.0 build or update carrying this code (13 guard tests are
red on this branch by design, and must stay so until the runtime is 0.10.0).

## What changes on the phone
- Every value in the secure store (the sign-in session, booking-recovery and payment records) is written as
  generations with ONE commit marker `K__h` `{v:1,s,n,l,f}`; slots `K__a*`/`K__b*`; the earlier layout `K__n`+`K__0…`
  is still written, first and as its own commit, so an older reader never combines old and new chunks.
- Each key's operations run one at a time with an 8 s limit; a timed-out operation is cut off (no later write/delete).
- Strict reads (`getItemChecked`) throw `DamagedValue`; a damaged session reads as signed out, a damaged recovery record
  as unknown (never as "nothing stored"); `removeIfOwner` gives `failed` on damage.

## Upgrade (0.9.0 → 0.10.0 binary)
The first 0.10.0 read accepts the earlier layout (no marker) unchanged; the first write after it adds the marker and a
generation. Nothing is converted in bulk; a phone that never writes again keeps working on the earlier layout.

## Rollback
- **OTA rollback inside 0.10.0** (to an earlier 0.10.x update or the built-in 0.10.0 code): every 0.10.x reader is a
  format-2 reader. Safe.
- **Back to a 0.9.0 binary** (reinstall of an older store build, or a store rollback): the 0.9.0 reader reads only
  `K__n`+`K__0…`, which format 2 keeps complete and commits before the new generation; proven by `storageVersions`
  (an interrupted copy write then a downgrade: the older reader sees the previous whole value or none, never a mix;
  booking-recovery records are never lost). A value written ONLY in format 2 after an interrupted copy reads as the
  previous value on 0.9.0.
- **An OTA from 0.9.0 onto a 0.10.0 binary, or the reverse:** impossible by runtime (appVersion policy) and refused by
  the guards above.

## Release rules for 0.10.0
1. New native builds (Android and iOS) at version/runtime 0.10.0, each a separate GO; store submission as usual.
2. `release/requirements.json` `version` 0.10.0 makes the 13 guard tests pass; nothing else changes them.
3. Phone acceptance: sign in, book, background/kill during sign-in, account switch, then reinstall the 0.9.0 build and
   check the session/recovery records (the downgrade case).
4. Payment recovery remains blocked by its own rule (server reconciliation through Main's `my_held_bookings`).
