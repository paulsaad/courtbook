import { formatInTimeZone } from "date-fns-tz";
import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { REFUND_DUE_NOTE, refundLines, type MoneyRow } from "@shared/checkoutTerms";
import { isMissingFunction } from "./safety";

export type BookingDetail = {
  id: string; club_id: string; status: string; start_at: string; end_at: string; price_usd: number | null; fee_usd: number | null;
  hold_expires_at?: string | null;
  club: { name: string; slug: string; timezone: string; cancel_cutoff_hours: number; location_url: string | null; payment_mode: string | null; lat?: number | string | null; lng?: number | string | null };
  court: { name: string; sport: string } | null;
};

/** One of the player's own bookings (row-level security returns only their own). */
export function useBooking(id: string | undefined) {
  return useQuery({
    queryKey: ["booking", id],
    enabled: !!id,
    queryFn: async () => {
      const { data, error } = await supabase
        .from("bookings")
        .select("id, club_id, status, start_at, end_at, hold_expires_at, price_usd, fee_usd, clubs(name, slug, timezone, cancel_cutoff_hours, location_url, payment_mode, lat, lng), courts!bookings_court_id_fkey(name, sport)")
        .eq("id", id!)
        .maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const d = data as unknown as Record<string, unknown>;
      return { ...(d as object), club: d.clubs, court: d.courts } as unknown as BookingDetail;
    },
  });
}

export type AgendaRow = {
  kind: "booking" | "match"; id: string; start_at: string; end_at: string | null; club_name: string; club_slug: string;
  timezone: string; title: string | null; status: string; role: string | null;
};

export const agendaKey = ["my-agenda"] as const;
/**
 * `live` (Home's Messages icon and the Messages inbox, review 5 Dec): who may chat in which game changes on other
 * devices (accepted, removed, left, cancelled), so those screens read the agenda again every 60 s while shown and on
 * every return to the app, not only on a pull.
 */
export function useAgenda(enabled: boolean, { live = false }: { live?: boolean } = {}) {
  return useQuery({
    queryKey: agendaKey,
    enabled,
    ...(live ? { refetchInterval: 60_000, refetchOnWindowFocus: "always" as const, staleTime: 30_000 } : {}),
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_agenda");
      if (error) throw error;
      return (data ?? []) as AgendaRow[];
    },
  });
}

/** Free cancellation ends cancel_cutoff_hours before the start — the same rule cancel_booking applies. */
export function cancellation(startAt: string, cutoffHours: number, now = Date.now()) {
  const cutoffAt = new Date(Date.parse(startAt) - cutoffHours * 3_600_000);
  return { cutoffAt, free: cutoffAt.getTime() > now };
}

/**
 * How a row in Bookings shows its state: one colour AND one word, never colour alone.
 *   confirmed (green)  — an upcoming confirmed booking, or an upcoming game you are in or organise
 *   waiting   (amber)  — an upcoming game whose organiser has not accepted you yet
 *   cancelled (red)    — cancelled booking or game (danger red, not the brand red)
 *   past      (neutral)— finished, or marked a no-show by the club
 *   unknown   (neutral)— any status or role this version does not know: "See details", never green
 * Green is given only for exact known values, so a status added later can never read as confirmed.
 * Display only: it reads the status the database returns and changes nothing.
 */
export type RowTone = "confirmed" | "waiting" | "cancelled" | "past";
const UNKNOWN = { tone: "past", label: "See details" } as const;
const GAME_STATUSES = new Set(["open", "closed"]);
export function rowStatus(r: AgendaRow, now = Date.now()): { tone: RowTone; label: string } {
  if (r.status === "cancelled") return { tone: "cancelled", label: "Cancelled" };
  const ended = Date.parse(r.end_at ?? r.start_at) <= now;
  if (r.kind === "booking") {
    if (r.status === "no_show") return { tone: "past", label: "No-show" };
    if (r.status !== "confirmed") return UNKNOWN;
    return ended ? { tone: "past", label: "Completed" } : { tone: "confirmed", label: "Confirmed" };
  }
  if (!GAME_STATUSES.has(r.status)) return UNKNOWN;
  if (ended) return { tone: "past", label: "Played" };
  if (r.role === "organizer") return { tone: "confirmed", label: "You're organising" };
  if (r.role === "accepted") return { tone: "confirmed", label: "Joined" };   // agreed terms (Paul, 4 Dec)
  if (r.role === "pending") return { tone: "waiting", label: "Requested" };   // the website's word (design standards v1)
  return UNKNOWN;
}

export function splitAgenda(rows: AgendaRow[], now = Date.now()) {
  const end = (r: AgendaRow) => Date.parse(r.end_at ?? r.start_at);
  // a no-show is over even while its slot is still running (same rule as the website's /me, #235)
  const live = (r: AgendaRow) => end(r) > now && r.status !== "cancelled" && r.status !== "no_show";
  const upcoming = rows.filter(live).sort((a, b) => Date.parse(a.start_at) - Date.parse(b.start_at));
  const past = rows.filter((r) => !live(r)).sort((a, b) => Date.parse(b.start_at) - Date.parse(a.start_at));
  return { upcoming, past };
}

/** The payment behind a booking at a club that takes payment in the app (none for pay-at-the-club). */
/** The player's own payment row for a booking. kind: 'fee_only' (Model 2: only the CourtBook fee online, M12.1) or
 *  'court_and_fee' (Model 1 demo clubs). provider 'simulated' means no real money. */
export type BookingPayment = { id: string; status: string; total_usd: number | null; kind: "fee_only" | "court_and_fee" | string; provider: string };
export function usePayment(bookingId: string | undefined) {
  return useQuery({
    queryKey: ["payment", bookingId],
    enabled: !!bookingId,
    queryFn: async () => {
      // "*", not a column list: `kind` exists only from 0105 on, and naming it would break this screen against a database
      // without it (Model 1 demo bookings). Missing → "court_and_fee", the only kind before 0105.
      const { data, error } = await supabase.from("payments").select("*").eq("booking_id", bookingId!).maybeSingle();
      if (error) throw error;
      if (!data) return null;
      const r = data as Record<string, unknown>;
      return { id: String(r.id), status: String(r.status), total_usd: r.total_usd == null ? null : Number(r.total_usd),
        kind: typeof r.kind === "string" ? r.kind : "court_and_fee", provider: String(r.provider ?? "") } as BookingPayment;
    },
  });
}

/**
 * Money owed back and refunded on the player's own booking (my_booking_money, 0114): one row per currency
 * {currency, kept, owed_back, refunded}; no rows = nothing on record. Amounts in different currencies are never added
 * and never assumed to be USD. The function missing (a database before 0114) → "unavailable" (nothing is shown); any
 * other failure is an error, so the screen says it couldn't check — never "nothing owed".
 */
export type BookingMoneyRead = { kind: "unavailable" } | { kind: "ok"; rows: MoneyRow[] };
type MoneyRpc = (args: { p_booking: string }) => PromiseLike<{ data: unknown; error: unknown }>;
export async function fetchBookingMoney(bookingId: string, rpc: MoneyRpc = (args) => supabase.rpc("my_booking_money", { p_booking: args.p_booking })): Promise<BookingMoneyRead> {
  const { data, error } = await rpc({ p_booking: bookingId });
  if (error) { if (isMissingFunction(error)) return { kind: "unavailable" }; throw error; }
  const list = (Array.isArray(data) ? data : data ? [data] : []) as Record<string, unknown>[];
  const rows: MoneyRow[] = [];
  for (const r of list) {
    const currency = typeof r.currency === "string" && r.currency.trim() ? r.currency.trim() : null;
    const kept = Number(r.kept ?? 0), owedBack = Number(r.owed_back ?? 0), refunded = Number(r.refunded ?? 0);
    // a row without its currency, or with an amount that isn't a number, can't be shown truthfully: an error, not zero
    if (!currency || ![kept, owedBack, refunded].every(Number.isFinite)) throw new Error("my_booking_money: unreadable row");
    rows.push({ currency, kept, owedBack, refunded });
  }
  return { kind: "ok", rows };
}
export function useBookingMoney(bookingId: string | undefined) {
  return useQuery({ queryKey: ["booking-money", bookingId], enabled: !!bookingId, queryFn: () => fetchBookingMoney(bookingId!) });
}

export const REFUND_CHECK_FAILED = { label: "Refunds", value: "Couldn't check", note: "We couldn't check for a refund due on this booking. Open it again to check." };
/** The refund rows shown on a booking, whatever its status: one per currency and kind (due / refunded); "couldn't
 *  check" when the read failed; nothing while loading or before 0114. */
export function refundRows(read: "loading" | "failed" | "ready", r: BookingMoneyRead | undefined): { label: string; value: string; note?: string }[] {
  if (read === "failed") return [REFUND_CHECK_FAILED];
  if (read === "loading" || !r || r.kind === "unavailable") return [];
  return refundLines(r.rows).map((l) => ({ label: l.label, value: l.amount, note: l.label === "Refund due to you" ? REFUND_DUE_NOTE : undefined }));
}


/**
 * A court booking's own terms for its agenda line. What it says about money comes from THE BOOKING'S OWN payment record,
 * as the booking page does (review of #234, 5 Dec), never from the club's current payment mode, which may have changed
 * since the booking was made:
 *  - no payment record (read successfully): the court is paid at the club ("at_club");
 *  - a fee_only record with the booking's own fee above $0 and status "paid": the court is paid at the club and the
 *    MatchSlot booking fee was taken online ("fee_only"). A record existing is not proof of payment: any other status
 *    (pending, failed, expired, refund_due, refunded, or one added later) says nothing about the fee ("fee_unsettled":
 *    the court is still paid at the club). With a $0 fee nothing was kept, so it reads as "at_club" (as on the website);
 *  - any other record: paid in the app ("online");
 *  - the payment records could not be read: "unknown", and the line makes no payment claim.
 */
export type CourtPay = "at_club" | "fee_only" | "fee_unsettled" | "online" | "unknown";
export type CourtTerms = { price: number | null; cutoffHours: number; pay: CourtPay };

export function useCourtTerms(ids: string[]) {
  const key = [...ids].sort().join(",");
  return useQuery({
    queryKey: ["my-agenda", "court-terms", key], // under my-agenda: every agenda refresh (payment, cancel, reserve) refreshes these too
    enabled: ids.length > 0,
    staleTime: 60_000,
    queryFn: async (): Promise<Record<string, CourtTerms>> => {
      const { data, error } = await supabase.from("bookings").select("id, price_usd, fee_usd, clubs(cancel_cutoff_hours)").in("id", ids);
      if (error) throw error;
      // the payment records, read on their own: a failed read leaves every line without a payment claim. "*" as usePayment
      // does: `kind` exists only from 0105 on; missing = "court_and_fee" (paid in the app).
      const pays = await supabase.from("payments").select("*").in("booking_id", ids);
      const kinds = pays.error ? null : new Map(((pays.data ?? []) as Record<string, unknown>[]).map((p) =>
        [String(p.booking_id), { kind: typeof p.kind === "string" ? p.kind : "court_and_fee", paid: p.status === "paid" }]));
      const out: Record<string, CourtTerms> = {};
      for (const r of (data ?? []) as unknown as { id: string; price_usd: number | string | null; fee_usd: number | string | null; clubs: { cancel_cutoff_hours: number } | null }[]) {
        if (!r.clubs) continue;
        const price = r.price_usd == null || r.price_usd === "" ? null : Number(r.price_usd);
        const rec = kinds?.get(r.id);
        const pay: CourtPay = !kinds ? "unknown" : rec === undefined ? "at_club"
          : rec.kind === "fee_only" ? (!(Number(r.fee_usd ?? 0) > 0) ? "at_club" : rec.paid ? "fee_only" : "fee_unsettled")
          : "online";
        out[r.id] = { price: price != null && Number.isFinite(price) ? price : null, cutoffHours: r.clubs.cancel_cutoff_hours, pay };
      }
      return out;
    },
  });
}

const money = (n: number) => `$${n % 1 === 0 ? n : n.toFixed(2)}`;

/**
 * The agenda line of an upcoming court booking (same wording as the website):
 *  - at_club: "Pay $30 at the club · free cancellation until Fri 14:00" ("Pay at the club" without a known price, never $0);
 *  - fee_only: "Pay $30 at the club · court free to cancel until Fri 14:00 · booking fee not refunded if you cancel"
 *    (the fee IS refunded if the club cancels, so the words name the player's own cancellation);
 *  - fee_unsettled: "Pay $30 at the club · court free to cancel until Fri 14:00" (no claim about the fee);
 *  - online: "Free cancellation until Fri 14:00" (the booking page has the payment record);
 *  - unknown: "Court free to cancel until Fri 14:00", with no claim about paying or refunds.
 */
export function courtLine(r: Pick<AgendaRow, "start_at" | "timezone">, t: CourtTerms | undefined, now: number): string | null {
  if (!t) return null;
  const atClub = t.pay === "at_club" || t.pay === "fee_only" || t.pay === "fee_unsettled";
  const pay = atClub ? (t.price != null && t.price > 0 ? `Pay ${money(t.price)} at the club` : "Pay at the club") : null;
  const cutoff = new Date(new Date(r.start_at).getTime() - t.cutoffHours * 3600_000);
  const until = formatInTimeZone(cutoff, r.timezone, "EEE HH:mm");
  const open = cutoff.getTime() > now;
  const courtOnly = t.pay === "fee_only" || t.pay === "fee_unsettled" || t.pay === "unknown";
  const cancel = courtOnly
    ? (open ? `court free to cancel until ${until}` : "inside the court's cancellation cutoff")
    : (open ? `free cancellation until ${until}` : "inside the cancellation cutoff");
  const parts = [pay, cancel, t.pay === "fee_only" ? "booking fee not refunded if you cancel" : null].filter(Boolean) as string[];
  const line = parts.join(" · ");
  return line.charAt(0).toUpperCase() + line.slice(1);
}
