# 0.9.0 functional scope freeze — proposed register (campaign III, WS29; NOT frozen without Paul's approval)

**Proposed candidate (Main side):**
- `club/090-integrated` at the head recorded in the campaign III report, with drafts 0140–0153 (0144 last).
- The native side is Aux's `club/090-native` head, as Aux records it. It must be re-qualified against this integrated tree (WS30) before anything is frozen.

**Status categories:**
- **complete**: built, with tests passing locally and in CI;
- **unfinished**: essential, not yet usable end to end;
- **integration**: waits for the other side (Main ↔ Aux);
- **review**: waits for an independent review;
- **device**: waits for Paul's physical-device acceptance;
- **deferred**: optional, not in the pilot.

## Club workspace (0.9.0)

| Feature | Database | Website | Native (Aux) | Status |
|---|---|---|---|---|
| Roles, invitations, team, ownership transfer (0140) | yes | team page | yes | complete · review |
| First owner (0150 + 0153 by email) | yes | onboarding panel | — (website-only) | complete · review |
| Club onboarding: states, approval, publication (0153) | yes | admin club page, clubs list, set-up page | — (website-only) | complete · review |
| Desk calendar, walk-in and telephone booking, blocks, hours, closures (0143) | yes | yes | yes | complete · device |
| Arrival and no-show (0143); late arrival (0146) | yes | arrival and no-show yes; late arrival **no** | yes | late arrival on the website: **deferred** (the desk uses the app) |
| Arrival attribution read (0152) | yes | — | to wire | **integration** |
| Customer workspace: search, paging, history (0151) | yes | yes | search yes; phone rule to mirror; history to wire | **integration** |
| Money at the desk: record cash or card, open drawer (0141) | yes | yes | yes | complete · device |
| Close drawer; void own payment (0141) | yes | **added in campaign III** (#429) | yes | complete · review |
| Owner corrections: refund handed back, waiver, adjustment (0141) | yes | **added in campaign III** | **none** | website-only for the pilot (proposed) · review |
| Booking money entries read (0152) | yes | used by the website's entries panel | to wire (void and history UI) | **integration** |
| Private desk notes (0145) | yes | **no** | yes | website: deferred (app only) |
| Per-staff daily close (0147) | yes | **no** | yes | website: deferred (app only) |
| Shortening (0148); rescheduling proposals (0149) | yes | **no** | yes (desk and player) | website: deferred (app only) |
| Overview and reports (0142) | yes | yes | yes | complete; date basis per WS13 is **unfinished** (see the readiness register) |
| CSV export | — | yes (`csvCell` tested) | — | **unfinished**: WS16 qualification not done |

**Proposed website-only administration for the pilot:**
- club onboarding, approval and publication;
- first-owner assignment;
- owner corrections (refunds, waivers, adjustments);
- the admin clubs overview;
- money reports beyond today.

The app's desk covers everything a receptionist does during the day.

## Player side (0.8.0, unchanged in 0.9.0 except where noted)

| Feature | Status |
|---|---|
| Find clubs, availability, booking, cancellation, my bookings | complete (0.8.0 qualified; device B1–B7 done) |
| Accept or decline a reschedule proposal (0149) | complete in the app · device |
| Profile photos, account deletion | complete (0.8.0) |
| Online payments | **deferred** (off: code, guards, server) |
| Push notifications | **deferred** (off: server `push_delivery`, build guard) |

## What must happen before the freeze can be proposed for approval

1. ~~Paul answers the five pilot decisions~~ **done 11 Dec** (`PILOT-DECISIONS-090.md`; acceptance criteria in `SPEC-AND-ACCEPTANCE-DECISIONS-090.md`).
2. Aux wires the 0152 reads and the phone rule. Both sides then re-qualify against the same integrated head (WS30).
3. Independent review:
   - the admin money restriction (`REVIEW-ADMIN-MONEY-RESTRICTION.md`);
   - 0153 onboarding;
   - 0152 reads;
   - the website money corrections.
4. Physical-device acceptance of the club desk on both phones.
