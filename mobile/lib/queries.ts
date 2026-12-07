import { useQuery } from "@tanstack/react-query";
import { areaFilter, type PlayingArea } from "@shared/places";
import { supabase } from "./supabase";
import type { DaySlot } from "./courts";

/** All Lebanon for now; the area filter comes with the Home screen. */
export const BEIRUT = "Asia/Beirut";

/**
 * One day's free starts. An area narrows it: the function filters by governorate or district; a town by name (0088).
 * A search ("Club or town", as on the website's Courts page) is passed to the same function's p_query.
 */
export function useDaySlots(date: string, sport: string | null, area: PlayingArea | null = null, search: string | null = null, enabled = true) {
  const f = areaFilter(area);
  const query = search?.trim() || null;
  return useQuery({
    queryKey: ["day-slots", date, sport, f.p_governorate, f.p_district, f.townName, query],
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("club_day_slots", {
        p_date: date, p_sport: sport, p_governorate: f.p_governorate, p_district: f.p_district, p_query: query,
      });
      if (error) throw error;
      const rows = (data ?? []) as DaySlot[];
      return f.townName ? rows.filter((r) => r.town === f.townName) : rows;
    },
  });
}

/**
 * The day's slots for ONE club's page. club_day_slots has no club parameter, so the club's own name is passed as the
 * search (a name always matches itself: ILIKE '%name%'); the page keeps only this club's rows by id, as before. Perf
 * campaign, 7 Dec: with 100 clubs the unnarrowed answer is 17 500 rows, 8.8 MB, ~2.5 s on the server, for a page that
 * shows one club. The name is the club's as read from the server (never a link's), so a renamed club is never missed;
 * until it is read, or if it can't be (unknown club, failed read), or it holds the pattern escape (\\), every club's
 * slots are read as before. Proposal for Main: a p_club parameter (then this narrowing goes away).
 */
export function clubSlotsSearch(info: { isFetched: boolean; isError: boolean; isPaused?: boolean; data?: { club?: { name?: string | null } | null } }): { search: string | null; ready: boolean } {
  const name = info.data?.club?.name?.trim() ?? "";
  if (name && !name.includes("\\")) return { search: name, ready: true };
  // offline before the club is read: the slots read is started too, so the page says "You're offline" (paused), not "Loading"
  return { search: null, ready: info.isFetched || info.isError || info.isPaused === true };
}

/** Whether the server's club_day_slots takes p_club (Main's proposal): unknown until asked, then remembered for this run. */
let clubParam: boolean | null = null;
export function __resetClubParam() { clubParam = null; }
export const CLUB_SLOTS_CONTRACT = "club_slots_contract";
export const CLUB_PARAM_RETRY = "club_param_retry";

/**
 * One club's slots for its page. With p_club on the server (proposal e2e/db/proposals/club-slots-p-club.proposal.sql):
 * that club's rows only, and every row must be that club's (anything else is a broken answer: an error, never shown).
 * On an older server (PGRST202): the narrowing by name above (clubSlotsSearch), as in 0.8.0. The cache key keeps the
 * "day-slots" prefix, so every refresh after a reservation or a conflict still reaches it.
 */
export function useClubDaySlots(clubId: string, date: string, sport: string | null, info: Parameters<typeof clubSlotsSearch>[0]) {
  const scope = clubSlotsSearch(info);
  const viaClub = clubParam !== false;
  return useQuery({
    queryKey: ["day-slots", date, sport, null, null, null, viaClub ? `club:${clubId}` : scope.search],
    enabled: !!clubId && (viaClub || scope.ready),
    queryFn: async () => {
      if (clubParam !== false) {
        const { data, error } = await supabase.rpc("club_day_slots", {
          p_date: date, p_sport: sport, p_governorate: null, p_district: null, p_query: null, p_club: clubId,
        });
        if (!error) {
          const rows = (data ?? []) as DaySlot[];
          if (rows.some((r) => r.club_id !== clubId)) throw new Error(CLUB_SLOTS_CONTRACT);
          clubParam = true;
          return rows;
        }
        const e = error as { code?: string; message?: string };
        if (!(e.code === "PGRST202" || /could not find the function/i.test(e.message ?? ""))) throw error;
        clubParam = false;
        // the name is not read yet: never fall back to every club's slots (perf 7 Dec: 33 MB at 500 clubs). The key
        // changes with clubParam, so the narrowed read starts as soon as the club's name is known.
        if (!scope.ready) throw new Error(CLUB_PARAM_RETRY);
      }
      const { data, error } = await supabase.rpc("club_day_slots", {
        p_date: date, p_sport: sport, p_governorate: null, p_district: null, p_query: scope.search,
      });
      if (error) throw error;
      return ((data ?? []) as DaySlot[]).filter((r) => r.club_id === clubId);
    },
  });
}

/** The server's price for one court, start and duration — the only price the app shows as a total. */
export function useQuote(courtId: string | null, start: string | null, minutes: number | null) {
  return useQuery({
    queryKey: ["quote", courtId, start, minutes],
    enabled: !!courtId && !!start && !!minutes,
    queryFn: async () => {
      const s = new Date(start!);
      const e = new Date(s.getTime() + minutes! * 60_000);
      const { data, error } = await supabase.rpc("quote_price", { p_court: courtId, p_start: s.toISOString(), p_end: e.toISOString() });
      if (error) throw error;
      return Number(data);
    },
  });
}

/** How the club settles money. club_day_slots does not carry it; read like the website does. */
/** The club's payment mode and CourtBook fee, read fresh (M12.4: the fee decides whether a fee_online booking needs
 *  the payment screen; $0 confirms at once). Unknown mode → "simulated", which the app never reserves. */
export function useClubPayment(clubId: string | null) {
  return useQuery({
    queryKey: ["club-payment", clubId],
    enabled: !!clubId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("clubs").select("payment_mode, service_fee_usd, hold_minutes").eq("id", clubId!).single();
      if (error) throw error;
      const fee = Number(data?.service_fee_usd);
      // how long hold_slot keeps the court for payment: the club's own setting (2–30 minutes), never assumed
      const hold = Number(data?.hold_minutes);
      return { mode: (data?.payment_mode as string | null) ?? "simulated", fee: Number.isFinite(fee) && fee >= 0 ? fee : null,
        holdMinutes: Number.isInteger(hold) && hold > 0 ? hold : null };
    },
  });
}

/** The player's live court hold, if any (my_active_hold, 0013): one at a time. */
export function useActiveHold(enabled: boolean) {
  return useQuery({
    queryKey: ["active-hold"],
    enabled,
    staleTime: 0,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("my_active_hold");
      if (error) throw error;
      const row = (Array.isArray(data) ? data[0] : data) as { booking_id: string; hold_expires_at: string; club_slug: string } | null | undefined;
      return row ?? null;
    },
  });
}

export function useClubMode(clubId: string | null) {
  return useQuery({
    queryKey: ["club-mode", clubId],
    enabled: !!clubId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.from("clubs").select("payment_mode").eq("id", clubId!).single();
      if (error) throw error;
      return (data?.payment_mode as string | null) ?? "simulated";
    },
  });
}

export type CourtPrice = { price: number | null; error: string | null };
export type TilePrices = Map<string, Map<string, CourtPrice>>; // start (ISO) -> court id -> price

/**
 * The server's price for every free court at every shown time, so tiles can show real prices.
 * quote_price prefers a court's own rule over the club's, so courts can differ: each free court is
 * quoted, never inferred from another. Calls run a few at a time; one failure marks only its court.
 */
/** Whether the server has quote_prices: unknown until the first call, then remembered for this app run. */
let batchQuotes: boolean | null = null;
export function __resetBatchQuotes() { batchQuotes = null; }
const BATCH_MAX = 400;
/** Prices for many triples in as few calls as possible, in the same order; null if the server has no quote_prices
 *  (or the batch call failed as a whole: the caller then prices each tile, as before). */
async function quoteBatch(items: { court: string; start: string; end: string }[]): Promise<CourtPrice[] | null> {
  const out: CourtPrice[] = [];
  for (let k = 0; k < items.length; k += BATCH_MAX) {
    const part = items.slice(k, k + BATCH_MAX);
    const { data, error } = await supabase.rpc("quote_prices", { p_items: part });
    if (error) {
      const e = error as { code?: string; message?: string };
      if (e.code === "PGRST202" || /could not find the function/i.test(e.message ?? "")) batchQuotes = false;
      return null;
    }
    const rows = (data ?? []) as { court_id: string; start_at: string; price: number | string | null; error: string | null }[];
    if (rows.length !== part.length) return null;                     // never guess which price is whose
    for (let n = 0; n < part.length; n++) {
      const r = rows[n];
      if (r.court_id !== part[n].court || Date.parse(r.start_at) !== Date.parse(part[n].start)) return null;
      out.push(r.error || r.price == null ? { price: null, error: r.error ?? "no_price" } : { price: Number(r.price), error: null });
    }
  }
  batchQuotes = true;
  return out;
}

export function useTilePrices(clubId: string | null, minutes: number | null, tiles: { start: string; freeCourts: { id: string }[] }[]) {
  const pairs = tiles.flatMap((t) => t.freeCourts.map((c) => ({ start: t.start, court: c.id })));
  const signature = pairs.map((p) => `${p.start}/${p.court}`).join(",");
  return useQuery({
    queryKey: ["tile-prices", clubId, minutes, signature],
    enabled: !!clubId && !!minutes && pairs.length > 0,
    staleTime: 60_000,
    queryFn: async () => {
      const out: TilePrices = new Map();
      const put = (start: string, court: string, v: CourtPrice) => { const row = out.get(start) ?? new Map<string, CourtPrice>(); row.set(court, v); out.set(start, row); };
      // one call for every tile when the server has quote_prices (proposal for Main, perf campaign 7 Dec: 174 requests
      // per club day before); each item is priced by quote_price itself. Older servers: one quote_price per tile.
      if (batchQuotes !== false) {
        const done = await quoteBatch(pairs.map((p) => {
          const s = new Date(p.start);
          return { court: p.court, start: s.toISOString(), end: new Date(s.getTime() + minutes! * 60_000).toISOString() };
        }));
        if (done) { done.forEach((v, n) => put(pairs[n].start, pairs[n].court, v)); return out; }
      }
      let i = 0;
      async function worker() {
        while (i < pairs.length) {
          const p = pairs[i++];
          const s = new Date(p.start);
          const e = new Date(s.getTime() + minutes! * 60_000);
          const { data, error } = await supabase.rpc("quote_price", { p_court: p.court, p_start: s.toISOString(), p_end: e.toISOString() });
          const row = out.get(p.start) ?? new Map<string, CourtPrice>();
          row.set(p.court, error ? { price: null, error: error.message } : { price: Number(data), error: null });
          out.set(p.start, row);
        }
      }
      await Promise.all(Array.from({ length: Math.min(6, pairs.length) }, worker));
      return out;
    },
  });
}

/** "$30", "from $24" when free courts differ, or null while unknown. */
export function tilePriceLabel(prices: Map<string, CourtPrice> | undefined): string | null {
  if (!prices) return null;
  // a price of 0 is one the club has not set: a tile never says "$0" (it shows no price, as on the website)
  const known = [...prices.values()].map((p) => p.price).filter((p): p is number => p !== null && p > 0);
  if (known.length === 0) return null;
  const min = Math.min(...known), max = Math.max(...known);
  return min === max ? money(min) : `from ${money(min)}`;
}

export function money(n: number): string {
  return Number.isInteger(n) ? `$${n}` : `$${n.toFixed(2)}`;
}
