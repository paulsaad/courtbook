/**
 * WS6 (14 Dec): what each club responsibility may do, as the DATABASE decides it. The Team page shows this table; every
 * row names the rule it restates, so a change to one without the other is visible in review. Ranks: reception 1,
 * manager 2, owner 3 (draft 0140 club roles). The app's `mobile/lib/desk/access.ts` follows the same ranks.
 */
export type Can = "yes" | "no" | string;   // a string is a limit ("own entries, 24 h", "last 93 days", "all days")
export type Responsibility = { what: string; reception: Can; manager: Can; owner: Can; rule: string };

export const RESPONSIBILITIES: Responsibility[] = [
  { what: "Calendar, walk-ins, moves, shortening, cancellations", reception: "yes", manager: "yes", owner: "yes",
    rule: "staff_book_req, move_booking_priced, shorten_booking, club_cancel_booking: rank ≥ 1" },
  { what: "Cancel after the customer checked in (with a reason)", reception: "no", manager: "yes", owner: "yes",
    rule: "club_cancel_after_arrival: rank ≥ 2" },
  { what: "Close one court for a period", reception: "yes", manager: "yes", owner: "yes", rule: "staff_block: rank ≥ 1" },
  { what: "Reopen a closed court (one closure, or one date of a weekly closure)", reception: "yes", manager: "yes", owner: "yes",
    rule: "blocks delete policy: club_rank_may_change(club, 1)" },
  { what: "Weekly closures: create or end", reception: "no", manager: "yes", owner: "yes",
    rule: "staff_block_series, staff_end_block_series: rank ≥ 2" },
  { what: "Opening hours and special dates", reception: "no", manager: "yes", owner: "yes", rule: "club_set_hours: club_setup_can(hours) = rank ≥ 2" },
  { what: "Courts and prices", reception: "no", manager: "yes", owner: "yes",
    rule: "courts, price_rules policies and set_club_base_prices: rank ≥ 2" },
  { what: "Customers and their phone numbers", reception: "yes", manager: "yes", owner: "yes", rule: "club_customers: rank ≥ 1" },
  { what: "Record payments at the desk; own cash drawer", reception: "yes", manager: "yes", owner: "yes",
    rule: "record_reception_payment, open/close_cash_session: rank ≥ 1" },
  { what: "Correct a payment (void)", reception: "own entries, 24 h", manager: "own entries, 24 h", owner: "own entries, 24 h",
    rule: "void_reception_payment: rank ≥ 1, own entry, within 24 h, drawer open" },
  { what: "Refunds handed back, waivers, adjustments; close another person's drawer", reception: "no", manager: "no", owner: "yes",
    rule: "owner_money_entry, owner_close_cash_session: rank 3" },
  { what: "Day money totals and reports", reception: "no", manager: "last 93 days", owner: "all days",
    rule: "club_period_report: rank ≥ 2; club_money_day_visible: manager 93 days, owner any" },
  { what: "End of day by staff member", reception: "own, today", manager: "last 93 days", owner: "all days",
    rule: "club_staff_close: reception own row today; manager 93 days; owner any" },
  { what: "Invite and remove reception", reception: "no", manager: "yes", owner: "yes",
    rule: "create_club_invitation, club_remove_member: manager → reception only" },
  { what: "Invite managers, change responsibilities", reception: "no", manager: "no", owner: "yes",
    rule: "create_club_invitation (manager), club_set_role: rank 3" },
];
