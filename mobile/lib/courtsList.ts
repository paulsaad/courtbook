import { useQuery } from "@tanstack/react-query";
import { areaFilter, type PlayingArea } from "@shared/places";
import { supabase } from "./supabase";
import { clubsFromSlots, type ClubDay, type DaySlot } from "./courts";

/**
 * The Courts list: one row per club for a day (club_day_summary, 0129, Main #327) instead of every free start of every
 * club (club_day_slots: 3.7 MB at 100 clubs, 31.8 MB at 500). The summary is paged on the server in a fixed order
 * (governorate, district, name, id); the app reads every page (100 clubs each) so its own order — clubs with something
 * free first, then by earliest free time, or nearest first — covers all of Lebanon, as before. Pages are joined by
 * club id, so a club is never shown twice even if the list changes between two pages.
 *
 * The card shows the first three free times and "+N more" (approved design 2). With first_starts / distinct_starts
 * (proposal for Main: e2e/db/proposals/club-day-summary-first-starts.proposal.sql) it shows exactly that; without
 * them, the first free time only and an un-numbered "More times" (startCount null). Older servers (no
 * club_day_summary, PGRST202): club_day_slots as in 0.8.0.
 *
 * Nothing here books: a stale list can only make a tap find the time taken; hold_slot re-checks everything.
 */
export type SummaryRow = {
  club_id: string; club_name: string; slug: string; town: string | null; district: string | null; price_from: number | string | null;
  sports: string[]; slot_minutes: number; min_minutes: number; max_minutes: number; service_fee_usd: number | string;
  hold_minutes: number; cancel_cutoff_hours: number; timezone: string; is_demo: boolean | null;
  free_starts: number; courts_free: number; first_free_at: string | null; longest_free_minutes: number; total_clubs: number;
  first_starts?: string[] | null; distinct_starts?: number | null;
};

export const SUMMARY_PAGE = 100;
/** A safety stop: 20 pages = 2,000 clubs. Past it the list says it is incomplete rather than reading on forever. */
export const SUMMARY_MAX_PAGES = 20;

let summaryFn: boolean | null = null;
export function __resetSummaryFn() { summaryFn = null; }
/** Tests of an older server: the app already knows club_day_summary is absent. */
export function __setSummaryFn(v: boolean | null) { summaryFn = v; }
const missingFn = (e: { code?: string; message?: string }) => e.code === "PGRST202" || /could not find the function/i.test(e.message ?? "");

export type CourtsList = { clubs: ClubDay[]; incomplete: boolean; source: "summary" | "slots" };

const iso = (t: string) => new Date(t).toISOString();

export function clubFromSummary(r: SummaryRow): ClubDay {
  const firsts = r.first_starts && r.first_starts.length ? r.first_starts.map(iso) : r.first_free_at ? [iso(r.first_free_at)] : [];
  const exact = Array.isArray(r.first_starts) && typeof r.distinct_starts === "number";
  return {
    id: r.club_id, name: r.club_name, slug: r.slug, town: r.town, priceFrom: r.price_from === null ? null : Number(r.price_from),
    timezone: r.timezone, slotMinutes: r.slot_minutes, minMinutes: r.min_minutes, maxMinutes: r.max_minutes,
    cancelCutoffHours: r.cancel_cutoff_hours, isDemo: r.is_demo === true, courtCount: r.courts_free, sports: r.sports ?? [],
    starts: r.free_starts > 0 ? firsts : [],
    startCount: r.free_starts > 0 ? (exact ? r.distinct_starts! : null) : 0,
  };
}

/** Clubs with something free first, then by earliest free time; ties keep the server's order (Array.sort is stable). */
export function sortClubs(clubs: ClubDay[]): ClubDay[] {
  return [...clubs].sort((a, b) => {
    if (!a.starts.length !== !b.starts.length) return a.starts.length ? -1 : 1;
    return (Date.parse(a.starts[0] ?? "") || Infinity) - (Date.parse(b.starts[0] ?? "") || Infinity);
  });
}

async function readSummary(args: { p_date: string; p_sport: string | null; p_governorate: string | null; p_district: string | null; p_query: string | null }):
  Promise<{ rows: SummaryRow[]; incomplete: boolean } | null> {
  const seen = new Map<string, SummaryRow>();
  for (let page = 0; page < SUMMARY_MAX_PAGES; page++) {
    const { data, error } = await supabase.rpc("club_day_summary", { ...args, p_limit: SUMMARY_PAGE, p_offset: page * SUMMARY_PAGE });
    if (error) {
      if (page === 0 && missingFn(error as { code?: string; message?: string })) return null;
      throw error;                                   // a failed page fails the read: never a silently partial list
    }
    const rows = (data ?? []) as SummaryRow[];
    for (const r of rows) if (!seen.has(r.club_id)) seen.set(r.club_id, r);
    const total = rows[0]?.total_clubs ?? 0;
    if (rows.length < SUMMARY_PAGE || (page + 1) * SUMMARY_PAGE >= total) return { rows: [...seen.values()], incomplete: false };
  }
  return { rows: [...seen.values()], incomplete: true };
}

export function useCourtsList(date: string, sport: string | null, area: PlayingArea | null = null, search: string | null = null) {
  const f = areaFilter(area);
  const query = search?.trim() || null;
  return useQuery({
    // "day-slots" prefix: every refresh after a reservation or a conflict reaches this list too
    queryKey: ["day-slots", "list", date, sport, f.p_governorate, f.p_district, f.townName, query],
    queryFn: async (): Promise<CourtsList> => {
      const args = { p_date: date, p_sport: sport, p_governorate: f.p_governorate, p_district: f.p_district, p_query: query };
      if (summaryFn !== false) {
        const got = await readSummary(args);
        if (got) {
          summaryFn = true;
          const rows = f.townName ? got.rows.filter((r) => r.town === f.townName) : got.rows;
          return { clubs: sortClubs(rows.map(clubFromSummary)), incomplete: got.incomplete, source: "summary" };
        }
        summaryFn = false;
      }
      const { data, error } = await supabase.rpc("club_day_slots", args);
      if (error) throw error;
      const rows = (data ?? []) as DaySlot[];
      return { clubs: clubsFromSlots(f.townName ? rows.filter((r) => r.town === f.townName) : rows), incomplete: false, source: "slots" };
    },
  });
}
