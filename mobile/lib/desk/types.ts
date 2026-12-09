/**
 * Club workspace (0.9.0, Track B): the shapes the app reads. Every field comes from a database function the website
 * also calls (Main's native contract, docs/club/090/08-NATIVE-CONTRACT.md). The app never computes availability,
 * prices, refunds or totals; it only lays out what the server answered.
 */

/** Rank at one club (Main's 06-ROLES.md, C0). Until C0 exists, every staff member is "receptionist". */
export type Rank = "owner" | "manager" | "receptionist";

/** my_club_memberships() (NEW in Main's contract; not yet in the database). */
export type Membership = { club_id: string; slug: string; name: string; rank: Rank; since?: string | null };

export type DeskClub = {
  id: string;
  name: string;
  timezone: string;
  open_time: string;    // "08:00:00"
  close_time: string;   // "23:00:00"
  slot_minutes: number;
  min_booking_minutes: number;
  max_booking_minutes: number;
  cancel_cutoff_hours: number;
  payment_mode: string;
};

export type DeskCourt = { id: string; name: string; sport: string };

/** desk_bookings (0125): the club's bookings in a period. Guest contact comes separately (club_booking_contacts). */
export type DeskBooking = {
  id: string;
  court_id: string;
  player_id: string | null;
  guest_name: string | null;
  guest_phone: string | null;
  start_at: string;
  end_at: string;
  status: string;       // confirmed | pending (hold) | cancelled | completed | no_show
  source: string;       // app | web | desk
  price_usd: number | null;
  fee_usd: number | null;
  hold_expires_at: string | null;
  cancelled_at: string | null;
};

/** A court closure (staff_block, 0076) as the calendar reads it. */
export type DeskBlock = { id: string; court_id: string; start_at: string; end_at: string; reason: string | null };

/** club_courts_free_now (0049). */
export type FreeNow = { court_id: string; court_name: string; sport: string; busy: boolean; free_at: string | null };

/** A figure, or "not available" with the server's reason (Main 07-ANALYTICS.md: unavailable is never zero). */
export type Figure<T = number> = { value: T } | { value: null; reason: string };

/** club_dashboard (NEW, Main 07-ANALYTICS.md): every figure server-computed, money in integer cents. */
export type CourtStats = {
  court_id: string;
  name: string;
  sport: string;
  open_h: Figure;            // open court-hours minus blocked hours' source (Σ open time)
  blocked_h: Figure;
  played_h: Figure;          // confirmed/completed and passed; no-shows excluded
  no_show_h: Figure;
  occupancy_pct: Figure;     // played ÷ (open − blocked), server-rounded to 0.1
  revenue_cents: Figure;     // realized: agreed price of played bookings
  per_played_hour_cents: Figure;
};
export type Dashboard = {
  period: { from: string; to: string; label: string };
  bookings: Figure;                    // bookings starting in the period, not cancelled
  cancellations: Figure;
  no_shows: Figure;
  occupancy_pct: Figure;               // all courts
  revenue_cents: Figure;               // realized revenue (earned on the day played, agreed price)
  received_cents: Figure;              // money recorded as received (ledger; null until the club records money, RM0)
  outstanding_cents: Figure;           // played and not yet recorded as received (ledger)
  by_court: CourtStats[];
  by_sport: { sport: string; played_h: number; revenue_cents: number }[];
  by_hour: { hour: number; occupancy_pct: number }[];   // club-local hour, played occupancy
  attention: { kind: "unpaid_played" | "hold_expiring" | "uncertain_walk_in" | "closure_today"; count: number; text: string }[];
};

/** Reception money (PROTOTYPE contract, Main 05-LEDGER.md / RM0): nothing of this exists in the database yet. */
export type Method = "cash" | "card";
export type MoneyEntry = {
  id: string;
  booking_id: string | null;
  method: Method | "online";
  amount_cents: number;
  kind: "payment" | "refund" | "void";
  at: string;
  by_name: string;
};
export type DaySummary = { day: string; cash_cents: number; card_cents: number; online_cents: number; refunds_cents: number; entries: MoneyEntry[] };

/** Where a figure or a list came from: the real database, or the labelled synthetic sample. */
export type Origin = "server" | "sample";
