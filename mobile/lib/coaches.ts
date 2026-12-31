import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { normalizePhone, waNumber } from "../shared/phone";
import { shiftDate, todayIn } from "../shared/time";
import { useToday } from "./days";
import { displaySportName as sportName } from "./sportNames";
import { APP_NAME } from "./brand";
import { isArabic, perHour, tr } from "./i18n";

/**
 * Coaches (native plan §3 "Coach discovery: Full", M4): the same three reads as the website's /coaches pages, under the
 * player's own session. coaches_directory, coach_card and coach_availability are granted to signed-in users only
 * (0020, 0022), so a signed-out visitor makes no call. Booking a coach stays outside the app: the player contacts the
 * coach on WhatsApp, as on the website. Nothing here writes.
 */
/** One row per coach and club; s12 (0159) adds one row per INDEPENDENT coach, with no club (club_* null). */
export type CoachRow = {
  coach_id: string; name: string | null; sports: string[]; levels: string[]; price_usd: number | string | null;
  whatsapp: string | null; club_id: string | null; club_name: string | null; club_slug: string | null; town: string | null;
};
export type CoachClub = { id: string; name: string; slug: string; timezone: string };
export type CoachCard = {
  coach_id: string; name: string | null; sports: string[]; levels: string[]; price_usd: number;
  bio: string | null; whatsapp: string | null; clubs: CoachClub[];
};
export type CoachWindow = { day: string; start_time: string; end_time: string; source: string };

export const coachesKey = ["coaches-directory"] as const;
export const coachKey = (id: string) => ["coach-card", id] as const;
export const coachWeekKey = (id: string, club: string, from: string) => ["coach-week", id, club, from] as const;

export async function fetchCoaches(): Promise<CoachRow[]> {
  const { data, error } = await supabase.rpc("coaches_directory");
  if (error) throw error;
  return (data ?? []) as CoachRow[];
}

export async function fetchCoach(id: string): Promise<CoachCard | null> {
  const { data, error } = await supabase.rpc("coach_card", { p_coach: id });
  if (error) throw error;
  return ((data ?? []) as CoachCard[])[0] ?? null;
}

export async function fetchCoachWeek(id: string, clubId: string, from: string): Promise<CoachWindow[]> {
  const { data, error } = await supabase.rpc("coach_availability", { p_coach: id, p_club: clubId, p_from: from, p_days: 7 });
  if (error) throw error;
  return (data ?? []) as CoachWindow[];
}

export function useCoaches({ signedIn }: { signedIn: boolean }) {
  return useQuery({ queryKey: coachesKey, enabled: signedIn, staleTime: 5 * 60_000, queryFn: fetchCoaches });
}

export function useCoach(id: string | undefined, { signedIn }: { signedIn: boolean }) {
  return useQuery({ queryKey: coachKey(id ?? ""), enabled: signedIn && !!id, queryFn: () => fetchCoach(id!) });
}

export function useCoachWeek(id: string | undefined, club: CoachClub | undefined, { signedIn }: { signedIn: boolean }) {
  // Date rollover (12 Dec): the 7 days start from today as read at midnight and on return to the foreground
  const today = useToday(club?.timezone ?? "Asia/Beirut");
  const from = club ? today : "";
  return useQuery({
    queryKey: coachWeekKey(id ?? "", club?.id ?? "", from),
    enabled: signedIn && !!id && !!club,
    queryFn: () => fetchCoachWeek(id!, club!.id, from),
  });
}

/** The directory, optionally only one club's coaches (the club page's link). */
export function coachesAt(rows: CoachRow[] | undefined, clubId?: string | null): CoachRow[] {
  return (rows ?? []).filter((r) => !clubId || r.club_id === clubId);
}

/** "Padel, Tennis" from sport codes; the catalogue's names where known. */
export function sportsLine(codes: readonly string[], nameOf: (code: string) => string = sportName): string {
  return codes.map((c) => tr(nameOf(c))).join(isArabic ? "، " : ", ");
}

/** "Beginner, Advanced" from level codes. */
export function levelsLine(codes: readonly string[]): string {
  return codes.map((c) => tr(sportName(c))).join(isArabic ? "، " : ", ");
}

/** "$25/h", whole dollars as on the website. */
export function priceLine(usd: number | string | null | undefined): string {
  return usd == null || usd === "" || !Number.isFinite(Number(usd)) ? "Price on request" : perHour(`$${Number(usd).toFixed(0)}`);
}

/**
 * 18 Dec (WS1, discovery): one entry per coach, whatever the number of clubs, with every place they coach (their clubs,
 * and their own town when independently listed). The directory's order (by name) is kept.
 */
export type CoachEntry = CoachRow & { places: string[]; towns: string[]; independent: boolean; atClubs: boolean;
  /** s12 coach_search only: starting lesson price, group lessons offered, area, photo (absent from coaches_directory) */
  from_usd?: number | null; group_lessons?: boolean; district?: string | null; governorate?: string | null; profile_id?: string | null; photo_version?: number | null };
export function groupCoaches(rows: readonly CoachRow[] | undefined): CoachEntry[] {
  const by = new Map<string, CoachEntry>();
  for (const r of rows ?? []) {
    const e = by.get(r.coach_id) ?? { ...r, places: [], towns: [], independent: false, atClubs: false };
    if (r.club_id) { e.atClubs = true; if (r.club_name) e.places.push(r.town ? `${r.club_name} · ${r.town}` : r.club_name); } else { e.independent = true; e.places.push(r.town ? `Independent · ${r.town}` : "Independent"); }
    if (r.town && !e.towns.includes(r.town)) e.towns.push(r.town);
    by.set(r.coach_id, e);
  }
  return [...by.values()];
}

export type CoachFilter = { q: string; sport: string | null; level: string | null; kind: "all" | "independent" | "club"; maxPrice: number | null; group?: boolean };
export const NO_FILTER: CoachFilter = { q: "", sport: null, level: null, kind: "all", maxPrice: null };
const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Name or town search, sport, level, independent or at a club, and a price ceiling (a coach with no price stays in). */
export function filterCoaches(list: readonly CoachEntry[], f: CoachFilter): CoachEntry[] {
  const q = fold(f.q.trim());
  return list.filter((c) =>
    (!q || fold(c.name ?? "").includes(q) || c.towns.some((t) => fold(t).includes(q)) || c.places.some((p) => fold(p).includes(q))
      || fold(c.district ?? "").includes(q) || fold(c.governorate ?? "").includes(q))
    && (!f.sport || c.sports.includes(f.sport))
    && (!f.level || c.levels.includes(f.level))
    && (f.kind === "all" || (f.kind === "independent" ? c.independent : c.atClubs))
    && (f.maxPrice == null || priceOf(c) == null || Number(priceOf(c)) <= f.maxPrice)
    && (!f.group || c.group_lessons === true));
}
/** The lowest price a player can pay: the cheapest lesson type when known (s12 from_usd), else the hourly price. */
export function priceOf(c: CoachEntry): number | string | null {
  return c.from_usd != null ? c.from_usd : c.price_usd;
}

/** The club to show: the one the player came from, else the coach's first club. */
export function pickClub(card: CoachCard | null | undefined, clubId?: string | null): CoachClub | undefined {
  if (!card) return undefined;
  return card.clubs.find((c) => c.id === clubId) ?? card.clubs[0];
}

/** Seven days from `from` (YYYY-MM-DD), each with that day's windows "17:00–19:00", in order. */
export function weekRows(from: string, windows: readonly CoachWindow[]): { day: string; times: string[] }[] {
  return Array.from({ length: 7 }, (_, i) => {
    const day = shiftDate(from, i);
    const times = windows.filter((w) => w.day === day)
      .sort((a, b) => a.start_time.localeCompare(b.start_time))
      .map((w) => `${w.start_time.slice(0, 5)}–${w.end_time.slice(0, 5)}`);
    return { day, times };
  });
}

/**
 * The WhatsApp link with the same opening message as the website, or null when the coach has no usable number (then
 * the screen says so instead of offering a button that cannot work).
 */
/** Shown when the phone is offline before coaches have loaded (the read is paused and resumes on reconnect). */
export const OFFLINE_BODY = "Connect to the internet to see coaches. They load as soon as you are back online.";

export function whatsappLink(card: Pick<CoachCard, "name" | "whatsapp">, clubName: string | null, myName: string | null): string | null {
  const e164 = card.whatsapp ? normalizePhone(card.whatsapp) : null;
  if (!e164) return null;
  const signature = myName?.trim() ? `\n${myName.trim()}` : "";   // no name on the profile: no signature line
  const greeting = card.name?.trim() ? `Hi ${card.name.trim()}` : "Hi";
  const text = `${greeting}, I found you on ${APP_NAME}${clubName ? ` (${clubName})` : ""}. I'd like to book a session.${signature}`;
  return `https://wa.me/${waNumber(e164)}?text=${encodeURIComponent(text)}`;
}

/**
 * 18 Dec (WS1, s12 0160 coach_search): one row per coach, independent first, with every club, the starting price, group
 * lessons, area and photo. Filtering stays on the phone (instant); the server's rules decide who is listed.
 */
type SearchRow = { coach_id: string; name: string | null; sports: string[] | null; levels: string[] | null; price_usd: number | string | null; from_usd: number | string | null;
  group_lessons: boolean | null; town: string | null; district: string | null; governorate: string | null; independent: boolean | null;
  clubs: { id: string; name: string; slug: string }[] | null; whatsapp: string | null; profile_id: string | null; photo_version: number | null };
export function fromSearch(rows: readonly SearchRow[]): CoachEntry[] {
  return rows.map((r) => {
    const clubs = r.clubs ?? [];
    const places = [...(r.independent ? [r.town ? `Independent · ${r.town}` : "Independent"] : []), ...clubs.map((k) => k.name)];
    return { coach_id: r.coach_id, name: r.name, sports: r.sports ?? [], levels: r.levels ?? [], price_usd: r.price_usd, whatsapp: r.whatsapp,
      club_id: clubs[0]?.id ?? null, club_name: clubs[0]?.name ?? null, club_slug: clubs[0]?.slug ?? null, town: r.town,
      places, towns: r.town ? [r.town] : [], independent: r.independent === true, atClubs: clubs.length > 0,
      from_usd: r.from_usd == null ? null : Number(r.from_usd), group_lessons: r.group_lessons === true, district: r.district, governorate: r.governorate,
      profile_id: r.profile_id, photo_version: r.photo_version };
  });
}
export const coachSearchKey = ["coach-search"] as const;
export function useCoachSearch({ signedIn, enabled = true }: { signedIn: boolean; enabled?: boolean }) {
  return useQuery({ queryKey: coachSearchKey, enabled: signedIn && enabled, staleTime: 5 * 60_000, queryFn: async () => {
    const { data, error } = await supabase.rpc("coach_search", { p_sport: null, p_level: null, p_governorate: null, p_district: null, p_max_price: null, p_query: null });
    if (error) throw error;
    return fromSearch((data ?? []) as SearchRow[]);
  } });
}
