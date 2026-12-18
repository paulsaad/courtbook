import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { normalizePhone, waNumber } from "../shared/phone";
import { shiftDate, todayIn } from "../shared/time";
import { sportName, useToday } from "./days";
import { APP_NAME } from "./brand";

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
  return codes.map(nameOf).join(", ");
}

/** "Beginner, Advanced" from level codes. */
export function levelsLine(codes: readonly string[]): string {
  return codes.map(sportName).join(", ");
}

/** "$25/h", whole dollars as on the website. */
export function priceLine(usd: number | string | null | undefined): string {
  return usd == null || usd === "" || !Number.isFinite(Number(usd)) ? "Price on request" : `$${Number(usd).toFixed(0)}/h`;
}

/**
 * 18 Dec (WS1, discovery): one entry per coach, whatever the number of clubs, with every place they coach (their clubs,
 * and their own town when independently listed). The directory's order (by name) is kept.
 */
export type CoachEntry = CoachRow & { places: string[]; towns: string[]; independent: boolean; atClubs: boolean };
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

export type CoachFilter = { q: string; sport: string | null; level: string | null; kind: "all" | "independent" | "club"; maxPrice: number | null };
export const NO_FILTER: CoachFilter = { q: "", sport: null, level: null, kind: "all", maxPrice: null };
const fold = (t: string) => t.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");
/** Name or town search, sport, level, independent or at a club, and a price ceiling (a coach with no price stays in). */
export function filterCoaches(list: readonly CoachEntry[], f: CoachFilter): CoachEntry[] {
  const q = fold(f.q.trim());
  return list.filter((c) =>
    (!q || fold(c.name ?? "").includes(q) || c.towns.some((t) => fold(t).includes(q)) || c.places.some((p) => fold(p).includes(q)))
    && (!f.sport || c.sports.includes(f.sport))
    && (!f.level || c.levels.includes(f.level))
    && (f.kind === "all" || (f.kind === "independent" ? c.independent : c.atClubs))
    && (f.maxPrice == null || c.price_usd == null || Number(c.price_usd) <= f.maxPrice));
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
