# Decisions for Paul (0.9.0 club platform, 11 Dec)

Only business and operating decisions are listed here; engineering choices are left out. None blocks development. Each one marked **blocks activation** must be decided before that feature is switched on for a real club.

Already decided by Paul (10 Dec) and **not reopened** here:
- the four approved features;
- late-arrival registration within the same Beirut day;
- hours and recurring closures managed by managers and owners on both mobile and website.

| # | Question | Why it matters | Recommended | Main alternative | Booking / money / security effect | Blocks |
|---|---|---|---|---|---|---|
| D-R1 | Three club roles: owner, manager, receptionist? | Decides who sees money and who manages staff | **Yes**, as in `PERMISSIONS.md` | Two roles (owner, staff), today's 0.8.0 behaviour | Money pages and refunds become owner-only; managers keep the desk and settings | activation |
| OD-1 | Who confirms a club's owner for MatchSlot, and on what evidence? | 0140 leaves every club without an owner; owner-only work waits | **Paul only**, with a written reason per club (contract, call, in person) | Any MatchSlot admin | Security: ownership is the highest club right | activation |
| OD-2 | May a club go live without an owner? | Ownerless clubs cannot settle refunds or see money reports | **New clubs: no. Existing clubs keep running until confirmed** | Allow it indefinitely | Refunds wait while there is no owner | activation of new clubs |
| OD-3 | While a club has no owner, may MatchSlot support see its money pages? | Someone may need to answer a club's money question | **No** (only the emergency rules) | Read-only support access, logged | Privacy of club finances | no |
| D-A1 | May a MatchSlot admin change club settings (audited), or only read? | Support versus separation of duties | **Read-only by default** (`club090.admin_club_changes = refused`; reviewer's recommendation) | Allowed with audit (the draft's current value) | Security | activation |
| D-P1 | Do receptionists see customers' phone numbers? | They call no-shows | **Yes**, for the club's own customers only | Managers and owners only | Privacy | activation |
| D-M1 | How far back do managers see money? | Owners see 93 days | **Full 93 days** (reviewer) | Today and yesterday only (draft value 2) | Financial visibility | activation |
| D-H2 | An hours change or closure that leaves future bookings outside the hours | Bookings must never silently disappear | **Allowed only after the manager confirms the exact number shown**; the bookings stay and are listed | Refuse such changes | Booking: grandfathered bookings stay | activation |
| D-N1 | How long may a no-show be undone? | Late players, wrong taps | **24 h**, any desk role | Managers only | — | activation |
| D-SH1 | Shortening when more was collected than the new price | Avoids refunds no one approved | **Refuse the shortening** (`collected_exceeds_new_price`); the owner refunds first, then shortens | Shorten and record a credit to refund later | Money: never an automatic refund | shortening |
| D-RS2 | Does a reschedule proposal hold the proposed time? | Fairness to other players vs certainty for this one | **No hold**: anyone may book it meanwhile; the player's acceptance then fails `slot_taken` and the original booking stays | Hold it for the proposal's life | Booking availability | rescheduling |
| D-RS1/RS3 | How long a proposal lives; what if prices change | — | 24 h (10 min to 72 h), never past the original start; **a price change fails the acceptance**, and the desk proposes again | Keep the proposal's price | Money: never a higher price without acceptance | rescheduling |
| D-RS4 | Telling the player about a proposal | Push is off | **In-app notice now; push later**, with the push release | Email or SMS | — | rescheduling |
| D-BN1 | How long private desk notes are kept | Notes can hold personal details | **Text erased 400 days after the booking ends**; who and when kept. Staff told: no health, payment or ID details in notes | Shorter (90 days) | Privacy | notes |
| D-SC1 | After a per-staff daily close, may anything be corrected or reopened? | A closed drawer must not quietly change | **No reopening.** Corrections go into the next drawer and are labelled as such; the owner sees both | Owner may reopen, audited | Money: closed totals never change | staff close |

**No contradictions found** between these and the decisions recorded earlier (`DECISIONS.md`, `ROLES-AND-EMERGENCY-9DEC.md`).

One wording to note: D-H3 (who sets hours) was decided by Paul on 10 Dec as "managers and owners". That matches the draft.
