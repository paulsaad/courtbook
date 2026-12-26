export type Club = {
  id: string;
  name: string;
  slug: string;
  timezone: string;
  slot_minutes: number;
  cancel_cutoff_hours: number;
  open_time: string;
  close_time: string;
  min_booking_minutes: number;
  max_booking_minutes: number;
  /** 'simulated' (hold then pay in the app) or 'at_desk' (confirmed at once, paid at the club) */
  payment_mode?: string | null;
};

export type Court = { id: string; name: string; sport: string; surface: string | null; sort: number; active: boolean };

export type Booking = {
  id: string;
  court_id: string | null;
  player_id: string | null;
  guest_name: string | null;
  guest_phone: string | null;
  start_at: string;
  end_at: string;
  status: "confirmed" | "cancelled" | "no_show" | "pending" | "expired";
  source: "app" | "staff";
  credit_tx_id: string | null;
  price_usd?: number | null;
  fee_usd?: number | null;
  hold_expires_at?: string | null;
  player_name?: string | null;
  /** staff only: guest phone, or the player's own, from club_booking_contacts */
  contact_phone?: string | null;
  /** staff only: the booking's CourtBook payment, if any. None for desk walk-ins and for app bookings at a club
   *  that takes payment at its desk (book_at_desk) — the desk collects those. */
  payments?: { status: string; kind?: string } | { status: string; kind?: string }[] | null;   // one-to-one (unique booking_id): an object or null
};

/** What the staff calendar reads for each booking. The payment is read separately (paymentsByBooking), so a
 *  failed payment read never hides the bookings themselves. */
export const STAFF_BOOKING_COLUMNS = "id, court_id, player_id, guest_name, guest_phone, start_at, end_at, status, source, credit_tx_id, price_usd, fee_usd, hold_expires_at";

export type Settlement = "awaiting" | "paid_in_app" | "at_desk" | "refund_owed" | "not_paid" | "unknown" | "fee_awaiting" | "fee_paid" | "fee_refund";
/**
 * How the desk settles a booking, from the booking's verified CourtBook payment record only (review 24 Nov: never
 * inferred from the service fee).
 *   payments === undefined → the payment read failed or was not made: "unknown" (never "paid in the app")
 *   payments === null      → no CourtBook payment exists: a walk-in, or an app booking at a desk-payment club
 */
export function settlement(b: Pick<Booking, "status" | "source" | "payments">): Settlement {
  if (b.source !== "app") return "at_desk";                 // desk walk-ins never carry a CourtBook payment
  if (b.payments === undefined) return "unknown";
  const list = Array.isArray(b.payments) ? b.payments : b.payments ? [b.payments] : [];
  if (list.length === 0) return b.status === "pending" ? "unknown" : "at_desk";   // a hold always has a payment row
  const st = list[0].status;
  // M12.1: at a fee_online club only CourtBook's booking fee goes through the app; the court is ALWAYS taken at the desk
  if (list[0].kind === "fee_only") {
    if (st === "paid") return "fee_paid";
    if (st === "pending") return "fee_awaiting";
    if (st === "refund_due" || st === "refunded") return "fee_refund";
    return "not_paid";
  }
  if (st === "paid") return "paid_in_app";
  if (st === "pending") return "awaiting";
  if (st === "refund_due" || st === "refunded") return "refund_owed";
  return "not_paid";                                         // failed, expired
}

/** The desk's words for each settlement (Today, Week and the booking panel use the same words). */
export const SETTLEMENT_TEXT: Record<Settlement, string> = {
  awaiting: "awaiting payment in the app",
  paid_in_app: "paid in the app",
  at_desk: "take payment at the desk, not through MatchSlot",
  refund_owed: "payment being refunded, not collected",
  not_paid: "not paid: take payment at the desk",
  unknown: "payment status not loaded: check Payments before taking money",
  fee_awaiting: "court due at the desk · player still paying the MatchSlot booking fee",
  fee_paid: "court due at the desk · MatchSlot booking fee paid online",
  fee_refund: "MatchSlot is refunding its booking fee: nothing for the desk to do",
};

export type Block = { id: string; court_id: string; start_at: string; end_at: string; reason: string | null };

/** Database error names → what the desk sees */
export const ERRORS: Record<string, string> = {
  exceeds_balance: "That is more than this club is owed. Check the balance above. Money that was never collected does not count.",
  payouts_disabled: "Recording payouts is switched off for the pilot (online payments are off). Nothing was recorded.",
  outside_money_window: "Money older than the last 93 club days is shown to the owner only. Contact the club's owner for it.",
  customer_removed: "This customer's details were removed at their request or when they closed their account. No note can be added.",
  has_upcoming_bookings: "This customer still has an upcoming booking. Cancel it first, then remove their details.",
  money_open: "This customer still owes money or is owed money back. Settle it with the owner first, then remove their details.",
  use_account_deletion: "This customer has a MatchSlot account. They remove their details by closing their account in the app.",
  already_removed: "One of the ticked bookings has had its customer's details removed already. Nothing was changed.",
  bad_selection: "Tick between 1 and 200 of the customer's bookings.",
  bad_removal_reason: "Choose how the request was made.",
  // Paul's decisions of 12 Dec (E3, P4, D1)
  arrived_cancel_needs_reason: "This booking is checked in, so it can't be cancelled here. Ask the club: a manager or the owner can cancel it with a reason.",
  bad_cancel_reason: "Choose why the booking is being cancelled after check-in.",
  not_arrived: "This booking isn't checked in. Use the ordinary cancellation.",
  identity_not_verified: "Choose how you checked that the person asking is the person on these bookings. Nothing was changed.",
  use_own_close: "This is your own drawer: close it in \u201cYour cash drawer\u201d.",
  bad_close_reason: "Choose why you are closing this drawer.",
  drawer_closed_immutable: "That drawer is closed and can't be changed.",
  reason_not_allowed_after_removal: "This booking's customer was removed: choose a reason from the list (charged twice, wrong amount, wrong method, wrong booking, customer request, goodwill, price correction, refund at the club, no-show fee, other). Never write a name.",
  never_collected: "This payment was never collected, so there is nothing to refund.",
  not_refund_due: "That payment is not awaiting a refund.",
  bad_amount: "Enter an amount greater than zero.",
  bad_method: "Choose a payment method from the list.",
  slot_taken: "That slot was just taken.",
  price_confirmation_needed: "This change alters the price. Reload the page and confirm the new price.",
  price_changed: "The price changed since it was shown. Check the new price and confirm again.",
  paid_length_change: "This booking was paid in the app, so its length can't change. Cancel it (the refund follows the club's rules) and book the new length.",
  block_overlaps_booking: "There is a booking in that range. Cancel or move it first.",
  overlaps_existing_block: "That range is already blocked.",
  no_overlapping_blocks: "That range is already blocked.",
  outside_opening_hours: "Outside opening hours.",
  not_on_grid: "Start time must be on the slot grid.",
  bad_duration: "Duration must be whole slots, within what the club allows.",
  name_required: "Enter a name for the booking.",
  wrong_payment_mode: "This club takes payment at its desk. Reserve without paying.",
  too_many_upcoming: "You already have the most bookings this club allows at once. Cancel one, or come back after your next game.",
  token_required: "Could not reserve. Try again.",
  court_not_found: "That court is not available at this club.",
  forbidden: "You are not allowed to do that.",
  not_started: "The booking has not started yet.",
  not_confirmed: "This booking is no longer active.",
  beyond_booking_window: "Too far ahead to book yet.",
  slot_in_past: "That time has passed.",
  walk_in_too_old: "A walk-in can be entered up to 2 hours after it started.",
  move_into_past: "A booking cannot be moved to a time that has passed.",
  booking_ended: "This booking has already ended and can't be moved.",
  simulated_demo_only: "Simulated payment is only for demo clubs. A real club takes payment at its desk.",
  no_price_rule: "No price set for this time. Ask the club.",
  price_rule_overlap: "Overlaps an existing rule for the same courts and days. Delete or narrow one of them.",
  prices_exist: "This club already has whole-club prices. Tick 'Replace the current whole-club prices' to replace them.",
  peaks_overlap: "Two peak times overlap on the same day. Make them follow each other instead.",
  peak_outside_hours: "A peak time must be within the club's opening hours.",
  bad_peaks: "Check the peak times: each needs a start before its end, and a price.",
  bad_price: "Enter a price of $0 or more.",
  court_has_bookings: "This court still has upcoming bookings. Move or cancel them first, then deactivate it.",
  prices_incomplete: "Players would see times with no price. Add a price for those times first (Prices → Add), then change the hours or the price.",
  not_payable: "This booking is no longer waiting for payment.",
  // M12.1 fee payments (0105)
  hold_expired: "The time to pay has run out. Pick the slot again if it is still free.",
  attempts_exhausted: "No more payment tries for this hold. Pick the slot again if it is still free.",
  payment_in_progress: "Your payment is already under way. If you paid, it will show here shortly; otherwise tap Pay again in a moment.",
  payment_uncertain: "The payment provider didn't answer in time, so we don't know yet whether you were charged. Check this booking's payment status before paying again.",
  attempt_in_progress: "Your payment is already under way. Tap Pay again in a moment.",
  // 0132: another online payment of this player (or an earlier try of this one) has no final answer from the provider yet
  // 0133: the unquoted booking functions are closed once accepted-price booking is enforced (an outdated page or app)
  update_required: "This version of MatchSlot can no longer book. Reload the page (or update the app) and try again.",
  other_payment_unresolved: "We're still confirming an earlier payment of yours, so nothing new was started, to avoid paying twice. Check that booking's payment first. Booking where you pay at the club is not affected.",
  payments_not_configured: "Online payment isn't available at the moment. Try again later or book at the club's desk.",
  gateway_error: "The payment provider didn't respond. You were not charged. Try again.",
  payment_start_failed: "Payment couldn't start. Try again.",
  payment_record_failed: "We couldn't confirm the payment yet. Reload the page in a moment.",
  use_payment_attempts: "Reload the page and pay again.",
  courtbook_fee_refund: "This is MatchSlot's booking fee: MatchSlot refunds it. Nothing to do at the desk.",
  refund_amount_mismatch: "Enter exactly the amount that was charged.",
  reference_required: "Enter the provider's refund reference.",
  already_refunded: "This refund was already recorded with another reference.",
  refund_reference_used: "That refund reference is already recorded for another charge.",
  bad_payment_mode: "Choose a payment mode from the list.",
  bad_fee: "Enter the fee in dollars with at most two decimals (for example 1 or 0.50).",
  not_pending: "Only a pending request can be approved.",
  match_full: "This match just filled up.",
  match_closed: "This match is no longer open.",
  organizer_cannot_join: "You organise this match.",
  booking_not_found: "Pick one of your own upcoming bookings.",
  not_pending_join: "That request is no longer pending.",
  join_declined: "You can't join this game: the organiser declined your request or removed you.",
  // 20 Dec (Aux's refusal audit): codes a player, coach or staff member can reach that had no words
  no_open_request: "There is no account closure in progress to cancel.",
  move_needs_reload: "This page is out of date. Reload it (or update the app) and try the move again.",
  not_a_change: "That is the booking's current court and time. Choose a different time or court.",
  bad_validity: "Choose how long the offer stays open: between 10 minutes and 3 days.",
  phone_search_members_only: "Searching by phone number is only for the club's own staff. Search by name instead.",
  not_a_court_booking: "This booking has no court, so it can't be shortened here.",
  sport_mismatch: "That booking is for a different sport.",
  booking_already_posted: "A match is already posted for that booking.",
  // M3-S (chat and player safety) refusals
  blocked: "You can't join this match.",
  account_suspended: "Your account is suspended. Contact matchslot.contact@gmail.com.",
  rules_not_accepted: "Please accept the community rules first.",
  age_not_confirmed: "MatchSlot is for people aged 18 and over. Please confirm your age first: reload the page and you will be asked.",
  under_18: "MatchSlot is only for people aged 18 and over.",
  club_not_ready: "This club isn't ready for players yet. Finish the checklist at the top of this page, then publish.",
  bad_contact: "Check the phone number (digits, spaces, +, - and brackets) and the email address.",
  already_handled: "This report was already handled. Reopen it first; the earlier decision stays on record.",
  already_open: "This report is already open.",
  not_suspended: "This account is not suspended any more. Refresh the page.",
  too_soon: "Report text can only be cleared 180 days after the report was closed.",
  booking_started: "This booking has already started, so it can no longer be cancelled here. Contact the club.",
  message_not_allowed: "This message can't be sent. Check the community rules.",
  bad_target: "You can't do that to your own account or to an admin's (remove their admin role first).",
  bad_reason: "Choose a reason for the report.",
  bad_status: "Choose handled or dismissed.",
  reason_required: "Enter a reason. It is kept in the moderation log.",
  already_blocked: "This coach listing is already hidden.",
  not_blocked: "This coach listing is not hidden.",
  // #67 photo moderation (I-3)
  photo_moderator_required: "This report holds photo evidence. Only a photo moderator can release its legal hold.",
  report_on_legal_hold: "This report is on legal hold (or was released less than 30 days ago) and keeps its evidence.",
  report_expired: "This report is past its 180-day retention. File a new report to act on the photo.",
  text_required: "Write a few words first.",
  // M3-H (game hardening) refusals
  court_not_lost: "Something went wrong. Refresh and try again.",
  court_lost: "The court booking for this match was cancelled. Joining is paused until the organiser decides.",
  match_cancelled: "This match was cancelled.",
  match_over: "This match has already been played.",
  match_started: "This match has already started.",
  club_required: "Choose a club for this match.",
  too_far_ahead: "Matches can be posted up to 60 days ahead.",
  too_many_games: "You already have 10 matches coming up. Cancel one to post another.",
  too_many_requests: "You have 20 requests waiting. Withdraw one to ask for another.",
  slow_down: "You're sending messages quickly. Wait a moment.",
  not_accepted: "That player is no longer in this match.",
  bad_district: "Choose a district first.",
  bad_town_name: "Town name must be 2–60 characters.",
  bad_town: "That town does not exist.",
  too_long: "That booking is longer than the club allows.",
  club_not_found: "This club is not available.",
  not_found: "Payment not found. The hold may have expired. Go back and pick the slot again.",
  below_accepted: "You already have more accepted players than that.",
  bad_level: "Level must be between 1 and 10.",
  // sports catalogue (review 66-4): a sport an admin has switched off, or a code the catalogue does not know
  sport_inactive: "That sport isn't available any more. Choose another sport.",
  unknown_sport: "That sport isn't available. Choose a sport from the list.",
  bad_level_range: "Choose a level range from 1 to 10 with min ≤ max, or All levels welcome.",
  user_not_found: "No account with that email. They need to sign in once first.",
  clubs_booking_minutes_check: "Min/max must be multiples of the grid step, and max ≥ min.",
  clubs_slot_minutes_check: "Grid step must be 30, 60 or 90.",
  clubs_booking_window_days_check: "Booking window must be 1–365 days.",
  clubs_cancel_cutoff_hours_max: "Free cancellation must end between 0 and 168 hours (7 days) before the start.",
  clubs_hold_minutes_check: "Hold must be 2–30 minutes.",
  // W1 (audit B2): codes a user can trigger that used to show as raw text
  hold_already_active: "You already have a booking waiting to be paid. Finish or cancel it first.",
  hold_conflict: "You already have a booking waiting to be paid. Finish or cancel it first.",
  slot_blocked: "That time is blocked by the club.",
  gallery_full: "The gallery is full (6 photos). Remove one first.",
  caption_too_long: "A caption can be up to 80 characters.",
  note_too_long: "A note can be up to 300 characters.",
  cannot_reopen: "A cancelled game can't be reopened.",
  match_not_finished: "You can do this once the game has finished.",
  changed_elsewhere: "The photos were changed elsewhere. Refresh and try again.",
  // F1: a staff move from a sheet opened before another screen moved or changed the booking (the database refused it)
  booking_changed_elsewhere: "This booking was changed on another screen, so your move was not saved.",
  bad_players_needed: "Choose between 1 and 30 players.",
  bad_range: "The end must be after the start.",
  // 0077 / 0104: the database's own sentence for an outdated page, shown with today's name. Before 0104 the database
  // still says "CourtBook has been updated" (staging and live until the rebrand migration): both are understood.
  "MatchSlot has been updated": "MatchSlot has been updated. Reload the page, then block the time again.",
  "CourtBook has been updated": "MatchSlot has been updated. Reload the page, then block the time again.",
  // 0159 coaching (18 Dec)
  coach_sports_required: "Choose at least one sport.",
  coach_sport_unknown: "That sport is not in the list.",
  coach_levels_required: "Choose the levels you coach.",
  coach_town_required: "Choose your town.",
  coach_bio_too_long: "Keep the description under 1,000 characters.",
  coach_price_invalid: "Enter a price between 0 and 1,000 USD.",
  coach_declaration_required: "Tick the declaration to send.",
  coach_application_open: "You already have an application in review.",
  coach_application_not_editable: "This application can't be changed now. Reload the page.",
  coach_application_not_open: "This application was already decided. Reload the page.",
  coach_already_approved: "You are already listed as an independent coach.",
  coach_blocked: "Your coach profile is blocked. Contact MatchSlot.",
  not_a_coach: "Only an approved coach can do this.",
  lesson_overlap: "This time overlaps another of your lessons.",
  // 0173: a new or moved lesson at a hidden or retired club (the same words as the app, coachingWords.test)
  // Main 0173 (dev/101-lesson-place-active 4787af0f): a hidden or retired club refuses lessons and requests
  place_unavailable: "This club isn't taking lessons right now. Choose another place.",
  // D-M7 (Paul, 26 Dec; Main 0175 v3): the club has not approved this coach (create, accept, move, reschedule)
  coach_not_approved: "This club hasn't approved you as a coach, so you can't schedule lessons there, move lessons to it or add players to them. You can still cancel lessons you already have.",
  lesson_full: "This lesson is full.",
  lesson_in_past: "A lesson can't start in the past.",
  lesson_past: "This lesson is over: only attendance and payments can change.",
  stale_lesson: "This lesson changed in the meantime. Reload the page.",
  lesson_cancelled: "This lesson is cancelled.",
  lesson_booking_invalid: "That court booking is not yours or does not cover the lesson's time.",
  lesson_capacity_below_participants: "The capacity can't be lower than the number of participants.",
  bad_lesson_length: "Choose a length between 15 minutes and 8 hours.",
  already_in_lesson: "This client is already in the lesson.",
  paid_above_price: "The amount paid can't be more than the price.",
  hours_overlap: "Two of your time ranges overlap on the same day.",
  bad_hours: "Check the hours: the end must be after the start.",
  link_invalid: "That code is not valid or has expired. Ask your coach for a new one.",
  link_already: "You are already linked to this coach.",
  link_rate_limited: "Too many wrong codes. Try again in an hour.",
  // CR-3 (Paul, 21 Dec; 0163 development): one player never has two confirmed lessons at once, whatever the coaches.
  // A coach's own lessons never overlap (lesson_overlap), so this is always another coach's lesson; it is not named.
  client_time_taken: "This player already has a lesson with another coach at that time. Choose another time, or leave them out.",
  // the player linking to a coach: one of their lessons with that coach clashes with another of their lessons
  link_time_taken: "You can't link to this coach yet: one of your lessons with them is at the same time as another lesson you have. Ask the coach to move it, then try again.",
  // two changes to the same players' lessons at the same moment (Postgres 40P01): one call failed whole
  "deadlock detected": "Someone changed these lessons at the same moment, so nothing was saved. Try again.",
  coach_whatsapp_invalid: "Enter the WhatsApp number with digits only (for example +961 3 123 456), or leave it empty.",
  email_not_confirmed: "Confirm your e-mail address first (check your inbox), then try again.",
  chat_closed: "This chat is closed.",
  bad_message: "Write a message (up to 1,000 characters).",
  stale_revision: "This changed in the meantime. Reload the page.",
  own_application: "You can't decide your own application.",
  bad_client: "Enter a name (up to 80 characters).",
};

// Longest first, so a code that contains another wins (`rules_not_accepted` over `not_accepted`,
// `user_not_found` over `not_found`), as the app's classify() already does.
const ERROR_KEYS = Object.keys(ERRORS).sort((a, b) => b.length - a.length);

export function friendlyError(message: string | undefined): string {
  if (!message) return "Something went wrong.";
  for (const key of ERROR_KEYS) if (message.includes(key)) return ERRORS[key];
  // anything else is internal (a database or network message): never shown as is (W1, audit B2)
  return "Something went wrong. Refresh and try again.";
}

/** A refused block, in words about blocks: the database reuses the booking check's error names
 *  (staff_block, 0076), but a block has no minimum or maximum length, so "bad_duration" must not read as
 *  a booking-length rule. Everything else falls back to the shared list. */
export function blockErrorText(message: string | undefined, club: Pick<Club, "open_time" | "close_time" | "slot_minutes">): string {
  const m = message ?? "";
  const hours = `${club.open_time.slice(0, 5)}–${club.close_time.slice(0, 5)}`;
  if (m.includes("not_on_grid") || m.includes("bad_duration"))
    return `A block must start and end on the club's ${club.slot_minutes}-minute time grid.`;
  if (m.includes("outside_opening_hours")) return `A block must be within opening hours (${hours}), on one day.`;
  if (m.includes("slot_in_past")) return "That time has already passed. A block must end later than now.";
  return friendlyError(message);
}

/** Community rules, accepted once before a player's first chat message. Wording approved by Paul (20 Nov, revised). */
export const COMMUNITY_RULES_TITLE = "Community rules";
export const COMMUNITY_RULES = [
  "Keep it about sports. MatchSlot is for finding players, booking courts and organising games.",
  "Respect others. Harassment, threats, insults and hate speech are not allowed.",
  "Respect personal boundaries. Don't make unwanted romantic or sexual advances toward other players.",
  "No advertising or solicitation. Do not use MatchSlot to sell products, promote services, recruit people or ask for money.",
  "Respect privacy. Only use another player's contact information to arrange a game. If someone breaks these rules, report it. MatchSlot may remove messages or suspend accounts.",
];
