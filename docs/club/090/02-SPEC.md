# MatchSlot 0.9.0: proposed club experience specification (B2, B11; 8 Dec)

Status: **proposal for Paul.** Every product policy is marked **[POLICY: proposed]**. Nothing here is decided until Paul
says so, preferably after the pilot-club interview (`11-INTERVIEW.md`).

Design target: a busy club in North Lebanon.
- At 18:00, two people at the desk, phones ringing, walk-ins at the counter.
- Cash in a drawer, some cards, a few transfers (Whish, OMT, bank), unreliable internet.
- An owner who looks at the business at night on a phone.

## 1. Roles

| | Owner | Manager | Receptionist |
|---|---|---|---|
| Who | the club's proprietor, one per club (**[POLICY: proposed]** exactly one, transferable) | runs the club day to day | at the desk, in shifts |
| Main device | phone (evenings), laptop (month end) | laptop at the desk, phone | desk computer or tablet; own phone as backup |
| Main question | "How is the business doing, and is the money right?" | "Is the club set up right and is the team doing it right?" | "Who is on which court now and next, and who still owes?" |

### 1.1 Receptionist: daily tasks

| Task | Frequency | Time-sensitive | Money-sensitive | Needs confirmation |
|---|---|---|---|---|
| See the day at a glance: courts now, next arrivals, free courts | constantly | yes | — | — |
| Book a walk-in or phone booking | 10–40 a day | yes (player at the counter) | price shown | no (one tap to save, undo by cancel) |
| Find a customer's booking ("I booked for Thursday") | several an hour at peak | yes | — | — |
| Check a player in / mark no-show | each booking | yes | no-show may keep money owed | no-show: yes |
| Take payment: cash, card, transfer, part payment | each desk-paid booking | yes | **yes** | amount shown before save; void within 24 h needs a reason |
| Move a booking (court or time) | a few a day | yes | price difference | yes, when the price changes |
| Cancel at the club's initiative | a few a week | — | refund due | yes, with a reason |
| Block a court briefly (maintenance, coaching) | daily | — | — | no |
| Close the drawer at the end of a shift | per shift | yes | **yes** | yes, with the counted amount |

**At a glance, always:**
- the clock and the club day;
- free courts right now, and until when;
- arrivals in the next 60 minutes;
- unpaid amounts for today;
- held online bookings (a player is paying);
- connection state ("Live" / "Updated 2 min ago, retrying").

### 1.2 Manager: adds to the receptionist's tasks

- **Configuration:** courts, prices, opening hours, booking rules, blocks and closures (including recurring ones), facilities, photos, public profile.
- **Team:** invite and remove receptionists (**[POLICY: proposed]** managers manage receptionists, never owners or other managers).
- **Corrections:** void a receptionist's entry after 24 h **[POLICY: proposed: owner only, RM5]**. Approve waivers for no-shows **[POLICY: proposed]**.
- **Reports:** today and yesterday's daily close **[POLICY: proposed, prototype F14c]**.

### 1.3 Owner: adds to the manager's tasks

- **Dashboard:**
  - bookings made, courts played, money received, still to collect, refunds, payouts, each kept separate;
  - occupancy by court, by hour and by sport;
  - trends.
- **Money:** owner corrections (adjustments with a reason), refunds handed back, any period's reports, CSV/PDF export.
- **Team:** add or remove managers; transfer ownership (two-step, ARCHITECTURE §F).
- **Payment preferences:** pay at the club (the pilot), and later online, after Paul's commercial decisions.

## 2. Interfaces (website first; native club mode in `08-NATIVE-CONTRACT.md`)

| Screen | Receptionist | Manager | Owner | Desktop | Phone |
|---|---|---|---|---|---|
| **Today** (calendar + right-now panel) | ✓ | ✓ | ✓ | courts as columns, 30-min rows, side panel | one court strip at a time, swipe; "Now" list first |
| **Week** | ✓ | ✓ | ✓ | all courts, occupancy only (no names) | per court |
| **Find** (global search) | ✓ | ✓ | ✓ | top bar, any day | top of Today |
| **Booking sheet** (move, cancel, no-show, pay) | ✓ | ✓ | ✓ | side panel | bottom sheet |
| **Drawer** (open, count, close) | ✓ | ✓ | ✓ | — | — |
| **Settings** (courts, prices, hours, rules, profile) | read | ✓ | ✓ | full | full, one section per screen |
| **Team** | — | receptionists | all | | |
| **Dashboard** | — | today | ✓ | `prototypes/owner-dashboard.html` | same, stacked |
| **Reports** | — | today and yesterday | ✓ | | |

## 3. Confirmation and error recovery rules

**Confirmation.**
- Ask for confirmation only where a mistake costs money or a customer:
  - cancelling at the club's initiative;
  - a move that changes the price;
  - a no-show;
  - a void;
  - closing the drawer with a difference;
  - removing staff.
- Never confirm a walk-in save or a block: both are undone with one action.

**Error recovery (existing patterns kept).**
- **The database decides; the screen follows.**
  - `slot_taken` → "Court 2 was just booked by someone else. Here are the nearest free courts." This keeps what the receptionist typed.
  - A lost answer is settled by request id (walk-ins 0128; the same for payments).
  - Never "Something went wrong, try again", which would double-book or double-charge.

**Offline.**
- The calendar stays readable with "Updated HH:MM, not live".
- Writes are refused while offline, with a clear message.
- No offline queue for bookings or money **[POLICY: proposed]**. An offline queue would let two desks sell the same court.

## 4. Permissions (summary; object-level matrix in `06-ROLES.md`)

- Every right is per club. Being staff at club A gives nothing at club B.
- Money actions are recorded with the staff account that did them. Nothing is deleted; corrections are new entries.
- **[POLICY: proposed]** Receptionists record money but never hand back refunds (RM8). Managers do not see the money dashboard beyond today and yesterday.

## 5. Visual and usability standards (B11)

- **Brand:** the approved MatchSlot artwork only (`MatchSlot_Approved_Brand_Complete`, 3 Dec, V3 lineage), never redrawn or re-lettered. The prototypes place "Website logo A" (`06_Website/MatchSlot_Website_A.png`) on its own dark surface (`#002a19`, sampled from the file). The interface emeralds (`#0b5d43` primary, `#18a374` accent) sit beside it. The logo's red and flame belong to the logo only, so the interface does not use them for decoration.
- **Status colours:**
  - amber means money still to collect;
  - blue means paid online or held;
  - green means paid;
  - hatched grey means blocked.

  Red is reserved for destructive actions and negative money. A colour never carries meaning alone: every state also has a word.
- **Typography:**
  - one family (Inter or the system UI), tabular figures for every time and amount;
  - three sizes on working screens: 13 (labels), 15 (body), 22–26 (headline numbers).
- **Hierarchy on Today:**
  1. what is happening now;
  2. what happens next;
  3. what is owed.

  Settings and reports never sit on the working screen.
- **Speed:**
  - common actions in at most two taps from Today: walk-in, find, pay, check in;
  - 44 px targets;
  - keyboard for desktop: `N` new walk-in, `/` find, arrows to move between slots, `Enter` to open, `Esc` to close.
- **Accessibility:**
  - WCAG 2.2 AA contrast;
  - focus visible;
  - every chart has a table or text alternative.
- **Money display:**
  - always the currency;
  - always whole cents, computed in integer cents;
  - booked, played, received, refunded and settled are never summed into one number.
- **Prototype screens** (synthetic data):
  - `prototypes/owner-dashboard-{desktop,tablet,mobile}.png`;
  - `prototypes/reception-day-{desktop,tablet,mobile}.png`.
