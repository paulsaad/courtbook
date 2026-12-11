# 0.9.0 pilot: the product decisions left for Paul (campaign III, WS28)

These are business decisions only; implementation details are not listed. Paul approved six directions on 11 Dec (campaign III, WS3); they are **recorded as decided** and not asked again:
- first owners assigned individually by a MatchSlot admin, with a written reason and an audit record;
- no automatic promotion of existing staff;
- admin status alone records no club money; money depends on club membership and role;
- deleted accounts are not active customers;
- history stays available to authorized users;
- one phone rule shared by the website and the app.

## Must be decided before the pilot (scope freeze, 14 Dec)

| # | Question | Recommended | Main alternative | Why it matters | Blocks the pilot? | Safe to defer? |
|---|---|---|---|---|---|---|
| D-A1 | May a MatchSlot admin change a club's data (hours, prices, courts, bookings), audited, or only read it? | **Only read.** The club changes its own data; Paul acts through the owner. | Allowed, audited (the draft's current value) | Separation of duties. Money is excluded either way. | **Yes**: it is one setting, and it must have a value | No |
| D-R1 | Three roles (owner, manager, receptionist)? | **Yes** | Two roles, as in 0.8.0 | Who sees money and manages staff | **Yes** | No |
| D-P1 | Do receptionists see customers' phone numbers? | **Yes**, for their own club only | Managers and owners only | They call no-shows and late players | **Yes** | No |
| D-M1 | How many days back do managers see money? | **93 days**, the same as owners | Today and yesterday (draft value 2) | Managers run the club day to day | **Yes** (setting) | No |
| OD-2 | May a new club go live without an owner? | **No**. Existing clubs keep running until an owner is assigned. | Allow it | Without an owner, refunds and staff roles wait | **Yes** (the onboarding rule assumes "no") | No |
| OD-3 | While a club has no owner, may MatchSlot support read its money pages? | **No** | Read-only access, logged | Privacy of club finances. Today the money reports admit an admin and `club_staff_close` does not; the decision makes them consistent. | No | Yes, until a real support case |
| D-CU2 | In a customer's history, do receptionists see price, paid and still owed per booking? | **Yes, per booking only** | Managers and owners only | The desk collects what is owed | No (draft value = recommended) | Yes |
| D-N1 | How long may a no-show be undone? | **24 h** | Managers only | Late players, wrong taps | No (draft value = recommended) | Yes |
| D-H2 | An hours change that leaves future bookings outside the new hours | **Allowed only after the exact number is confirmed**; the bookings stay | Refuse such changes | Bookings never disappear silently | No (draft value = recommended) | Yes |
| D-SH1 | Shortening when more was collected than the new price | **Refuse**; the owner refunds first | Shorten and record a credit | No automatic refund | No (draft value = recommended) | Yes |
| D-SC1 | After a per-staff close, reopen? | **No**. Corrections go into the next drawer. | Owner may reopen, audited | Closed totals never change | No (draft value = recommended) | Yes |
| D-BN1 | How long are desk notes kept? | **400 days** after the booking | 90 days | Personal details in notes | No: the erase job is not yet running | Yes, until 400 days after the first note |
| D-RS1–RS4 | Reschedule proposals: no hold; 24 h; a price change fails the acceptance; in-app notice | as recommended | — | Fairness and price safety | No (draft values = recommended) | Yes |
| D-CU1 | Link a walk-in to the player's later account? | **Never automatically** | Merge by phone | A typed phone number is not proof of identity | No | Yes |

**Five answers are needed before scope freeze:** D-A1, D-R1, D-P1, D-M1 and OD-2. Every other decision has a draft value equal to the recommendation; Paul can accept them all in one sentence.

## Explicitly outside the pilot (not decisions now)

- **Online payments.** Off in the code, the build guard, the OTA guard and on the server.
- **Push notifications.** Off on the server (`push_delivery`) and blocked by the build guard.
- **Store text** for club mode (Aux, §B of `docs/native/READINESS-AND-DECISIONS-090.md`).
- **The P-PRIV answer** (Device ID linkage). It matters only when push is enabled.
