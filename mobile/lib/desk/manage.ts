import type { RpcClient } from "./source";

/**
 * Club management from the phone (16 Dec, Paul's decision 3): courts, prices, club information, contact and publication,
 * through the SAME server paths as the website (ClubSettings / ClubVenue: courts under RLS for managers and owners,
 * set_club_base_prices, set_club_venue, set_club_contact) and 0151's owner_publish_club. Every rule is the server's:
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
  not_authenticated: "Please sign in again.",
  forbidden: "Only the club's managers and owners can change this.",
  duplicate_name: "A court with this name already exists. Choose another name.",
  bad_price: "Prices must be between $0 and $1,000.",
  bad_peaks: "Check the busy-hour prices: each needs a start before its end.",
  peak_outside_hours: "A busy-hour price is outside the club's opening hours. Change the hours or the time.",
  bad_hours: "Set the opening hours first.",
  bad_contact: "Check the phone number and e-mail.",
  club_not_ready: "Not everything required is in place yet. Complete the checklist, then publish.",
  club_not_approved: "MatchSlot hasn't approved this club yet.",
  not_self_service_club: "This club is published by MatchSlot. Contact MatchSlot to publish it.",
  reason_required: "Say briefly why you're hiding the club.",
  suspended: "This account is suspended. Contact MatchSlot support.",
  network: "Couldn't reach MatchSlot. Check your connection and try again.",
};
function refused(error: unknown): { ok: false; code: string; text: string } {
  const e = (error ?? {}) as { message?: string; code?: string };
  const msg = e.message ?? "";
  let code = e.code === "23505" ? "duplicate_name" : e.code === "42501" ? "forbidden"
    : Object.keys(WORDS).find((k) => msg === k || msg.startsWith(k + ":") || msg.startsWith(k + " ")) ?? (msg.includes("Network request failed") ? "network" : "unknown");
  if (code === "unknown" && /row-level security/i.test(msg)) code = "forbidden";
  const detail = code === "club_not_ready" && msg.includes(":") ? ` Missing: ${msg.slice(msg.indexOf(":") + 1).trim()}.` : "";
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
  return guard(() => c.rpc("owner_publish_club", { p_club: club, p_published: published, ...(reason ? { p_reason: reason } : {}) }), () => null);
}

/**
 * Where the club is (town and exact map point; the readiness check needs both since 0089). The website's call
 * (update_club_settings) also carries the booking rules, so the phone reads them first and sends them back unchanged.
 */
type Settings = { open_time: string; close_time: string; slot_minutes: number; min_booking_minutes: number; max_booking_minutes: number;
  cancel_cutoff_hours: number; hold_minutes: number; booking_window_days: number; location_url: string | null; town_id: string | null; lat: number | null; lng: number | null };
export async function saveLocation(c: RpcClient, club: string, loc: { town_id?: string | null; lat: number; lng: number }): Promise<Done> {
  const cur = await guard(() => (table(c, "clubs").select("open_time, close_time, slot_minutes, min_booking_minutes, max_booking_minutes, cancel_cutoff_hours, hold_minutes, booking_window_days, location_url, town_id, lat, lng")
    .eq("id", club) as unknown as { order(c: string): PromiseLike<{ data: unknown; error: unknown }> }).order("id"), (d) => (d as Settings[])[0]);
  if (!cur.ok) return cur;
  if (!cur.value) return refused({ message: "forbidden" });
  const s = cur.value;
  return guard(() => c.rpc("update_club_settings", { p_club: club, p_open: s.open_time, p_close: s.close_time, p_slot: s.slot_minutes, p_min: s.min_booking_minutes,
    p_max: s.max_booking_minutes, p_cutoff: s.cancel_cutoff_hours, p_hold: s.hold_minutes, p_window: s.booking_window_days, p_location: s.location_url,
    p_town: loc.town_id === undefined ? s.town_id : loc.town_id, p_lat: loc.lat, p_lng: loc.lng }), () => null);
}
