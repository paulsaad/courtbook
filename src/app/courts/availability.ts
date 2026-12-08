/**
 * The Courts list's reads (campaign WS2, 0129).
 *
 * New database (0129): the listing's order is read once (club_day_order: every club the list shows, in order, ids
 * only), then pages of 50 from club_day_summary_for (one row per club, its first three start times). Renaming, moving,
 * publishing or unpublishing clubs while the list is read can no longer skip or repeat a club (§5, 7 Dec): a renamed or
 * moved club keeps its place in this listing, an unpublished one is left out, a new one is in the next listing. A
 * database with 0129 but without club_day_order pages club_day_summary by its keyset cursor as before. A club's slots
 * come from club_slots only when a time or "more times" is tapped. That replaces club_day_slots, whose single answer carried every free start of every club (3.7 MB at 100
 * clubs).
 *
 * Old database (no club_day_summary: PGRST202): club_day_slots as before, turned into the same shape. Unlike the desk's
 * walk-in ids, nothing is lost by falling back: these are reads only, and booking re-checks everything in its own
 * transaction (hold_slot, book_at_desk; the exclusion constraint has the last word).
 *
 * What is shown is never the authority: a time that was taken between the read and the tap is refused when booked.
 */
import type { SupabaseClient } from "@supabase/supabase-js";

export type DaySlot = {
  club_id: string; club_name: string; slug: string; town: string | null; district: string | null; price_from: number | null; sports: string[];
  slot_minutes: number; min_minutes: number; max_minutes: number; service_fee_usd: number; hold_minutes: number; cancel_cutoff_hours: number; timezone: string;
  court_id: string; court_name: string; court_sport: string; start_at: string; free_minutes: number; is_demo: boolean | null;
};
export type ClubDay = {
  club_id: string; club_name: string; slug: string; town: string | null; district: string | null; price_from: number | null; sports: string[];
  slot_minutes: number; min_minutes: number; max_minutes: number; service_fee_usd: number; hold_minutes: number; cancel_cutoff_hours: number; timezone: string;
  is_demo: boolean | null; free_starts: number; courts_free: number; first_free_at: string | null; longest_free_minutes: number;
  total_clubs: number; first_starts: string[]; start_times: number;
};
export type CourtAt = { id: string; name: string; free: number };
/** start time (ISO, as the database wrote it) → the courts free then */
export type Times = Record<string, CourtAt[]>;
/** One page of the list. `slots`: every club's times, when known (the old call carries them; the new one does not). */
export type DayPage = { clubs: ClubDay[]; total: number; slots: Record<string, Times> | null; order?: string[]; read?: number };
export type Filters = { date: string; sport: string | null; gov: string | null; district: string | null; query: string };

export const PAGE_SIZE = 50;
/** Near me and a saved town need the whole list (sorting, filtering); at most this many pages are read for them. */
export const MAX_PAGES = 20;
export const CARD_TIMES = 3;

type Rpc = Pick<SupabaseClient, "rpc" | "from">;
type Res = { data: unknown; error: { code?: string; message?: string } | null };
const missing = (e: Res["error"]) => e?.code === "PGRST202";

/** The old answer (club_day_slots) in the new shape, with every club's times. */
export function fromLegacy(rows: DaySlot[]): DayPage {
  const clubs = new Map<string, ClubDay>();
  const slots: Record<string, Times> = {};
  for (const r of rows) {
    if (!clubs.has(r.club_id)) {
      clubs.set(r.club_id, {
        club_id: r.club_id, club_name: r.club_name, slug: r.slug, town: r.town, district: r.district, price_from: r.price_from, sports: r.sports,
        slot_minutes: r.slot_minutes, min_minutes: r.min_minutes, max_minutes: r.max_minutes, service_fee_usd: r.service_fee_usd, hold_minutes: r.hold_minutes,
        cancel_cutoff_hours: r.cancel_cutoff_hours, timezone: r.timezone, is_demo: r.is_demo,
        free_starts: 0, courts_free: 0, first_free_at: null, longest_free_minutes: 0, total_clubs: 0, first_starts: [], start_times: 0,
      });
      slots[r.club_id] = {};
    }
    const c = clubs.get(r.club_id)!;
    c.free_starts++;
    c.longest_free_minutes = Math.max(c.longest_free_minutes, r.free_minutes);
    (slots[r.club_id][r.start_at] ??= []).push({ id: r.court_id, name: r.court_name, free: r.free_minutes });
  }
  for (const c of clubs.values()) {
    const times = Object.keys(slots[c.club_id]).sort((a, b) => Date.parse(a) - Date.parse(b));
    c.first_starts = times.slice(0, CARD_TIMES);
    c.start_times = times.length;
    c.first_free_at = times[0] ?? null;
    c.courts_free = new Set(Object.values(slots[c.club_id]).flat().map((k) => k.id)).size;
    c.total_clubs = clubs.size;
  }
  return { clubs: [...clubs.values()], total: clubs.size, slots };
}

/** More of this listing to read? (A frozen listing: ids not read yet; otherwise fewer clubs than the total.) */
export const hasMore = (p: DayPage) => (p.order ? (p.read ?? 0) < p.order.length : !p.slots && p.clubs.length < p.total);

/** The first page (prev null) or the next one after `prev`. `null` when it could not be read. */
export async function fetchDayPage(sb: Rpc, f: Filters, prev: DayPage | null = null): Promise<DayPage | null> {
  let order = prev?.order;
  if (!prev) {
    const o = (await sb.rpc("club_day_order", { p_date: f.date, p_sport: f.sport, p_governorate: f.gov, p_district: f.district, p_query: f.query.trim() || null })) as Res;
    if (!missing(o.error)) {
      // exactly one row (one listing): anything else is a failed read, shown as such, never a partial list
      if (o.error || (Array.isArray(o.data) && o.data.length !== 1)) return null;
      const row = (Array.isArray(o.data) ? o.data[0] : o.data) as { ids?: string[] } | undefined;
      if (!row || !Array.isArray(row.ids) || row.ids.some((i) => typeof i !== "string")) return null;
      order = row.ids;
    }
  }
  if (order) {
    const from = prev?.read ?? 0, ids = order.slice(from, from + PAGE_SIZE);
    if (ids.length === 0) return { clubs: [], total: order.length, slots: null, order, read: from };
    const r = (await sb.rpc("club_day_summary_for", {
      p_date: f.date, p_sport: f.sport, p_governorate: f.gov, p_district: f.district, p_query: f.query.trim() || null, p_ids: ids,
    })) as Res;
    if (r.error || !Array.isArray(r.data)) return null;
    return { clubs: r.data as ClubDay[], total: order.length, slots: null, order, read: from + ids.length };
  }
  const after = prev?.clubs.at(-1)?.club_id ?? null;
  const r = (await sb.rpc("club_day_summary", {
    p_date: f.date, p_sport: f.sport, p_governorate: f.gov, p_district: f.district, p_query: f.query.trim() || null, p_limit: PAGE_SIZE, p_after: after,
  })) as Res;
  if (missing(r.error)) {
    if (after) return { clubs: [], total: 0, slots: {} };   // the old call has no pages: everything came with the first
    const old = (await sb.rpc("club_day_slots", { p_date: f.date, p_sport: f.sport, p_governorate: f.gov, p_district: f.district, p_query: f.query.trim() || null })) as Res;
    return old.error ? null : fromLegacy((old.data ?? []) as DaySlot[]);
  }
  if (r.error || !Array.isArray(r.data)) return null;
  const clubs = r.data as ClubDay[];
  return { clubs, total: clubs[0]?.total_clubs ?? 0, slots: null };
}

/** Pages merged in order; a club already listed is never listed twice. */
export function mergePages(a: DayPage, b: DayPage): DayPage {
  const seen = new Set(a.clubs.map((c) => c.club_id));
  return {
    clubs: [...a.clubs, ...b.clubs.filter((c) => !seen.has(c.club_id))],
    total: Math.max(b.total, a.total),
    slots: a.slots || b.slots ? { ...(a.slots ?? {}), ...(b.slots ?? {}) } : null,
    ...(a.order || b.order ? { order: b.order ?? a.order, read: Math.max(a.read ?? 0, b.read ?? 0) } : {}),
  };
}

/** Every remaining page (Near me, a saved town), at most MAX_PAGES in all. `complete` false if it stopped early. */
export async function fetchRest(sb: Rpc, f: Filters, start: DayPage, pagesRead = 1): Promise<{ page: DayPage; complete: boolean } | null> {
  let page = start;
  for (let n = pagesRead; hasMore(page) && n < MAX_PAGES; n++) {
    const next = await fetchDayPage(sb, f, page);
    if (!next) return null;
    if (next.clubs.length === 0 && !next.order) break;
    page = mergePages(page, next);
  }
  return { page, complete: !hasMore(page) || page.slots !== null };
}

/** One club's times for the day (club_slots + the court names), on a tap. `null` when it could not be read. */
export async function fetchClubTimes(sb: Rpc, clubId: string, date: string, sport: string | null): Promise<Times | null> {
  const [s, k] = (await Promise.all([
    sb.rpc("club_slots", { p_club: clubId, p_date: date, p_sport: sport }),
    sb.from("courts").select("id, name").eq("club_id", clubId),
  ])) as [Res, Res];
  if (s.error || k.error || !Array.isArray(s.data)) return null;
  const names = new Map(((k.data ?? []) as { id: string; name: string }[]).map((c) => [c.id, c.name]));
  const times: Times = {};
  for (const r of s.data as { court_id: string; start_at: string; free_minutes: number }[]) {
    (times[r.start_at] ??= []).push({ id: r.court_id, name: names.get(r.court_id) ?? "Court", free: r.free_minutes });
  }
  return times;
}

/** The courts free at `at` in `times` (start times compared as instants, whatever their text form). */
export function courtsAt(times: Times, at: string): CourtAt[] {
  const want = Date.parse(at);
  for (const [t, list] of Object.entries(times)) if (Date.parse(t) === want) return list;
  return [];
}
export const sortedTimes = (times: Times) => Object.keys(times).sort((a, b) => Date.parse(a) - Date.parse(b));
