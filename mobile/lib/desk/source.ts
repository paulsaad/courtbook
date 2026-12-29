import { isMissingFunction } from "../missingFunction";
import { classify, type Outcome, type WalkIn } from "./walkIn";
import type { RawAnswer } from "./payments";
import type { HoursRow } from "./calendar";
import type { DateRule, OutsideRow, SeriesRow } from "./hours";
import type { DeskMark, FindRow, CashSession, Customer, CustomerBooking, CustomerBookingPage, CustomerPage, PeriodTotals, DeskBlock, DeskBooking, DeskClub, DeskCourt, FreeNow, Invitation, Membership, Method, MoneyRow, Origin, Overview, PeriodRow, Rank, StaffMember, UsageReport, CancelledRow, PreviewRow } from "./types";

/**
 * Everything the club workspace reads or asks, behind one interface with two implementations:
 *   server  — the database functions the website calls: the 0.8.0 desk functions, and Main's 0.9.0 club contract
 *             (docs/club/090/CONTRACTS.md on club/090-portal: my_clubs, club_overview, club_usage_report,
 *             club_period_report, club_money_day, my_cash_session, the drawer and record_reception_payment, the team
 *             functions). Where a function is not deployed, the answer is "unavailable" and the screen says so;
 *             nothing is invented and nothing is computed on the phone instead.
 *   sample  — a synthetic club for review and screenshots (sample.ts), every screen labelled "Sample data". It is
 *             offered only in test builds and never sends anything anywhere.
 */
/** club_booking_ledger (draft 0152): one booking's money entries, newest first. Amounts signed as stored (a void is
 *  negative). actor_name/reason null = not shown to this role ("another staff member"). can_void is a hint only. */
export type LedgerEntry = { entry_id: number; booking_id: string; kind: string; method: string | null; amount_cents: number; recorded_at: string;
  actor_is_me: boolean; actor_name: string | null; reason: string | null; reverses_entry: number | null; reversed_by_entry: number | null;
  session_id: string | null; session_open: boolean | null; entry_rev: number; ledger_rev: number; can_void: boolean };
export type LedgerPage = { rows: LedgerEntry[]; total: number; ledgerRev: number | null };
/** club_booking_attendance (draft 0152): who registered arrival / no-show, from the server's own columns. */
export type AttendanceRow = { kind: string; at: string; actor_is_me: boolean; actor_name: string | null; late_minutes: number | null; current: boolean };
/** club_onboarding_status (draft 0153): the club's derived state and every item (required or recommended). */
export type OnboardingRow = { state: string; section: string; item: string; required: boolean; ok: boolean; detail: string | null };
export type ReadinessItem = { item: string; ok: boolean; detail: string | null };
export type Read<T> = { kind: "ok"; value: T; origin: Origin } | { kind: "unavailable"; reason: string } | { kind: "error"; message: string };

export type DeskNote = { note_id: number; body: string | null; created_at: string; created_by_name: string | null; mine: boolean;
  withdrawn_at: string | null; withdrawn_by_name: string | null; purged: boolean; can_withdraw: boolean };
export type DeskProposal = { proposal_id: string; booking_id: string; status: string; to_court: string; to_start: string; to_end: string; price: number;
  proposed_by_name: string | null; proposed_at: string; expires_at: string; decided_at: string | null; failure: string | null };
export type StaffCloseRow = { profile_id: string | null; name: string | null; role: string | null; current_member: boolean;
  cash_cents: number; card_cents: number; voids_cents: number; refunds_cents: number; refunds_cash_cents: number; waivers_cents: number; adjustments_cents: number;
  entries: number; drawers: number; drawers_open: number; float_cents: number; expected_cents: number | null; counted_cents: number | null; difference_cents: number | null; difference_notes: string | null };
export interface DeskSource {
  origin: Origin;
  /** my_clubs(): read fresh at every entry; a rank is never remembered. */
  memberships(): Promise<Read<Membership[]>>;
  club(clubId: string): Promise<Read<{ club: DeskClub; courts: DeskCourt[] }>>;
  day(clubId: string, fromIso: string, toIso: string): Promise<Read<{ bookings: DeskBooking[]; blocks: DeskBlock[] }>>;
  /** WS11 (24 Dec): the day's cancelled bookings, desk_cancelled_bookings (0125), as the website's List and Bookings pages. */
  cancelledDay(clubId: string, fromIso: string, toIso: string): Promise<Read<CancelledRow[]>>;
  /** WS11: what players would be offered in the next 3 days (club_setup_preview, 0138; manager and owner), as the website's setup page. */
  setupPreview(clubId: string): Promise<Read<PreviewRow[]>>;
  /** club_hours_on (draft 0143): opening periods per club date, ≤ 62 days; a closed date is one row with open_min null. */
  hoursOn(clubId: string, fromDay: string, toDay: string): Promise<Read<HoursRow[]>>;
  /** desk_marks (0143): arrivals and no-shows of bookings overlapping [fromIso, toIso) — instants, ≤ 8 days. */
  marks(clubId: string, fromIso: string, toIso: string): Promise<Read<DeskMark[]>>;
  /** mark_arrived / undo_arrived / undo_no_show (0143). The server decides (today only, 24 h undo). */
  arrive(bookingId: string): Promise<Read<true>>;
  /** Draft 0146 register_late_arrival(p_booking, p_request): any time of the booking's own club day, also after its end
   *  or after a same-day no-show (reversed in the same transaction). The time recorded is the registration's; the staff
   *  member is the caller; money never moves (money_would_change refuses). Idempotent by the request id. */
  /** Draft 0145 private desk notes: staff of the booking's club only, never player-facing; append-only (a correction is
   *  a new note); withdraw by its author within 24 h or an owner any time (text erased, who/when kept). */
  /** Draft 0148 shorten_booking: inside its own time, priced as quote_move; refuses when collected money exceeds the
   *  new price (D-SH1). Pass the times the screen showed (stale: booking_changed_elsewhere). Idempotent by request. */
  shorten(bookingId: string, startIso: string, endIso: string, expectedPrice: number, seen: { start: string; end: string }, requestId: string): Promise<Read<{ start_at: string; end_at: string; price: number; replayed: boolean }>>;
  /** Draft 0149: propose a new court/time to the booking's player (reserves nothing; one open per booking). */
  proposeReschedule(a: { booking: string; court: string; start: string; end: string; expectedPrice: number; seen: { court: string; start: string; end: string }; validMinutes: number | null; requestId: string }): Promise<Read<string>>;
  withdrawReschedule(proposalId: string): Promise<Read<string>>;
  deskProposals(clubId: string): Promise<Read<DeskProposal[]>>;
  /** Draft 0147 per-staff daily close: one row per person who recorded money that club day; the rows add up to the
   *  club's report (staffCloseCheck says so). Owner: last 93 days; manager: D-M1 window; receptionist: own row today. */
  staffClose(clubId: string, day: string): Promise<Read<StaffCloseRow[]>>;
  staffCloseCheck(clubId: string, day: string): Promise<Read<{ reconciled: boolean; people: number }>>;
  notes(bookingId: string): Promise<Read<DeskNote[]>>;
  addNote(bookingId: string, body: string, requestId: string): Promise<Read<number>>;
  withdrawNote(noteId: number): Promise<Read<true>>;
  lateArrival(bookingId: string, requestId: string): Promise<Read<{ arrived_at: string; late_minutes: number; was_no_show: boolean; replayed: boolean }>>;
  undoArrive(bookingId: string): Promise<Read<true>>;
  undoNoShow(bookingId: string): Promise<Read<true>>;
  /** desk_day_version (0143): a fingerprint of [fromIso, toIso) — instants, ≤ 8 days; re-read the day only when it changes. */
  dayVersion(clubId: string, fromIso: string, toIso: string): Promise<Read<string>>;
  /** club_find_bookings (0142, paged): every date in the last 93 days and ahead; total_matches on every row. */
  find(clubId: string, search: string, offset: number, limit: number): Promise<Read<FindRow[]>>;
  /** Hours and recurring closures (0143), managers and owners for the writes; the same calls as the website's
   *  /staff/[slug]/hours page (HoursEditor.tsx). */
  hoursWeek(clubId: string): Promise<Read<{ isodow: number; open_min: number | null; close_min: number | null; source: string }[]>>;
  dateExceptions(clubId: string): Promise<Read<{ on_date: string; open_min: number | null; close_min: number | null; note: string | null }[]>>;
  outsideHours(clubId: string): Promise<Read<OutsideRow[]>>;
  setHours(clubId: string, weekly: { isodow: number; open: string; close: string }[] | null, dates: DateRule[] | null, dryRun: boolean, ack: number): Promise<Read<OutsideRow[]>>;
  blockSeries(args: { p_club: string; p_courts: string[]; p_isodow: number; p_start: string; p_end: string; p_from: string; p_until: string; p_reason: string; p_dry_run: boolean }): Promise<Read<SeriesRow[]>>;
  endBlockSeries(seriesId: string, fromDay: string): Promise<Read<number>>;
  seriesList(clubId: string): Promise<Read<{ id: string; court_ids: string[]; isodow: number; start_min: number; end_min: number; from_date: string; until_date: string; reason: string; ended_from: string | null }[]>>;
  contacts(clubId: string, bookingIds: string[]): Promise<Read<Record<string, { name: string | null; phone: string | null }>>>;
  freeNow(clubId: string): Promise<Read<FreeNow[]>>;
  /** The server's price for this court and period (booking_quote, 0130), in cents. Never computed on the phone. */
  quote(courtId: string, startIso: string, endIso: string): Promise<Read<{ cents: number; mode: string }>>;
  recentGuests(clubId: string, query: string): Promise<Read<{ name: string; phone: string | null }[]>>;
  walkIn(w: WalkIn, requestId: string): Promise<Outcome>;
  checkRequest(clubId: string, requestId: string): Promise<Read<"landed" | "not_received">>;
  withdraw(clubId: string, requestId: string): Promise<Read<"withdrawn" | "landed">>;
  cancel(bookingId: string, clubCaused: boolean): Promise<Read<true>>;
  /** club_cancel_after_arrival (0142, rank ≥ 2): a checked-in booking, with a reason code and a request id (a repeat with the
   *  same id and reason replays). The database decides the money; refund_due_cents is what it says is owed back. */
  cancelAfterArrival(bookingId: string, reason: string, requestId: string): Promise<Read<{ replayed: boolean; refund_due_cents: number | null }>>;
  noShow(bookingId: string): Promise<Read<true>>;
  /** quote_move (0091): the price before and after a move, decided by the server. */
  quoteMove(bookingId: string, courtId: string, startIso: string, endIso: string): Promise<Read<{ current: number; next: number }>>;
  /** move_booking_priced (0099): moves only if the booking is still where the desk saw it, at the price shown. */
  move(bookingId: string, courtId: string, startIso: string, endIso: string, expectedPrice: number, seen: { court: string; start: string; end: string }): Promise<Read<true>>;
  paymentStates(bookingIds: string[]): Promise<Read<Record<string, { status: string; kind: string }>>>;
  closeCourt(clubId: string, courtId: string, startIso: string, endIso: string, reason: string): Promise<Read<string>>;
  /**
   * Reopen a court: remove one closure (a row of blocks), the website's "Remove block" (DayCalendar, the same table
   * delete under the same RLS policy "blocks: staff delete", is_staff_of). A delete the policy does not allow removes
   * nothing and raises nothing, so the row is read again: still there = "forbidden", gone = "already_gone". Bookings are
   * never touched.
   */
  reopenCourt(clubId: string, blockId: string): Promise<Read<"removed" | "already_gone">>;
  /** One closure of this club, read afresh for its details screen (15 Dec, WS6); null when it is no longer there or
   *  not visible to this account. `weekly` is true when it is one date of a weekly closure (series), when known. */
  closure(clubId: string, blockId: string): Promise<Read<(DeskBlock & { weekly: boolean | null }) | null>>;
  // ---- Main's 0.9.0 club contract (drafts 0140–0142)
  overview(clubId: string, day: string): Promise<Read<Overview>>;
  usage(clubId: string, from: string, to: string, court?: string | null, sport?: string | null): Promise<Read<UsageReport>>;
  period(clubId: string, from: string, to: string): Promise<Read<PeriodRow[]>>;
  moneyDay(clubId: string, day: string): Promise<Read<MoneyRow[]>>;
  cashSession(clubId: string): Promise<Read<CashSession | null>>;
  openCash(clubId: string, floatCents: number): Promise<Read<string>>;
  closeCash(sessionId: string, countedCents: number, note: string): Promise<Read<number>>;
  /** record_reception_payment(p_booking, p_amount_cents, p_method, p_request): the club comes from the booking.
   *  The raw answer goes to payments.ts, which alone decides recorded / refused / uncertain. */
  recordPayment(bookingId: string, cents: number, method: Method, requestId: string, seenOutstandingCents: number, seenLedgerRev: number | null): Promise<RawAnswer>;
  /** club_period_totals (Main 10 Dec): the server's sums of club_period_report over the same days. */
  periodTotals(clubId: string, from: string, to: string): Promise<Read<PeriodTotals | null>>;
  /** club_customers (draft 0151): people who booked at THIS club, searched and paged by the server (name or phone,
   *  Lebanese phone forms understood); total = all matches. Nothing is merged on the phone (D-CU1). */
  customers(clubId: string, search: string, offset?: number): Promise<Read<CustomerPage>>;
  /** club_booking_ledger (draft 0152), paged by the server. */
  ledger(bookingId: string, offset?: number): Promise<Read<LedgerPage>>;
  /** club_booking_attendance (draft 0152). */
  attendance(bookingId: string): Promise<Read<AttendanceRow[]>>;
  /** void_reception_payment(entry, reason, request): the caller's own payment, 24 h, drawer open; idempotent by request.
   *  A lost answer is "uncertain" (networkLost): the screen re-reads the ledger, it never sends again by itself. */
  voidPayment(entryId: number, reason: string, requestId: string): Promise<Read<number> & { networkLost?: boolean }>;
  /** club_onboarding_status (draft 0153, manager+): state draft / incomplete / ready_for_review / approved / published /
   *  unpublished, and every item. Approval and publication are MatchSlot's (website/admin), never the phone's. */
  onboarding(clubId: string): Promise<Read<OnboardingRow[]>>;
  /** club_readiness (0.8.0, manager+): the club's setup checklist as the website's publish gate sees it. */
  readiness(clubId: string): Promise<Read<ReadinessItem[]>>;
  /** club_customer_bookings (draft 0151): one customer's bookings at this club, upcoming first; paged by the server. */
  customerBookings(clubId: string, customerKey: string, offset?: number): Promise<Read<CustomerBookingPage>>;
  team(clubId: string): Promise<Read<StaffMember[]>>;
  invitations(clubId: string): Promise<Read<Invitation[]>>;
  invite(clubId: string, role: Rank, note: string): Promise<Read<string>>;
  decideInvitation(invitationId: string, what: "confirm" | "refuse" | "revoke"): Promise<Read<string>>;
  changeMember(clubId: string, profileId: string, what: "remove" | "manager" | "receptionist"): Promise<Read<string>>;
  acceptInvitation(token: string): Promise<Read<{ status: string; club: string }>>;
}

/** The part of the Supabase client the server source uses (so tests can pass a fake). */
export type RpcClient = {
  rpc(fn: string, args?: Record<string, unknown>): PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>;
  from(table: string): {
    select(cols: string): {
      eq(c: string, v: unknown): unknown;
    };
  };
};

/** A jsonb answer of the 0.9.0 contract: version 1 only (a breaking change bumps "v"; never guess at a new shape). */
function v1<T>(d: unknown): T {
  if (!d || typeof d !== "object" || (d as { v?: unknown }).v !== 1) throw new Error("unexpected_answer_version");
  return d as T;
}
/** A RETURNS TABLE answer: rows, or nothing. Numeric columns arrive as numbers (bigint cents fit in a double). */
const rows = <T>(d: unknown): T[] => (Array.isArray(d) ? (d as T[]) : []);
export const CUSTOMER_PAGE = 20;
export const LEDGER_PAGE = 30;

const NOT_YET = (fn: string) => `Not available yet: this server has no ${fn} (Main's 0.9.0 club contract, drafts 0140–0142).`;
const msg = (e: unknown) => (e as { message?: string } | null)?.message ?? String(e);
/** A fetch that never reached an answer (offline, DNS, reset): the write may or may not have happened. */
const lost = (e: unknown) => /network|fetch|timeout|aborted|Failed to fetch|Network request failed/i.test(msg(e));

export function serverSource(db: RpcClient): DeskSource {
  // every call below names its function and its parameters literally, so the stage-compatibility
  // check proves each one against the database's real signatures and grants at every stage
  const call = async <T>(fn: string, run: () => PromiseLike<{ data: unknown; error: { message?: string; code?: string } | null }>, map: (d: unknown) => T): Promise<Read<T>> => {
    try {
      const { data, error } = await run();
      if (error) return isMissingFunction(error) ? { kind: "unavailable", reason: NOT_YET(fn) } : { kind: "error", message: error.message ?? "error" };
      return { kind: "ok", value: map(data), origin: "server" };
    } catch (e) {
      return { kind: "error", message: msg(e) };
    }
  };
  // Plain table reads (clubs, courts, blocks) are what the website reads; RLS limits them as it does there.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const sb = db as any;
  return {
    origin: "server",
    memberships: () => call("my_clubs", () => db.rpc("my_clubs", {}), (d) => ((d ?? []) as { club_id: string; slug: string; name: string; role: Rank; rank: number; timezone: string; payment_mode: string; published: boolean; is_demo: boolean }[])
      .filter((r) => r.role === "owner" || r.role === "manager" || r.role === "receptionist")
      .map((r) => ({ club_id: r.club_id, slug: r.slug, name: r.name, rank: r.role, level: Number(r.rank), timezone: r.timezone, payment_mode: r.payment_mode, published: !!r.published, is_demo: !!r.is_demo }))),
    async club(clubId) {
      try {
        const [c, k] = await Promise.all([
          sb.from("clubs").select("id, name, timezone, open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, cancel_cutoff_hours, payment_mode").eq("id", clubId).single(),
          sb.from("courts").select("id, name, sport").eq("club_id", clubId).eq("active", true).order("sort"),
        ]);
        if (c.error) return { kind: "error", message: c.error.message };
        if (k.error) return { kind: "error", message: k.error.message };
        return { kind: "ok", value: { club: c.data as DeskClub, courts: (k.data ?? []) as DeskCourt[] }, origin: "server" };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    async day(clubId, fromIso, toIso) {
      const b = await call("desk_bookings", () => db.rpc("desk_bookings", { p_club: clubId, p_from: fromIso, p_to: toIso }), (d) => (d ?? []) as DeskBooking[]);
      if (b.kind !== "ok") return b;
      try {
        const k = await sb.from("blocks").select("id, court_id, start_at, end_at, reason").eq("club_id", clubId).lt("start_at", toIso).gt("end_at", fromIso);
        if (k.error) return { kind: "error", message: k.error.message };
        return { kind: "ok", value: { bookings: b.value, blocks: (k.data ?? []) as DeskBlock[] }, origin: "server" };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    setupPreview: (clubId) => call("club_setup_preview", () => db.rpc("club_setup_preview", { p_club: clubId, p_days: 3 }), (d) => (d ?? []) as PreviewRow[]),
    cancelledDay: (clubId, fromIso, toIso) => call("desk_cancelled_bookings", () => db.rpc("desk_cancelled_bookings", { p_club: clubId, p_from: fromIso, p_to: toIso }), (d) => (d ?? []) as CancelledRow[]),
    contacts: (clubId, ids) => call("club_booking_contacts", () => db.rpc("club_booking_contacts", { p_club: clubId, p_bookings: ids }),
      (d) => Object.fromEntries(((d ?? []) as { booking_id: string; name: string | null; phone: string | null }[]).map((r) => [r.booking_id, { name: r.name, phone: r.phone }]))),
    freeNow: (clubId) => call("club_courts_free_now", () => db.rpc("club_courts_free_now", { p_club: clubId }), (d) => (d ?? []) as FreeNow[]),
    quote: (court, s0, e0) => call("booking_quote", () => db.rpc("booking_quote", { p_court: court, p_start: s0, p_end: e0 }), (d) => {
      const q = (Array.isArray(d) ? d[0] : d) as { court_price?: number; payment_mode?: string } | null;
      if (!q || typeof q.court_price !== "number") throw new Error("bad_quote");
      return { cents: Math.round(q.court_price * 100), mode: q.payment_mode ?? "at_desk" };
    }),
    recentGuests: (clubId, query) => call("club_recent_guests", () => db.rpc("club_recent_guests", { p_club: clubId, p_query: query || null }), (d) => ((d ?? []) as { name: string; phone: string | null }[]).slice(0, 8)),
    async walkIn(w, requestId) {
      try {
        const { data, error } = await db.rpc("staff_book_req", { p_club: w.club, p_court: w.court, p_start: w.start, p_end: w.end, p_name: w.name.trim(), p_phone: w.phone.trim(), p_request: requestId });
        return classify({ data, error });
      } catch (e) {
        return classify({ networkLost: true, error: { message: msg(e) } });
      }
    },
    checkRequest: (clubId, id) => call("desk_request_outcome", () => db.rpc("desk_request_outcome", { p_club: clubId, p_request: id }),
      (d) => (Array.isArray(d) && d.length > 0 && (d[0] as { booking_id?: string }).booking_id ? "landed" : "not_received")),
    withdraw: (clubId, id) => call("desk_withdraw_request", () => db.rpc("desk_withdraw_request", { p_club: clubId, p_request: id }),
      (d) => (Array.isArray(d) && d.length > 0 && (d[0] as { booking_id?: string }).booking_id ? "landed" : "withdrawn")),
    cancel: (id, clubCaused) => call("club_cancel_booking", () => db.rpc("club_cancel_booking", { p_booking: id, p_club_caused: clubCaused }), () => true as const),
    cancelAfterArrival: (id, reason, req) => call("club_cancel_after_arrival", () => db.rpc("club_cancel_after_arrival", { p_booking: id, p_reason: reason, p_request: req }), (d) => {
      const o = (d ?? {}) as Record<string, unknown>;
      if (o.booking !== id) throw new Error("unexpected answer");   // never show a cancellation the answer doesn't name
      const due = o.refund_due_cents;
      return { replayed: o.replayed === true, refund_due_cents: typeof due === "number" && Number.isFinite(due) ? due : null };
    }),
    noShow: (id) => call("mark_no_show", () => db.rpc("mark_no_show", { p_booking: id }), () => true as const),
    hoursOn: (clubId, from, to) => call("club_hours_on", () => db.rpc("club_hours_on", { p_club: clubId, p_from: from, p_to: to }), (d) => rows<HoursRow>(d)),
    marks: (clubId, from, to) => call("desk_marks", () => db.rpc("desk_marks", { p_club: clubId, p_from: from, p_to: to }), (d) => rows<DeskMark>(d)),
    arrive: (id) => call("mark_arrived", () => db.rpc("mark_arrived", { p_booking: id }), () => true as const),
    shorten: (id, s0, e0, price, seen, req) => call("shorten_booking", () => db.rpc("shorten_booking", { p_booking: id, p_start: s0, p_end: e0, p_expected_price: price,
      p_seen_start: seen.start, p_seen_end: seen.end, p_request: req }), (d) => {
      const o = (d ?? {}) as Record<string, unknown>;
      if (typeof o.start_at !== "string" || typeof o.end_at !== "string") throw new Error("unexpected answer");
      return { start_at: o.start_at, end_at: o.end_at, price: Number(o.price), replayed: o.replayed === true };
    }),
    proposeReschedule: (a) => call("propose_reschedule", () => db.rpc("propose_reschedule", { p_booking: a.booking, p_court: a.court, p_start: a.start, p_end: a.end,
      p_expected_price: a.expectedPrice, p_seen_court: a.seen.court, p_seen_start: a.seen.start, p_seen_end: a.seen.end, p_valid_minutes: a.validMinutes, p_request: a.requestId }), (d) => {
      if (typeof d !== "string" || !d) throw new Error("unexpected answer"); return d;
    }),
    withdrawReschedule: (id) => call("withdraw_reschedule", () => db.rpc("withdraw_reschedule", { p_proposal: id }), (d) => String(d ?? "")),
    deskProposals: (clubId) => call("desk_reschedule_proposals", () => db.rpc("desk_reschedule_proposals", { p_club: clubId }), (d) => rows<DeskProposal>(d).map((x) => ({ ...x, price: Number(x.price) }))),
    staffClose: (club, day) => call("club_staff_close", () => db.rpc("club_staff_close", { p_club: club, p_day: day }), (d) => rows<StaffCloseRow>(d).map((r) => {
      const n = (v: unknown) => (v === null || v === undefined ? null : Number(v));
      return { ...r, cash_cents: Number(r.cash_cents), card_cents: Number(r.card_cents), voids_cents: Number(r.voids_cents), refunds_cents: Number(r.refunds_cents),
        refunds_cash_cents: Number(r.refunds_cash_cents), waivers_cents: Number(r.waivers_cents), adjustments_cents: Number(r.adjustments_cents), entries: Number(r.entries),
        drawers: Number(r.drawers), drawers_open: Number(r.drawers_open), float_cents: Number(r.float_cents), expected_cents: n(r.expected_cents), counted_cents: n(r.counted_cents), difference_cents: n(r.difference_cents) };
    })),
    staffCloseCheck: (club, day) => call("club_staff_close_check", () => db.rpc("club_staff_close_check", { p_club: club, p_day: day }), (d) => {
      const o = (d ?? {}) as { reconciled?: unknown; people?: unknown };
      if (typeof o.reconciled !== "boolean") throw new Error("unexpected answer");   // never assume reconciled
      return { reconciled: o.reconciled, people: Number(o.people ?? 0) };
    }),
    notes: (id) => call("booking_notes_list", () => db.rpc("booking_notes_list", { p_booking: id }), (d) => rows<DeskNote>(d).map((n) => ({ ...n, note_id: Number(n.note_id) }))),
    addNote: (id, body, req) => call("add_booking_note", () => db.rpc("add_booking_note", { p_booking: id, p_body: body, p_request: req }), (d) => {
      const n = Number(d); if (!Number.isFinite(n) || n <= 0) throw new Error("unexpected answer"); return n;
    }),
    withdrawNote: (nid) => call("withdraw_booking_note", () => db.rpc("withdraw_booking_note", { p_note: nid }), () => true as const),
    lateArrival: (id, req) => call("register_late_arrival", () => db.rpc("register_late_arrival", { p_booking: id, p_request: req }), (d) => {
      const o = (d ?? {}) as Record<string, unknown>;
      if (typeof o.arrived_at !== "string") throw new Error("unexpected answer");   // never guess an arrival
      return { arrived_at: o.arrived_at, late_minutes: Number(o.late_minutes ?? 0), was_no_show: o.was_no_show === true, replayed: o.replayed === true };
    }),
    undoArrive: (id) => call("undo_arrived", () => db.rpc("undo_arrived", { p_booking: id }), () => true as const),
    undoNoShow: (id) => call("undo_no_show", () => db.rpc("undo_no_show", { p_booking: id }), () => true as const),
    dayVersion: (clubId, from, to) => call("desk_day_version", () => db.rpc("desk_day_version", { p_club: clubId, p_from: from, p_to: to }), (d) => String(d ?? "")),
    find: (clubId, search, offset, limit) => call("club_find_bookings", () => db.rpc("club_find_bookings", { p_club: clubId, p_search: search, p_limit: limit, p_offset: offset }), (d) => rows<FindRow>(d)),
    hoursWeek: (clubId) => call("club_hours_week", () => db.rpc("club_hours_week", { p_club: clubId }), (d) => rows(d)),
    dateExceptions: (clubId) => call("club_date_exceptions", () => db.rpc("club_date_exceptions", { p_club: clubId }), (d) => rows(d)),
    outsideHours: (clubId) => call("club_bookings_outside_hours_list", () => db.rpc("club_bookings_outside_hours_list", { p_club: clubId }), (d) => rows<OutsideRow>(d)),
    setHours: (clubId, weekly, dates, dryRun, ack) => call("club_set_hours", () => db.rpc("club_set_hours", { p_club: clubId, p_weekly: weekly, p_dates: dates, p_dry_run: dryRun, p_ack_bookings: ack }), (d) => rows<OutsideRow>(d)),
    blockSeries: (a) => call("staff_block_series", () => db.rpc("staff_block_series", { p_club: a.p_club, p_courts: a.p_courts, p_isodow: a.p_isodow, p_start: a.p_start, p_end: a.p_end, p_from: a.p_from, p_until: a.p_until, p_reason: a.p_reason, p_dry_run: a.p_dry_run }), (d) => rows<SeriesRow>(d)),
    endBlockSeries: (id, from) => call("staff_end_block_series", () => db.rpc("staff_end_block_series", { p_series: id, p_from: from }), (d) => Number(d ?? 0)),
    seriesList: async (clubId) => {
      // the table the website reads (RLS: receptionist and up at that club)
      try {
        const { data, error } = await sb.from("block_series").select("id, court_ids, isodow, start_min, end_min, from_date, until_date, reason, ended_from").eq("club_id", clubId).order("from_date");
        if (error) return { kind: "error", message: error.message ?? "error" };
        return { kind: "ok", value: rows(data), origin: "server" };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    quoteMove: (id, court, s0, e0) => call("quote_move", () => db.rpc("quote_move", { p_booking: id, p_court: court, p_start: s0, p_end: e0 }),
      (d) => { const q = d as { current: number; new: number }; return { current: Number(q.current), next: Number(q.new) }; }),
    move: (id, court, s0, e0, price, seen) => call("move_booking_priced", () => db.rpc("move_booking_priced", { p_booking: id, p_court: court, p_start: s0, p_end: e0, p_expected_price: price,
      p_seen_court: seen.court, p_seen_start: seen.start, p_seen_end: seen.end }), () => true as const),
    paymentStates: (ids) => call("desk_payment_states", () => db.rpc("desk_payment_states", { p_bookings: ids }),
      (d) => Object.fromEntries(((d ?? []) as { booking_id: string; status: string; kind: string }[]).map((r) => [r.booking_id, { status: r.status, kind: r.kind }]))),
    closeCourt: (clubId, courtId, s, e, reason) => call("staff_block", () => db.rpc("staff_block", { p_club: clubId, p_court: courtId, p_start: s, p_end: e, p_reason: reason }), (d) => String(d)),
    async closure(clubId, blockId) {
      try {
        const r = await sb.from("blocks").select("id, court_id, start_at, end_at, reason").eq("id", blockId).eq("club_id", clubId).maybeSingle();
        if (r.error) return { kind: "error", message: r.error.message ?? "error" };
        if (!r.data) return { kind: "ok", value: null, origin: "server" };
        // series_id exists from the weekly-closure draft on; reading it separately keeps the details usable without it
        const w = await sb.from("blocks").select("series_id").eq("id", blockId).maybeSingle();
        const weekly = w.error ? null : !!(w.data as { series_id?: string | null } | null)?.series_id;
        return { kind: "ok", value: { ...(r.data as DeskBlock), weekly }, origin: "server" };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    async reopenCourt(clubId, blockId) {
      try {
        const r = await sb.from("blocks").delete().eq("id", blockId).eq("club_id", clubId).select("id");
        if (r.error) return { kind: "error", message: r.error.message ?? "error" };
        if ((r.data ?? []).length === 1) return { kind: "ok", value: "removed" as const, origin: "server" };
        const still = await sb.from("blocks").select("id").eq("id", blockId).maybeSingle();
        if (still.error) return { kind: "error", message: still.error.message ?? "error" };
        if (still.data) return { kind: "error", message: "forbidden" };
        // Not visible is not proof it is gone: staff read blocks only while they are staff (0068). An account removed
        // from the club sees nothing, so its membership is read afresh before "already reopened" is said (14 Dec, WS4).
        const mine = await db.rpc("my_clubs", {});
        if (mine.error) return { kind: "error", message: mine.error.message ?? "error" };
        const staff = ((mine.data ?? []) as { club_id: string }[]).some((m) => m.club_id === clubId);
        return staff ? { kind: "ok", value: "already_gone" as const, origin: "server" } : { kind: "error", message: "forbidden" };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    overview: (clubId, day) => call("club_overview", () => db.rpc("club_overview", { p_club: clubId, p_day: day }), (d) => v1<Overview>(d)),
    usage: (clubId, from, to, court, sport) => call("club_usage_report", () => db.rpc("club_usage_report", { p_club: clubId, p_from: from, p_to: to, p_court: court ?? null, p_sport: sport ?? null }), (d) => v1<UsageReport>(d)),
    period: (clubId, from, to) => call("club_period_report", () => db.rpc("club_period_report", { p_club: clubId, p_from: from, p_to: to }), (d) => rows<PeriodRow>(d)),
    periodTotals: (clubId, from, to) => call("club_period_totals", () => db.rpc("club_period_totals", { p_club: clubId, p_from: from, p_to: to }), (d) => rows<PeriodTotals>(d)[0] ?? null),
    moneyDay: (clubId, day) => call("club_money_day", () => db.rpc("club_money_day", { p_club: clubId, p_day: day }), (d) => rows<MoneyRow>(d)),
    cashSession: (clubId) => call("my_cash_session", () => db.rpc("my_cash_session", { p_club: clubId }), (d) => rows<CashSession>(d)[0] ?? null),
    openCash: (clubId, cents) => call("open_cash_session", () => db.rpc("open_cash_session", { p_club: clubId, p_float_cents: cents }), (d) => String(d)),
    closeCash: (session, counted, note) => call("close_cash_session", () => db.rpc("close_cash_session", { p_session: session, p_counted_cents: counted, p_note: note }), (d) => Number(d)),
    async recordPayment(booking, cents, method, id, seen, rev) {
      try {
        const { data, error } = await db.rpc("record_reception_payment", { p_booking: booking, p_amount_cents: cents, p_method: method, p_request: id,
          p_seen_outstanding_cents: seen, p_seen_ledger_rev: rev });
        return { data, error, networkLost: !!error && lost(error) };
      } catch (e) {
        return { networkLost: true, error: { message: msg(e) } };
      }
    },
    customers: (clubId, search, offset = 0) => call("club_customers", () => db.rpc("club_customers", { p_club: clubId, p_search: search || null, p_limit: CUSTOMER_PAGE, p_offset: offset }),
      (d) => { const r = rows<Customer & { total_matches: number | string }>(d); return { rows: r.map(({ total_matches: _t, ...c }) => c as Customer), total: r.length ? Number(r[0].total_matches) : 0 }; }),
    ledger: (bookingId, offset = 0) => call("club_booking_ledger", () => db.rpc("club_booking_ledger", { p_booking: bookingId, p_limit: LEDGER_PAGE, p_offset: offset }),
      (d) => { const r = rows<LedgerEntry & { total_matches: number | string }>(d);
        return { rows: r.map(({ total_matches: _t, ...e }) => ({ ...e, entry_id: Number(e.entry_id), amount_cents: Number(e.amount_cents), reverses_entry: e.reverses_entry === null ? null : Number(e.reverses_entry),
          reversed_by_entry: e.reversed_by_entry === null ? null : Number(e.reversed_by_entry) })), total: r.length ? Number(r[0].total_matches) : 0, ledgerRev: r.length ? Number(r[0].ledger_rev) : null }; }),
    attendance: (bookingId) => call("club_booking_attendance", () => db.rpc("club_booking_attendance", { p_booking: bookingId }), (d) => rows<AttendanceRow>(d)),
    async voidPayment(entryId, reason, requestId) {
      try {
        const { data, error } = await db.rpc("void_reception_payment", { p_entry: entryId, p_reason: reason, p_request: requestId });
        if (error) return lost(error) ? { kind: "error", message: error.message ?? "network", networkLost: true } : { kind: "error", message: error.message ?? "error" };
        if (data === null || data === undefined || !Number.isFinite(Number(data))) return { kind: "error", message: "unexpected_answer", networkLost: true };
        return { kind: "ok", value: Number(data), origin: "server" };
      } catch (e) {
        return { kind: "error", message: msg(e), networkLost: true };
      }
    },
    onboarding: (clubId) => call("club_onboarding_status", () => db.rpc("club_onboarding_status", { p_club: clubId }), (d) => rows<OnboardingRow>(d)),
    readiness: (clubId) => call("club_readiness", () => db.rpc("club_readiness", { p_club: clubId }), (d) => rows<ReadinessItem>(d)),
    customerBookings: (clubId, key, offset = 0) => call("club_customer_bookings", () => db.rpc("club_customer_bookings", { p_club: clubId, p_customer: key, p_limit: CUSTOMER_PAGE, p_offset: offset }),
      (d) => { const r = rows<CustomerBooking & { total_matches: number | string }>(d); return { rows: r.map(({ total_matches: _t, ...b }) => b as CustomerBooking), total: r.length ? Number(r[0].total_matches) : 0 }; }),
    async team(clubId) {
      const list = await call("club_staff_list", () => db.rpc("club_staff_list", { p_club: clubId }), (d) => rows<{ profile_id: string; name: string | null; email: string | null }>(d));
      if (list.kind !== "ok") return list;
      try {
        const r = await sb.from("club_staff").select("profile_id, role").eq("club_id", clubId);
        if (r.error) return { kind: "error", message: r.error.message };
        const role = new Map(((r.data ?? []) as { profile_id: string; role: Rank }[]).map((x) => [x.profile_id, x.role]));
        return { kind: "ok", origin: "server", value: list.value.map((m) => ({ ...m, role: role.get(m.profile_id) ?? null })) };
      } catch (e) { return { kind: "error", message: msg(e) }; }
    },
    invitations: (clubId) => call("club_invitations_list", () => db.rpc("club_invitations_list", { p_club: clubId }), (d) => rows<Invitation>(d)),
    invite: (clubId, role, note) => call("create_club_invitation", () => db.rpc("create_club_invitation", { p_club: clubId, p_role: role, p_note: note }), (d) => {
      if (typeof d !== "string" || !/^[0-9a-f]{64}$/.test(d)) throw new Error("bad_answer");
      return d;
    }),
    decideInvitation: (id, what) => what === "revoke"
      ? call("revoke_club_invitation", () => db.rpc("revoke_club_invitation", { p_invitation: id }), (d) => String(d))
      : call("confirm_club_invitation", () => db.rpc("confirm_club_invitation", { p_invitation: id, p_confirm: what === "confirm" }), (d) => String(d)),
    changeMember: (clubId, who, what) => what === "remove"
      ? call("club_remove_member", () => db.rpc("club_remove_member", { p_club: clubId, p_subject: who }), (d) => String(d))
      : call("club_set_role", () => db.rpc("club_set_role", { p_club: clubId, p_subject: who, p_role: what }), (d) => String(d)),
    acceptInvitation: (token) => call("accept_club_invitation", () => db.rpc("accept_club_invitation", { p_token: token }), (d) => d as { status: string; club: string }),
  };
}

export { lost as isLostAnswer };
