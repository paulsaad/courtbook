# Club onboarding (B10, 8 Dec)

**Goal:** a club owner goes from "interested" to "players can book" without knowing what Supabase, GitHub or a migration is.

**Today:**
- A MatchSlot admin creates the club (`/admin/clubs`, `NewClubForm.tsx`).
- Staff fill in settings.
- A readiness checklist (`club_readiness`, 0081) shows what is missing before publication (`clubs_publish_guard`).

## Flow (proposed): ten short screens, each saved on its own, any order after the first

| # | Step | Self-service? | What the owner sees | Database (existing unless marked) |
|---|---|---|---|---|
| 1 | Club information | **MatchSlot admin creates the club** for the pilot, then invites the owner **[POLICY: proposed]** | name, contact phone, description | `clubs`; invitation (C2, new) |
| 2 | Location | self | map pin, town, arrival notes | `set_club_venue` |
| 3 | Sports | self | tick the sports offered | courts carry the sport |
| 4 | Courts | self | add courts: name, sport, surface, indoor/outdoor | `courts` (RPC after C1) |
| 5 | Facilities | self | 7 ticks (parking, showers, …) | 0056 |
| 6 | Opening hours | self | one time pair today; per-weekday hours are **new** | `update_club_settings`; weekday hours **new** |
| 7 | Prices | self | quick set-up "one price for all hours" or bands by day and time | `set_club_base_prices`, `price_rules` |
| 8 | Booking rules | self | slot length, min/max length, how far ahead, cancellation cutoff | `update_club_settings` |
| 9 | Staff | self (owner, managers) | invite by phone or e-mail; confirm the person | C2 (new) |
| 10 | Payment preference | **admin** | "Players pay at the club" (pilot); online only after Paul's commercial decisions | `set_club_payment_mode` (admin) |
| — | Public profile preview | self | the page exactly as players will see it | `/club/[slug]` |
| — | Publication readiness | **admin publishes** for the pilot **[POLICY: proposed]** | the checklist with each missing item linked to its step | `club_readiness`, `clubs_publish_guard` |

## First pilot club: onboarding checklist (Paul and Main, about 2 hours with the owner)

1. **Before the visit**
   - the interview (`11-INTERVIEW.md`) is done;
   - RM0 is decided;
   - the club's name, address and phone are confirmed.
2. **Admin creates the club**, still unpublished. The admin invites the owner, and confirms the owner's account on the spot.
3. **With the owner, on the owner's phone:**
   - location;
   - courts (count and name them as the club does);
   - sports;
   - facilities;
   - hours;
   - prices: check two real examples ("Saturday 19:00, padel, 90 min = ?");
   - booking rules;
   - cutoff.
4. **Staff:**
   - invite each receptionist, and confirm each;
   - each receptionist signs in on the desk computer;
   - each books and cancels a test walk-in on a test court, then the test court is deactivated.
5. **Payment mode** "at the club" (admin). Fee 0 (free pilot).
6. **Preview the public page with the owner.** The admin publishes.
7. **First week:**
   - Main reads the desk's refusals and errors daily (Sentry codes only);
   - Paul calls the desk on day 2 and day 6.
8. **Exit criteria:**
   - a week of real bookings with no desk workaround outside MatchSlot;
   - the owner reads the daily close;
   - no unexplained difference between the desk's paper or cash and MatchSlot (if RM0 = yes).
