import { useQuery } from "@tanstack/react-query";
import { areaFilter, type PlayingArea } from "@shared/places";
import { supabase } from "./supabase";
import { clubsFromSlots, type ClubDay, type DaySlot } from "./courts";

/**
 * The Courts list: one row per club for a day (club_day_summary, 0129, Main #339) instead of every free start of every
 * club (club_day_slots: 3.7 MB at 100 clubs, 31.8 MB at 500). The summary is paged on the server in a fixed order
 * (governorate, district, name, id); the app reads every page (100 clubs each) so its own order — clubs with something
 * free first, then by earliest free time, or nearest first — covers all of Lebanon, as before. Pages are joined by
 * club id, so a club is never shown twice even if the list changes between two pages.
 *
 * The card shows the first three free times and "+N more" (approved design 2) from Main's final 0129 (#339 d12d4d31):
 * first_starts (first three; up to six from an earlier 0129) and start_times. The listing is a snapshot (club_day_order + club_day_summary_for, §5); before that, keyset pages (p_after). Older servers
 * with no club_day_summary at all: club_day_slots as in 0.8.0, decided once. A server whose club_day_summary is not
 * this contract, or one that failed after it was seen, is an error with Try again: never the expensive legacy read.
 *
 * Nothing here books: a stale list can only make a tap find the time taken; hold_slot re-checks everything.
 */
export type SummaryRow = {
  club_id: string; club_name: string; slug: string; town: string | null; district: string | null; price_from: number | string | null;
  sports: string[]; slot_minutes: number; min_minutes: number; max_minutes: number; service_fee_usd: number | string;
  hold_minutes: number; cancel_cutoff_hours: number; timezone: string; is_demo: boolean | null;
  free_starts: number; courts_free: number; first_free_at: string | null; longest_free_minutes: number; total_clubs: number;
  /** Main's 0129 (#339): the first distinct free starts (three since §5), and how many distinct starts there are. */
  first_starts: string[] | null; start_times: number | null;
};

export const SUMMARY_PAGE = 100;
/** A safety stop: 20 pages = 2,000 clubs. Past it the list says it is incomplete rather than reading on forever. */
export const SUMMARY_MAX_PAGES = 20;
/** The card shows this many times; the server sends three (six before §5). */
export const CARD_TIMES = 3;
/** Restarts from the first page when the list changed under the read (a club added, removed or renamed). */
export const SUMMARY_RESTARTS = 2;

/**
 * null: not known yet; true: this server has club_day_summary (once seen, a later failure is a failure, never the
 * expensive club_day_slots); false: an older server without it (club_day_slots, as in 0.8.0).
 */
let summaryFn: boolean | null = null;
export function __resetSummaryFn() { summaryFn = null; }
export function __setSummaryFn(v: boolean | null) { summaryFn = v; }
const missingFn = (e: { code?: string }) => e.code === "PGRST202";

/** The server has a club_day_summary, but not the one this app was built for. Shown as an error with Try again. */
export class SummaryContractError extends Error {
  constructor(what: string) { super(`club_day_summary contract: ${what}`); this.name = "SummaryContractError"; }
}

export type CourtsList = { clubs: ClubDay[]; incomplete: boolean; source: "summary" | "slots" };

const iso = (t: string) => new Date(t).toISOString();

export function clubFromSummary(r: SummaryRow): ClubDay {
  const firsts = r.first_starts?.length ? r.first_starts.map(iso) : r.first_free_at ? [iso(r.first_free_at)] : [];
  return {
    id: r.club_id, name: r.club_name, slug: r.slug, town: r.town, priceFrom: r.price_from === null ? null : Number(r.price_from),
    timezone: r.timezone, slotMinutes: r.slot_minutes, minMinutes: r.min_minutes, maxMinutes: r.max_minutes,
    cancelCutoffHours: r.cancel_cutoff_hours, isDemo: r.is_demo === true, courtCount: r.courts_free, sports: r.sports ?? [],
    starts: r.free_starts > 0 ? firsts.slice(0, CARD_TIMES) : [],
    startCount: r.free_starts > 0 ? (typeof r.start_times === "number" ? r.start_times : null) : 0,
  };
}

/** Clubs with something free first, then by earliest free time; ties keep the server's order (Array.sort is stable). */
export function sortClubs(clubs: ClubDay[]): ClubDay[] {
  return [...clubs].sort((a, b) => {
    if (!a.starts.length !== !b.starts.length) return a.starts.length ? -1 : 1;
    return (Date.parse(a.starts[0] ?? "") || Infinity) - (Date.parse(b.starts[0] ?? "") || Infinity);
  });
}

// D9 (Main, 8 Dec): every call below names its parameters in an object literal, so the app↔database stage check
// (.github/tests/mobile-stage-compat, manual.json entry for this file) can verify each one against the migrations.
type Filters = { p_date: string; p_sport: string | null; p_governorate: string | null; p_district: string | null; p_query: string | null };
type Rpc = (fn: string, args: Record<string, unknown>) => PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
const call: Rpc = (fn, args) => supabase.rpc(fn, args) as unknown as PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;

function checkRows(data: unknown, withTotal = true): SummaryRow[] {
  if (!Array.isArray(data)) throw new SummaryContractError("not a list");
  for (const r of data as Record<string, unknown>[]) {
    if (typeof r?.club_id !== "string" || (withTotal && typeof r.total_clubs !== "number")) throw new SummaryContractError("club_id/total_clubs");
    if (!("first_starts" in r) || !("start_times" in r)) throw new SummaryContractError("first_starts/start_times");
  }
  return data as SummaryRow[];
}

const aborted = (signal?: AbortSignal) => {
  if (signal?.aborted) { const e = new Error("aborted"); e.name = "AbortError"; throw e; }   // a newer date or filter replaced this read
};

/**
 * Every page, joined by the keyset cursor (p_after = the last club of the previous page). null: this server has no
 * club_day_summary at all. Never a silently partial list: a failed page fails the read; a list that changed under the
 * read (bad_cursor: the cursor's club is gone; or a different total) is read again from the first page.
 */
/** Ids per club_day_summary_for call (Main's limit is 100). */
export const ORDER_PAGE = 100;

/**
 * Main's final 0129 (#339 d12d4d31, §5): the listing is read as a snapshot. club_day_order gives every club the list
 * would show, in order, once (ids only, cheap); club_day_summary_for gives the rows for the next ids, computed when each
 * page is read. A club renamed or moved while the list is read keeps its place (keyset paging could skip or repeat it);
 * one unpublished meanwhile, or no longer matching the filters, is left out of its page; one added meanwhile is in the
 * next listing. null: this server has no club_day_order (an earlier 0129): the keyset path below is used instead.
 */
export async function readOrdered(args: Filters, signal?: AbortSignal, rpc: Rpc = call, pageSize = ORDER_PAGE): Promise<{ rows: SummaryRow[]; incomplete: boolean } | null> {
  aborted(signal);
  const { data, error } = await rpc("club_day_order", { p_date: args.p_date, p_sport: args.p_sport, p_governorate: args.p_governorate, p_district: args.p_district, p_query: args.p_query });
  aborted(signal);
  if (error) { if (missingFn(error)) return null; throw error; }
  const o = (Array.isArray(data) ? data[0] : data) as { ids?: unknown; total?: unknown } | null;
  if (!o || !Array.isArray(o.ids) || o.ids.some((x) => typeof x !== "string") || typeof o.total !== "number") throw new SummaryContractError("club_day_order");
  const ids = [...new Set(o.ids as string[])];
  const max = SUMMARY_PAGE * SUMMARY_MAX_PAGES;
  const want = ids.slice(0, max);
  const got = new Map<string, SummaryRow>();
  for (let i = 0; i < want.length; i += pageSize) {
    const page = want.slice(i, i + pageSize);
    const r = await rpc("club_day_summary_for", { p_date: args.p_date, p_sport: args.p_sport, p_governorate: args.p_governorate, p_district: args.p_district, p_query: args.p_query, p_ids: page });
    aborted(signal);
    if (r.error) throw missingFn(r.error) ? new SummaryContractError("club_day_summary_for missing") : r.error;   // never a partial list
    for (const row of checkRows(r.data, false)) if (page.includes(row.club_id) && !got.has(row.club_id)) got.set(row.club_id, row);
  }
  summaryFn = true;
  // the listing's order; a club left out of its page (unpublished meanwhile) is simply not shown
  return { rows: want.filter((id) => got.has(id)).map((id) => got.get(id)!), incomplete: ids.length > max };
}

export async function readSummary(args: Filters, signal?: AbortSignal, rpc: Rpc = call): Promise<{ rows: SummaryRow[]; incomplete: boolean } | null> {
  for (let attempt = 0; attempt <= SUMMARY_RESTARTS; attempt++) {
    const seen = new Map<string, SummaryRow>();
    let after: string | null = null;
    let total: number | null = null;
    let restart = false;
    for (let page = 0; page < SUMMARY_MAX_PAGES; page++) {
      aborted(signal);
      const { data, error } = await rpc("club_day_summary", { p_date: args.p_date, p_sport: args.p_sport, p_governorate: args.p_governorate, p_district: args.p_district, p_query: args.p_query, p_limit: SUMMARY_PAGE, p_after: after });
      aborted(signal);
      if (error) {
        if (/bad_cursor/.test(error.message ?? "")) { restart = true; break; }
        if (missingFn(error)) {
          if (summaryFn === true || page > 0) throw new SummaryContractError("club_day_summary disappeared");
          // absent, or present without p_after (not Main's final 0129)? Ask without the new parameters.
          const probe = await rpc("club_day_summary", { p_date: args.p_date, p_sport: args.p_sport, p_governorate: args.p_governorate, p_district: args.p_district, p_query: args.p_query, p_limit: 1 });
          aborted(signal);
          if (probe.error && missingFn(probe.error)) return null;
          throw new SummaryContractError(probe.error ? `probe ${probe.error.code ?? "?"}` : "no p_after");
        }
        throw error;
      }
      const rows = checkRows(data);
      summaryFn = true;
      if (rows.length) {
        if (total === null) total = rows[0].total_clubs;
        else if (rows[0].total_clubs !== total) { restart = true; break; }
      }
      for (const r of rows) if (!seen.has(r.club_id)) seen.set(r.club_id, r);
      if (rows.length < SUMMARY_PAGE) return { rows: [...seen.values()], incomplete: false };
      after = rows[rows.length - 1].club_id;
      if (total !== null && seen.size >= total) return { rows: [...seen.values()], incomplete: false };
    }
    if (!restart) return { rows: [...seen.values()], incomplete: true };
  }
  throw new SummaryContractError("the list kept changing during the read");
}

export function useCourtsList(date: string, sport: string | null, area: PlayingArea | null = null, search: string | null = null) {
  const f = areaFilter(area);
  const query = search?.trim() || null;
  return useQuery({
    // "day-slots" prefix: every refresh after a reservation or a conflict reaches this list too
    queryKey: ["day-slots", "list", date, sport, f.p_governorate, f.p_district, f.townName, query],
    queryFn: async ({ signal }): Promise<CourtsList> => {
      const args = { p_date: date, p_sport: sport, p_governorate: f.p_governorate, p_district: f.p_district, p_query: query };
      if (summaryFn !== false) {
        const got = (await readOrdered(args, signal)) ?? (await readSummary(args, signal));
        if (got) {
          summaryFn = true;
          const rows = f.townName ? got.rows.filter((r) => r.town === f.townName) : got.rows;
          return { clubs: sortClubs(rows.map(clubFromSummary)), incomplete: got.incomplete, source: "summary" };
        }
        summaryFn = false;
      }
      const { data, error } = await supabase.rpc("club_day_slots", { p_date: args.p_date, p_sport: args.p_sport, p_governorate: args.p_governorate, p_district: args.p_district, p_query: args.p_query });
      if (error) throw error;
      const rows = (data ?? []) as DaySlot[];
      return { clubs: clubsFromSlots(f.townName ? rows.filter((r) => r.town === f.townName) : rows), incomplete: false, source: "slots" };
    },
  });
}
