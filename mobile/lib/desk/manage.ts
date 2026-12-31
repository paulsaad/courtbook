import type { RpcClient } from "./source";
import { friendlyError } from "@shared/types";

/**
 * Club management from the phone (16 Dec, Paul's decision 3): courts, prices, club information, contact and publication,
 * through the SAME server paths as the website (ClubSettings / ClubVenue: courts under RLS for managers and owners,
 * set_club_base_prices, set_club_venue, set_club_contact) and 0150's club_set_published (#511, the owner publishes). Every rule is the server's:
 * the phone offers, the server decides (rank, readiness, overlaps), and every refusal comes back in words.
 */
export type Done<T = null> = { ok: true; value: T } | { ok: false; code: string; text: string };
export type Court = { id: string; name: string; sport: string; surface: string | null; active: boolean; sort: number };
export type Peak = { start: string; end: string; price: number; days: number };
export type Venue = { description: string; arrival: string; address: string; parking: boolean; changing: boolean; showers: boolean;
  rental: boolean; cafe: boolean; floodlights: boolean; water: boolean };

type Table = {
  select(c: string): { eq(c: string, v: unknown): { order(c: string): PromiseLike<{ data: unknown; error: unknown }> } };
  insert(row: Record<string, unknown>): { select(c: string): PromiseLike<{ data: unknown; error: unknown }> };
  update(row: Record<string, unknown>): { eq(c: string, v: unknown): { select(c: string): PromiseLike<{ data: unknown; error: unknown }> } };
};
const table = (c: RpcClient, t: string) => (c.from as unknown as (t: string) => Table)(t);

const WORDS: Record<string, string> = {
  sport_no_courts: "Courts can't be added for this activity.",   // Main dev/126 (capabilities)
  not_authenticated: "Please sign in again.",
  forbidden: "Only the club's managers and owners can change this.",
  duplicate_name: "A court with this name already exists. Choose another name.",
  bad_price: "Prices must be between $0 and $1,000.",
  bad_peaks: "Check the busy-hour prices: each needs a start before its end.",
  peak_outside_hours: "A busy-hour price is outside the club's opening hours. Change the hours or the time.",
  bad_hours: "Set the opening hours first.",
  peaks_overlap: "Two busy-hour prices overlap on the same day. Change one of them.",
  bad_point: "The map point must be in Lebanon. Move the map and try again.",
  bad_value: "One of the values isn't accepted. Check the lengths and try again.",
  bad_town: "Choose the town again.",
  bad_settings: "Check the booking rules: lengths must fit the time grid, and the shortest must not be longer than the longest.",
  bad_contact: "Check the phone number and e-mail.",
  bad_cutoff: "The cancellation notice must be between 0 and 168 hours (7 days).",
  club_not_ready: "Not everything required is in place yet. Complete the checklist, then publish.",
  club_not_approved: "MatchSlot hasn't approved this club yet.",
  not_found: "Only the club's owner can publish or hide it.",
  reason_required: "Say briefly why you're hiding the club.",
  suspended: "This account is suspended. Contact MatchSlot support.",
  network: "Couldn't reach MatchSlot. Check your connection and try again.",
};
function refused(error: unknown): { ok: false; code: string; text: string } {
  const e = (error ?? {}) as { message?: string; code?: string; details?: string };
  const msg = e.message ?? "";
  // a check constraint (23514): name what to fix by the constraint's subject, never the database's wording
  const cn = /constraint "([a-z0-9_]+)"/.exec(msg)?.[1] ?? "";   // the constraint's own name, never the rest of the sentence
  const check = e.code === "23514" ? (/contact/.test(cn) ? "bad_contact" : /_(lat|lng)_|map_point/.test(cn) ? "bad_point" : /cancel_cutoff/.test(cn) ? "bad_cutoff" : /booking|slot|hold|window|cutoff/.test(cn) ? "bad_settings" : "bad_value") : null;
  let code = check ?? (e.code === "23505" ? "duplicate_name" : e.code === "42501" ? "forbidden"
    : Object.keys(WORDS).find((k) => msg === k || msg.startsWith(k + ":") || msg.startsWith(k + " ")) ?? (msg.includes("Network request failed") ? "network" : "unknown"));
  if (code === "unknown" && /row-level security/i.test(msg)) code = "forbidden";
  // 0150 puts the missing items in the error's detail; an older server put them after a colon in the message
  const list = e.details || (msg.includes(":") ? msg.slice(msg.indexOf(":") + 1).trim() : "");
  const detail = code === "club_not_ready" && list ? ` Missing: ${list}.` : "";
  return { ok: false, code, text: (WORDS[code] ?? "Couldn't save. Try again.") + detail };
}
async function guard<T>(f: () => PromiseLike<{ data: unknown; error: unknown }>, map: (d: unknown) => T): Promise<Done<T>> {
  try {
    const { data, error } = await f();
    return error ? refused(error) : { ok: true, value: map(data) };
  } catch (e) { return refused(e); }
}

export function readCourts(c: RpcClient, club: string): Promise<Done<Court[]>> {
  return guard(() => table(c, "courts").select("id, name, sport, surface, active, sort").eq("club_id", club).order("sort"), (d) => (d as Court[]) ?? []);
}
export async function addCourt(c: RpcClient, club: string, k: { name: string; sport: string; surface: string | null }): Promise<Done<Court>> {
  const name = k.name.trim();
  if (!name) return { ok: false, code: "name", text: "Give the court a name." };
  const sort = await readCourts(c, club);
  const next = sort.ok ? Math.max(0, ...sort.value.map((x) => x.sort)) + 1 : 1;
  const r = await guard(() => table(c, "courts").insert({ club_id: club, name, sport: k.sport, surface: k.surface?.trim() || null, sort: next }).select("*"), (d) => (d as Court[])[0]);
  if (r.ok && !r.value) return refused({ message: "forbidden" });
  return r;
}
export async function updateCourt(c: RpcClient, id: string, k: { name?: string; sport?: string; surface?: string | null }): Promise<Done> {
  const row: Record<string, unknown> = {};
  if (k.name !== undefined) { if (!k.name.trim()) return { ok: false, code: "name", text: "Give the court a name." }; row.name = k.name.trim(); }
  if (k.sport !== undefined) row.sport = k.sport;
  if (k.surface !== undefined) row.surface = k.surface?.trim() || null;
  const r = await guard(() => table(c, "courts").update(row).eq("id", id).select("id"), (d) => (d as unknown[]).length);
  return !r.ok ? r : r.value === 1 ? { ok: true, value: null } : refused({ message: "forbidden" });
}
/** Taking a court out of service keeps its bookings (the website's rule): new bookings stop, existing ones stay. */
export async function setCourtActive(c: RpcClient, id: string, active: boolean): Promise<Done> {
  const r = await guard(() => table(c, "courts").update({ active }).eq("id", id).select("id"), (d) => (d as unknown[]).length);
  return !r.ok ? r : r.value === 1 ? { ok: true, value: null } : refused({ message: "forbidden" });
}
/** One price for every opening hour, plus up to 6 busy-hour prices (set_club_base_prices replaces the club's rules). */
export function setBasePrices(c: RpcClient, club: string, base: number, peaks: Peak[]): Promise<Done> {
  return guard(() => c.rpc("set_club_base_prices", { p_club: club, p_base: base, p_peaks: peaks, p_replace: true }), () => null);
}
export function saveVenue(c: RpcClient, club: string, v: Venue): Promise<Done> {
  return guard(() => c.rpc("set_club_venue", { p_club: club, p_description: v.description, p_arrival: v.arrival, p_address: v.address,
    p_parking: v.parking, p_changing: v.changing, p_showers: v.showers, p_rental: v.rental, p_cafe: v.cafe, p_floodlights: v.floodlights, p_water: v.water }), () => null);
}
export function saveContact(c: RpcClient, club: string, phone: string, email: string): Promise<Done> {
  return guard(() => c.rpc("set_club_contact", { p_club: club, p_phone: phone, p_email: email }), () => null);
}
export function publishClub(c: RpcClient, club: string, published: boolean, reason?: string): Promise<Done> {
  // 0150 (#511): the owner's own call; a non-owner is answered not_found (said as "only the owner")
  return guard(() => c.rpc("club_set_published", { p_club: club, p_published: published, p_reason: reason ?? null }), () => null);   // literal keys (stage-compat); null = the default
}

/**
 * The booking rules and where the club is go through the website's one call (update_club_settings), which carries all of
 * them: the phone reads the club's current values, changes only what the person changed, and sends the rest back as read.
 */
export type ClubSettings = { open_time: string; close_time: string; slot_minutes: number; min_booking_minutes: number; max_booking_minutes: number;
  cancel_cutoff_hours: number; hold_minutes: number; booking_window_days: number; location_url: string | null; town_id: string | null; lat: number | null; lng: number | null };
/** Paul (16 Dec): free cancellation notice, 6 hours for a new club (the column's default), at most 168 (0152's check). */
export const CANCEL_NOTICE = { default: 6, max: 168 } as const;
export function cutoffProblem(hours: number): string | null {
  return Number.isInteger(hours) && hours >= 0 && hours <= CANCEL_NOTICE.max ? null : WORDS.bad_cutoff;
}
const LOCATION_KEYS = ["location_url", "town_id", "lat", "lng"] as const;
const SETTINGS = "open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, cancel_cutoff_hours, hold_minutes, booking_window_days, location_url, town_id, lat, lng";
const one = (c: RpcClient, t: string, cols: string, club: string) =>
  (table(c, t).select(cols).eq("id", club) as unknown as { order(c: string): PromiseLike<{ data: unknown; error: unknown }> }).order("id");
export async function saveSettings(c: RpcClient, club: string, patch: Partial<ClubSettings>): Promise<Done> {
  const cur = await guard(() => one(c, "clubs", SETTINGS, club), (d) => (d as ClubSettings[])[0]);
  if (!cur.ok) return cur;
  if (!cur.value) return refused({ message: "forbidden" });
  const s = { ...cur.value, ...patch };
  // s11 (0157, 18 Dec): each section is written by its own server call, which locks the club and keeps the OTHER
  // section's current values, so a stale read here can never overwrite the location while saving the rules, or the reverse.
  const keys = Object.keys(patch);
  if (keys.length && keys.every((k) => (LOCATION_KEYS as readonly string[]).includes(k))) {
    return guard(() => c.rpc("set_club_location", { p_club: club, p_location: s.location_url, p_town: s.town_id, p_lat: s.lat, p_lng: s.lng }), () => null);
  }
  if (keys.length && keys.every((k) => !(LOCATION_KEYS as readonly string[]).includes(k))) {
    return guard(() => c.rpc("set_club_hours", { p_club: club, p_open: s.open_time, p_close: s.close_time, p_slot: s.slot_minutes, p_min: s.min_booking_minutes,
      p_max: s.max_booking_minutes, p_cutoff: s.cancel_cutoff_hours, p_hold: s.hold_minutes, p_window: s.booking_window_days }), () => null);
  }
  return guard(() => c.rpc("update_club_settings", { p_club: club, p_open: s.open_time, p_close: s.close_time, p_slot: s.slot_minutes, p_min: s.min_booking_minutes,
    p_max: s.max_booking_minutes, p_cutoff: s.cancel_cutoff_hours, p_hold: s.hold_minutes, p_window: s.booking_window_days, p_location: s.location_url,
    p_town: s.town_id, p_lat: s.lat, p_lng: s.lng }), () => null);
}
/** Where the club is: the map point (and town); the readiness check needs both since 0089. */
export function saveLocation(c: RpcClient, club: string, loc: { town_id?: string | null; lat: number; lng: number }): Promise<Done> {
  return saveSettings(c, club, { lat: loc.lat, lng: loc.lng, ...(loc.town_id !== undefined ? { town_id: loc.town_id } : {}) });
}

/** What the owner edits on the phone, read in one go (the club row is readable by its staff). */
export type ClubProfile = Venue & ClubSettings & { name: string; contact_phone: string; contact_email: string };
export async function readClubProfile(c: RpcClient, club: string): Promise<Done<ClubProfile>> {
  type Row = Record<string, unknown>;
  const r = await guard(() => one(c, "clubs", `name, description, arrival_notes, address, has_parking, has_changing_rooms, has_showers, has_equipment_rental, has_cafe, has_floodlights, has_drinking_water, contact_phone, contact_email, ${SETTINGS}`, club), (d) => (d as Row[])[0]);
  if (!r.ok) return r;
  if (!r.value) return refused({ message: "forbidden" });
  const x = r.value;
  const str = (v: unknown) => (typeof v === "string" ? v : "");
  return { ok: true, value: {
    ...(x as unknown as ClubSettings), name: str(x.name), contact_phone: str(x.contact_phone), contact_email: str(x.contact_email),
    description: str(x.description), arrival: str(x.arrival_notes), address: str(x.address), parking: !!x.has_parking, changing: !!x.has_changing_rooms,
    showers: !!x.has_showers, rental: !!x.has_equipment_rental, cafe: !!x.has_cafe, floodlights: !!x.has_floodlights, water: !!x.has_drinking_water,
  } };
}
/** The club's whole-club prices as they are now: the base (the most common price) and the other prices by time. */
export type PriceRule = { weekday_mask: number; start_time: string; end_time: string; price_usd: number; court_id: string | null };
export function readPriceRules(c: RpcClient, club: string): Promise<Done<PriceRule[]>> {
  return guard(() => table(c, "price_rules").select("weekday_mask, start_time, end_time, price_usd, court_id").eq("club_id", club).order("start_time"),
    (d) => ((d as PriceRule[]) ?? []).filter((r) => r.court_id == null).map((r) => ({ ...r, price_usd: Number(r.price_usd) })));
}
export const DAY_SHORT = ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"];   // bit 0 = Monday, as the website and the database
export function daysText(mask: number): string { return mask === 127 ? "every day" : DAY_SHORT.filter((_, i) => mask & (1 << i)).join(" "); }

// ---------------------------------------------------------------- coaches listed at the club (parity with the website's
// club settings → Coaches, Paul 22 Dec): coaches ask from their own profile; the club approves, declines or removes.
// club_coach_requests(p_club) (0020) lists pending and approved; decide_coach_club (0136) is the decision, staff of the
// club only (is_staff_of), pending → approved/declined, approved → removed.
export type ClubCoach = { coach_id: string; name: string | null; sports: string[]; price_usd: number | null; status: "pending" | "approved"; requested_at: string | null };
export function readClubCoaches(c: RpcClient, club: string): Promise<Done<ClubCoach[]>> {
  return guard(() => c.rpc("club_coach_requests", { p_club: club }), (d) => {
    if (d != null && !Array.isArray(d)) throw new Error("unexpected answer");
    return ((d ?? []) as Record<string, unknown>[]).map((r) => ({
      coach_id: String(r.coach_id), name: typeof r.name === "string" ? r.name : null,
      sports: Array.isArray(r.sports) ? r.sports.map(String) : [],
      price_usd: r.price_usd == null ? null : Number(r.price_usd),
      status: r.status === "approved" ? "approved" as const : "pending" as const,
      requested_at: typeof r.requested_at === "string" ? r.requested_at : null,
    }));
  });
}
const COACH_CHANGED = "This coach's request changed in the meantime. The list was read again.";
export async function decideClubCoach(c: RpcClient, club: string, coach: string, approve: boolean): Promise<Done> {
  try {
    const { error } = await c.rpc("decide_coach_club", { p_coach: coach, p_club: club, p_approve: approve });
    if (!error) return { ok: true, value: null };
    const msg = (error as { message?: string }).message ?? "";
    // the decision raced another (a coach withdrew, a colleague decided): the server's word, not "only the owner…"
    if (/^(not_found|not_pending|not_active)\b/.test(msg)) return { ok: false, code: "changed", text: COACH_CHANGED };
    return refused(error);
  } catch (e) { return refused(e); }
}

// ---------------------------------------------------------------- a walk-in's privacy removal (parity with the website's
// customers page → "Remove this customer's details", Paul 22 Dec). club_remove_guest_details (0146) decides everything:
// managers and owners only; walk-in bookings only (an app player closes their own account); never an upcoming booking or
// one with money open; reason and identity check are codes (never a document number); p_request makes a retry of the
// SAME attempt idempotent (a lost answer resent never removes twice, never a different set).
export const REMOVAL_REASONS: [string, string][] = [["asked_at_desk", "Asked at the desk"], ["asked_by_phone", "Asked by phone"], ["asked_by_email", "Asked by e-mail"],
  ["asked_through_matchslot", "Asked through MatchSlot"], ["legal_request", "A legal request"]];
export const REMOVAL_IDENTITY: [string, string][] = [["seen_in_person", "Seen in person (we recognise them, or they showed ID)"], ["called_back_on_booking_phone", "Called back on the phone number of these bookings"],
  ["reply_from_known_email", "A reply from an e-mail address we already know is theirs"], ["verified_legal_request", "A verified legal request"]];
export async function removeGuestDetails(c: RpcClient, club: string, a: { bookings: string[]; reason: string; identity: string; request: string }): Promise<Done<{ bookings: number; reference: string }>> {
  if (a.bookings.length === 0) return { ok: false, code: "bad_selection", text: "Tick the bookings that belong to the person asking. Only those are changed." };
  if (!a.identity) return { ok: false, code: "identity_not_verified", text: "Choose how you checked that the person asking is the person on these bookings." };
  try {
    const { data, error } = await c.rpc("club_remove_guest_details", { p_club: club, p_bookings: a.bookings, p_reason: a.reason, p_identity: a.identity, p_request: a.request });
    if (error) {
      const msg = (error as { message?: string }).message ?? "";
      const code = msg.split(/[\s:]/)[0] || "unknown";
      const text = code === "forbidden" ? "Only the club's managers and owners can do this." : friendlyError(code);
      return { ok: false, code, text: text === friendlyError(undefined) ? "Couldn't do that. Nothing was changed. Try again." : text };
    }
    const d = (data ?? {}) as { bookings?: number; reference?: string };
    return { ok: true, value: { bookings: Number(d.bookings ?? 0), reference: String(d.reference ?? "") } };
  } catch (e) { return refused(e); }
}
