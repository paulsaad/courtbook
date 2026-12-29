/**
 * Club workspace (0.9.0, Track B): the shapes the app reads. Every field comes from a database function the website
 * also calls (Main's native contract, docs/club/090/08-NATIVE-CONTRACT.md). The app never computes availability,
 * prices, refunds or totals; it only lays out what the server answered.
 */

/** Responsibility at one club (Main's draft 0140): owner 3, manager 2, receptionist 1. */
export type Rank = "owner" | "manager" | "receptionist";

/** my_clubs() (draft 0142): the clubs this account works at, read fresh at entry; [] for a player AND for an admin. */
export type Membership = {
  club_id: string; slug: string; name: string;
  rank: Rank;            // the row's `role`
  level: number;         // the row's `rank` (1–3)
  timezone: string; payment_mode: string; published: boolean; is_demo: boolean;
};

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

/** A cancelled booking as desk_cancelled_bookings (0125) returns it: any staff of the club; no phone, no money. */
export type CancelledRow = { id: string; court_id: string; guest_name: string | null; start_at: string; end_at: string; cancelled_at: string | null };

/** club_setup_preview (0138, manager and owner): per day and active court, what players would be offered next. */
export type PreviewRow = { day: string | null; court_id: string | null; court: string | null; free_starts: number; first_start: string | null; first_price: number | null; problem: string | null };

/** A court closure (staff_block, 0076) as the calendar reads it. */
export type DeskBlock = { id: string; court_id: string; start_at: string; end_at: string; reason: string | null };

/** club_courts_free_now (0049). */
export type FreeNow = { court_id: string; court_name: string; sport: string; busy: boolean; free_at: string | null };

/** A figure, or "not available" with the reason (unavailable is never zero). */
export type Figure<T = number> = { value: T } | { value: null; reason: string };

/** club_overview (draft 0142, jsonb v1). Every count and ratio is the server's. */
export type OverviewMoney =
  | { state: "not_permitted" }
  // #435 round 2 (WS3): a day outside the manager/receptionist money window (last 93 club days; the owner sees any day)
  | { state: "outside_money_window" }
  | { state: "not_recorded" }
  | { state: "recorded"; currency: "USD"; cash_cents: number; card_cents: number; outstanding_today_cents: number; refunded_cents: number };
export type Overview = {
  v: 1; club_id: string; name: string; day: string; timezone: string; role: Rank; rank: number; as_of: string;
  today: { confirmed: number; still_to_come: number; walk_ins: number; app: number; being_paid: number; cancelled: number; no_shows: number };
  free_now: number; occupied_now: number; closed_now: number; closures_today: number; courts_active: number;
  is_open_now: boolean; open_time: string | null; close_time: string | null;
  occupancy_today: { booked_min: number; available_min: number; ratio: number | null };
  upcoming_7d: number;
  recent: { event: "booked" | "cancelled"; at: string; start_at: string; court: string; customer: string | null; source: string; status: string; booking_id: string }[];
  money: OverviewMoney;
};

/** club_usage_report (draft 0142, jsonb v1, rank 2): minutes and ratios as the server computed them. */
export type UsageLine = { booked_min: number; available_min: number; occupancy: number | null };
export type UsageReport = {
  v: 1; from: string; to: string; today: string;
  totals: { bookings: number; app: number; walk_ins: number; cancelled: number; no_shows: number; booked_min: number; available_min: number; closed_min: number; occupancy: number | null };
  days: (UsageLine & { day: string; ahead: boolean; bookings: number; cancelled: number })[];
  courts: (UsageLine & { court_id: string; name: string; sport: string; bookings: number })[];
  sports: (UsageLine & { sport: string; bookings: number })[];
  hours: (UsageLine & { hour: number })[];
};

/** club_period_report (draft 0141): one row per CLUB day. Each column has one definition (R3); the app never adds
 *  rows together — a period total is the server's to give (asked of Main, see CLUB-WORKSPACE-090-NATIVE.md). */
export type PeriodRow = {
  day: string;
  bookings_made: number; bookings_played: number; bookings_upcoming: number; no_shows: number; cancelled: number; late_cancellations: number;
  reserved_future_cents: number; earned_cents: number;
  cash_received_cents: number; card_received_cents: number; online_received_cents: number; platform_fee_cents: number;
  refunds_at_club_cents: number; refunds_online_cents: number;
  waived_cents: number; adjustments_cents: number; outstanding_cents: number; settled_cents: number;
};

/** club_period_totals (Main 10 Dec): one row, the server's sums over the same club days (never added up on the phone). */
export type PeriodTotals = Omit<PeriodRow, "day"> & { from_day: string; to_day: string; days: number };

/** club_money_day (draft 0142): one row per booking of the club day. `phone` stays in memory for the session only. */
export type MoneyRow = {
  booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string;
  customer: string | null; phone: string | null; played: boolean;
  price_cents: number; due_cents: number; paid_cents: number; refunded_cents: number; outstanding_cents: number; refund_due_cents: number;
  paid_online: boolean;
  ledger_rev: number;   // the booking's ledger revision (count of its entries); sent back as p_seen_ledger_rev
};

/** my_cash_session (draft 0142): the caller's own open drawer at this club, or none. */
export type CashSession = { session_id: string; opened_at: string; float_cents: number; cash_in_cents: number };

export type Method = "cash" | "card";

/** club_customers (draft 0142): only people who booked at this club. Phone stays in memory for the session. */
export type Customer = {
  /** opaque server key (a walk-in's key carries the name and phone digits): kept in memory, never in a route or storage */
  customer_key: string; kind: "player" | "walk_in" | "guest"; name: string | null; phone: string | null;
  bookings: number; upcoming: number; cancelled: number; no_shows: number; booked_min: number; last_visit: string | null; next_visit: string | null;
};
/** One page of club_customers (draft 0151): total = every match before paging (the server's, never counted here). */
export type CustomerPage = { rows: Customer[]; total: number };
/** club_customer_bookings (draft 0151): one customer's bookings at this club, money from booking_money (integer cents). */
export type CustomerBooking = { booking_id: string; court: string; start_at: string; end_at: string; status: string; source: string;
  attendance: string | null; price_cents: number | null; paid_cents: number | null; outstanding_cents: number | null; refund_due_cents: number | null; upcoming: boolean;
  /** #435 round 2 (WS3): true when this booking's money is outside the reader's window; paid, outstanding and refund
   *  are then null (the visit and the price stay). Absent on an older server: treated as false. */
  money_hidden?: boolean };
export type CustomerBookingPage = { rows: CustomerBooking[]; total: number };

/** club_staff_list (0016) joined with the role from club_staff (as the website's team page reads it). */
export type StaffMember = { profile_id: string; name: string | null; email: string | null; role: Rank | null };
/** club_invitations_list (draft 0140). */
export type Invitation = {
  id: string; role: Rank; note: string | null; created_at: string; expires_at: string;
  status: "pending" | "awaiting_confirmation" | "confirmed" | "revoked" | "expired";
  accepted_name: string | null; accepted_contact: string | null; created_by_me: boolean;
};

/** Where a figure or a list came from: the real database, or the labelled synthetic sample. */
export type Origin = "server" | "sample";

/** desk_marks (draft 0143): a booking's arrival or no-show mark. */
export type DeskMark = {
  booking_id: string; arrived_at: string | null; no_show_at: string | null; no_show_undo_until: string | null;
  /** Who registered the arrival (requested from Main 10 Dec: desk_marks to return it; bookings.arrived_by exists in
   *  0143). Absent on a server that does not return it yet: the screen then shows the time only. */
  arrived_by_name?: string | null;
};

/** club_find_bookings (draft 0142, paged 0143): one match; `total_matches` is the whole count, on every row. */
export type FindRow = {
  booking_id: string; court_id: string; court_name: string; start_at: string; end_at: string; status: string; source: string;
  name: string | null; phone: string | null; upcoming: boolean; total_matches: number;
};
