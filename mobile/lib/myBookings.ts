/**
 * M1 (security defect, 0.8.0): the player's OWN bookings and payments, read only through owner-only server functions.
 *
 * Before 0.8.0 the personal screens (booking details, payment, "Post a game" picker, the court terms on Bookings) read
 * the `bookings` and `payments` tables directly. Row-level security then also returned other players' bookings to club
 * staff and admins, so those screens could show and act on bookings that were not theirs. From 0.8.0:
 *
 *  - every personal read goes through `my_booking`, `my_booking_payment`, `my_postable_bookings` or
 *    `my_bookings_money`, which filter by the caller INSIDE the server (`auth.uid()`); another player's id returns
 *    nothing, never an error that reveals the booking exists;
 *  - the app ALSO checks the owner field of every row against the signed-in account (defence in depth: a forged or
 *    mis-shaped answer with another player's row is refused, never shown);
 *  - a missing function (a database without M1-expand) fails closed: the screen says it couldn't load. There is no
 *    fallback to the tables;
 *  - every query key carries the account id, so an answer can never be shown to another account.
 *
 * Client filtering is not the security boundary (Paul, 6 Dec): the server functions and, after M1-restrict, the
 * owner-only table policies and the owner-only `cancel_booking` are. This module only makes the app use them.
 */
import { isMissingFunction } from "./safety";

/**
 * One server function, already bound to its name: the callers pass `(a) => supabase.rpc("my_booking", { p_booking: a.p_booking })`
 * and so on, so every call site names its function literally (stage-compat checks each against the database).
 */
export type Call<A extends Record<string, unknown> = Record<string, unknown>> = (args: A) => PromiseLike<{ data: unknown; error: unknown }>;

/** The answer did not come from a database with the M1 functions, or was not shaped as agreed: never shown. */
export class OwnerReadError extends Error {
  constructor(readonly reason: "unavailable" | "unreadable" | "not_owner", fn: string) {
    super(`${fn}: ${reason}`);
    this.name = "OwnerReadError";
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === "object" && v !== null && !Array.isArray(v);
const str = (v: unknown) => (typeof v === "string" && v ? v : null);

async function call<A extends Record<string, unknown>>(rpc: Call<A>, fn: string, args: A): Promise<unknown> {
  const { data, error } = await rpc(args);
  if (error) {
    if (isMissingFunction(error)) throw new OwnerReadError("unavailable", fn);
    throw error;
  }
  return data;
}

/**
 * A row is used only if its owner field names the signed-in account. Another account's row means the server answered
 * something it must not: it is refused as a whole (never filtered and shown in part), so the screen shows an error.
 */
function owned(row: unknown, field: string, userId: string, fn: string): Obj {
  if (!isObj(row)) throw new OwnerReadError("unreadable", fn);
  const owner = str(row[field]);
  if (!owner) throw new OwnerReadError("unreadable", fn);
  if (owner !== userId) throw new OwnerReadError("not_owner", fn);
  return row;
}

const list = (data: unknown, fn: string): unknown[] => {
  if (data == null) return [];
  if (!Array.isArray(data)) throw new OwnerReadError("unreadable", fn);
  return data;
};

// ---------------------------------------------------------------------------------------------------------------------
// Shapes: docs/notifications/CONTRACT-080.md §1 (Main, binding). Set-returning functions: PostgREST answers a list;
// "0 or 1 row" functions are read as at most one row. Every row carries its owner column (player_id, or profile_id for
// payments), which the app checks against the signed-in account.

/** At most one row: a list of 0 or 1 (a single object is accepted too); more than one is unreadable. */
function oneRow(data: unknown, fn: string): unknown | null {
  if (data == null) return null;
  if (!Array.isArray(data)) return data;
  if (data.length > 1) throw new OwnerReadError("unreadable", fn);
  return data[0] ?? null;
}
const num = (v: unknown) => (v == null || v === "" ? null : Number(v));

export type MyBooking = {
  id: string; club_id: string; status: string; start_at: string; end_at: string; price_usd: number | null; fee_usd: number | null;
  hold_expires_at?: string | null;
  club: { name: string; slug: string; timezone: string; cancel_cutoff_hours: number; location_url: string | null; payment_mode: string | null; lat?: number | string | null; lng?: number | string | null };
  court: { name: string; sport: string } | null;
};

/** `my_booking(p_booking)`: one of the caller's own bookings, or null (not theirs, or no such booking: the same answer). */
export async function fetchMyBooking(rpc: Call<{ p_booking: string }>, userId: string, bookingId: string): Promise<MyBooking | null> {
  const fn = "my_booking";
  const row = oneRow(await call(rpc, fn, { p_booking: bookingId }), fn);
  if (row == null) return null;
  const r = owned(row, "player_id", userId, fn);
  if (str(r.id) !== bookingId || !str(r.status) || !str(r.start_at) || !str(r.end_at)) throw new OwnerReadError("unreadable", fn);
  return {
    id: bookingId, club_id: String(r.club_id ?? ""), status: String(r.status), start_at: String(r.start_at), end_at: String(r.end_at),
    hold_expires_at: (r.hold_expires_at as string | null | undefined) ?? null,
    price_usd: num(r.price_usd), fee_usd: num(r.fee_usd),
    club: {
      name: String(r.club_name ?? ""), slug: String(r.club_slug ?? ""), timezone: str(r.club_timezone) ?? "Asia/Beirut",
      cancel_cutoff_hours: Number(r.club_cancel_cutoff_hours ?? 0), location_url: (r.club_location_url as string | null) ?? null,
      payment_mode: (r.club_payment_mode as string | null) ?? null, lat: (r.club_lat as number | string | null) ?? null, lng: (r.club_lng as number | string | null) ?? null,
    },
    court: str(r.court_sport) || str(r.court_name) ? { name: String(r.court_name ?? ""), sport: String(r.court_sport ?? "") } : null,
  };
}

/** The player's own payment row. kind 'fee_only' (Model 2) or 'court_and_fee' (Model 1); provider 'simulated' = no real money. */
export type MyPayment = { id: string; status: string; total_usd: number | null; kind: "fee_only" | "court_and_fee" | string; provider: string };

/** `my_booking_payment(p_booking)`: the payment of one of the caller's own bookings, or null (none, or not theirs). */
export async function fetchMyPayment(rpc: Call<{ p_booking: string }>, userId: string, bookingId: string): Promise<MyPayment | null> {
  const fn = "my_booking_payment";
  const row = oneRow(await call(rpc, fn, { p_booking: bookingId }), fn);
  if (row == null) return null;
  const r = owned(row, "profile_id", userId, fn);
  if (!str(r.id) || !str(r.status) || str(r.booking_id) !== bookingId) throw new OwnerReadError("unreadable", fn);
  return { id: String(r.id), status: String(r.status), total_usd: num(r.total_usd), kind: str(r.kind) ?? "court_and_fee", provider: String(r.provider ?? "") };
}

export type MyPostable = {
  id: string; clubId: string; clubName: string; timezone: string; courtName: string | null; sport: string;
  startAt: string; endAt: string; gameId: string | null;
};

/** `my_postable_bookings()`: the caller's own confirmed upcoming bookings, each with the live game on it, if any. */
export async function fetchMyPostable(rpc: Call<Record<string, never>>, userId: string): Promise<MyPostable[]> {
  const fn = "my_postable_bookings";
  const rows = list(await call(rpc, fn, {}), fn).map((x) => owned(x, "player_id", userId, fn));
  const out: MyPostable[] = [];
  for (const r of rows) {
    if (!str(r.id) || !str(r.start_at) || !str(r.end_at)) throw new OwnerReadError("unreadable", fn);
    if (!str(r.court_sport)) continue;   // a booking without a sport can't carry a game (as before)
    out.push({
      id: String(r.id), clubId: String(r.club_id ?? ""), clubName: String(r.club_name ?? ""), timezone: str(r.club_timezone) ?? "Asia/Beirut",
      courtName: str(r.court_name), sport: String(r.court_sport), startAt: String(r.start_at), endAt: String(r.end_at),
      gameId: str(r.game_id),
    });
  }
  return out.sort((a, b) => Date.parse(a.startAt) - Date.parse(b.startAt));
}

export type MyMoneyRow = { id: string; price_usd: number | null; fee_usd: number | null; cancel_cutoff_hours: number; payment: { kind: string; paid: boolean } | null };

/** `my_bookings_money(p_ids)` (at most 200 ids): price, fee, cutoff and payment of the caller's own bookings among these ids. */
export const MONEY_IDS_MAX = 200;
export async function fetchMyBookingsMoney(rpc: Call<{ p_ids: string[] }>, userId: string, ids: string[]): Promise<MyMoneyRow[]> {
  const fn = "my_bookings_money";
  const asked = [...new Set(ids)].slice(0, MONEY_IDS_MAX);
  const allowed = new Set(asked);
  const rows = list(await call(rpc, fn, { p_ids: asked }), fn).map((x) => owned(x, "player_id", userId, fn));
  return rows.map((r) => {
    const id = str(r.id);
    if (!id || !allowed.has(id)) throw new OwnerReadError("unreadable", fn);   // only what was asked for
    const kind = str(r.payment_kind);
    return {
      id, price_usd: num(r.price_usd), fee_usd: num(r.fee_usd), cancel_cutoff_hours: Number(r.cancel_cutoff_hours ?? 0),
      payment: kind || str(r.payment_status) ? { kind: kind ?? "court_and_fee", paid: r.payment_status === "paid" } : null,
    };
  });
}

/** `my_booking_by_token(p_token)`: the caller's own booking made with this retry token (a reservation whose answer was lost), or null. */
export async function fetchMyBookingByToken(rpc: Call<{ p_token: string }>, userId: string, token: string): Promise<{ id: string; status: string } | null> {
  const fn = "my_booking_by_token";
  const row = oneRow(await call(rpc, fn, { p_token: token }), fn);
  if (row == null) return null;
  const r = owned(row, "player_id", userId, fn);
  if (!str(r.id) || !str(r.status)) throw new OwnerReadError("unreadable", fn);
  return { id: String(r.id), status: String(r.status) };
}

/** Query keys of personal booking data: the booking or the scope first (so existing prefix invalidations still match), the account last. */
export const myKeys = {
  booking: (bookingId: string, userId: string) => ["booking", bookingId, userId] as const,
  payment: (bookingId: string, userId: string) => ["payment", bookingId, userId] as const,
  postable: (userId: string) => ["post-bookings", userId] as const,
  courtTerms: (idsKey: string, userId: string) => ["my-agenda", "court-terms", idsKey, userId] as const,
};
