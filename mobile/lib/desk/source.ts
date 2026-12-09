import { isMissingFunction } from "../missingFunction";
import { classify, type Outcome, type WalkIn } from "./walkIn";
import type { Dashboard, DaySummary, DeskBlock, DeskBooking, DeskClub, DeskCourt, FreeNow, Membership, Method, Origin } from "./types";

/**
 * Everything the club workspace reads or asks, behind one interface with two implementations:
 *   server  — the database functions the website calls (Main's native contract). Where a function does not exist yet
 *             (memberships, booking search, dashboard, reception money), the answer is "unavailable" and the screen
 *             says so; nothing is invented and nothing is computed on the phone instead.
 *   sample  — a synthetic club for review and screenshots (sample.ts), every screen labelled "Sample data". It is
 *             offered only in test builds and never sends anything anywhere.
 */
export type Read<T> = { kind: "ok"; value: T; origin: Origin } | { kind: "unavailable"; reason: string } | { kind: "error"; message: string };

export interface DeskSource {
  origin: Origin;
  memberships(): Promise<Read<Membership[]>>;
  club(clubId: string): Promise<Read<{ club: DeskClub; courts: DeskCourt[] }>>;
  day(clubId: string, fromIso: string, toIso: string): Promise<Read<{ bookings: DeskBooking[]; blocks: DeskBlock[] }>>;
  contacts(clubId: string, bookingIds: string[]): Promise<Read<Record<string, { name: string | null; phone: string | null }>>>;
  freeNow(clubId: string): Promise<Read<FreeNow[]>>;
  find(clubId: string, query: string, fromIso: string, toIso: string): Promise<Read<DeskBooking[]>>;
  /** The server's price for this court and period (booking_quote, 0130), in cents. Never computed on the phone. */
  quote(courtId: string, startIso: string, endIso: string): Promise<Read<{ cents: number; mode: string }>>;
  recentGuests(clubId: string, query: string): Promise<Read<{ name: string; phone: string | null }[]>>;
  walkIn(w: WalkIn, requestId: string): Promise<Outcome>;
  checkRequest(clubId: string, requestId: string): Promise<Read<"landed" | "not_received">>;
  withdraw(clubId: string, requestId: string): Promise<Read<"withdrawn" | "landed">>;
  cancel(bookingId: string, clubCaused: boolean): Promise<Read<true>>;
  noShow(bookingId: string): Promise<Read<true>>;
  /** quote_move (0091): the price before and after a move, decided by the server. */
  quoteMove(bookingId: string, courtId: string, startIso: string, endIso: string): Promise<Read<{ current: number; next: number }>>;
  /** move_booking_priced (0099): moves only if the booking is still where the desk saw it, at the price shown. */
  move(bookingId: string, courtId: string, startIso: string, endIso: string, expectedPrice: number, seen: { court: string; start: string; end: string }): Promise<Read<true>>;
  paymentStates(bookingIds: string[]): Promise<Read<Record<string, { status: string; kind: string }>>>;
  closeCourt(clubId: string, courtId: string, startIso: string, endIso: string, reason: string): Promise<Read<string>>;
  dashboard(clubId: string, fromIso: string, toIso: string): Promise<Read<Dashboard>>;
  moneyDay(clubId: string, day: string): Promise<Read<DaySummary>>;
  recordPayment(clubId: string, bookingId: string, method: Method, amountCents: number, requestId: string): Promise<Read<{ entry_id: string; replayed: boolean }>>;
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

const NOT_YET = (fn: string) => `Not available yet: the server has no ${fn} (Main's 0.9.0 club contract).`;
const msg = (e: unknown) => (e as { message?: string } | null)?.message ?? String(e);
/** A fetch that never reached an answer (offline, DNS, reset): the write may or may not have happened. */
const lost = (e: unknown) => /network|fetch|timeout|aborted|Failed to fetch|Network request failed/i.test(msg(e));

export function serverSource(db: RpcClient): DeskSource {
  // every call below names its function and parameters literally (db.rpc("name", {...})) so the stage-compatibility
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
    memberships: () => call("my_club_memberships", () => db.rpc("my_club_memberships", {}), (d) => (d as Membership[]) ?? []),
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
    contacts: (clubId, ids) => call("club_booking_contacts", () => db.rpc("club_booking_contacts", { p_club: clubId, p_bookings: ids }),
      (d) => Object.fromEntries(((d ?? []) as { booking_id: string; name: string | null; phone: string | null }[]).map((r) => [r.booking_id, { name: r.name, phone: r.phone }]))),
    freeNow: (clubId) => call("club_courts_free_now", () => db.rpc("club_courts_free_now", { p_club: clubId }), (d) => (d ?? []) as FreeNow[]),
    find: (clubId, query, fromIso, toIso) => call("desk_find_bookings", () => db.rpc("desk_find_bookings", { p_club: clubId, p_query: query, p_from: fromIso, p_to: toIso }), (d) => (d ?? []) as DeskBooking[]),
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
    noShow: (id) => call("mark_no_show", () => db.rpc("mark_no_show", { p_booking: id }), () => true as const),
    quoteMove: (id, court, s0, e0) => call("quote_move", () => db.rpc("quote_move", { p_booking: id, p_court: court, p_start: s0, p_end: e0 }),
      (d) => { const q = d as { current: number; new: number }; return { current: Number(q.current), next: Number(q.new) }; }),
    move: (id, court, s0, e0, price, seen) => call("move_booking_priced", () => db.rpc("move_booking_priced", { p_booking: id, p_court: court, p_start: s0, p_end: e0, p_expected_price: price,
      p_seen_court: seen.court, p_seen_start: seen.start, p_seen_end: seen.end }), () => true as const),
    paymentStates: (ids) => call("desk_payment_states", () => db.rpc("desk_payment_states", { p_bookings: ids }),
      (d) => Object.fromEntries(((d ?? []) as { booking_id: string; status: string; kind: string }[]).map((r) => [r.booking_id, { status: r.status, kind: r.kind }]))),
    closeCourt: (clubId, courtId, s, e, reason) => call("staff_block", () => db.rpc("staff_block", { p_club: clubId, p_court: courtId, p_start: s, p_end: e, p_reason: reason }), (d) => String(d)),
    dashboard: (clubId, s, e) => call("club_dashboard", () => db.rpc("club_dashboard", { p_club: clubId, p_from: s, p_to: e }), (d) => d as Dashboard),
    moneyDay: (clubId, day) => call("club_money_day", () => db.rpc("club_money_day", { p_club: clubId, p_day: day }), (d) => d as DaySummary),
    recordPayment: (clubId, bookingId, method, cents, id) =>
      call("record_reception_payment", () => db.rpc("record_reception_payment", { p_club: clubId, p_booking: bookingId, p_method: method, p_amount_cents: cents, p_request: id }),
        (d) => d as { entry_id: string; replayed: boolean }),
  };
}

export { lost as isLostAnswer };
