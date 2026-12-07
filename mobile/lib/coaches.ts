import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { normalizePhone, waNumber } from "../shared/phone";
import { shiftDate, todayIn } from "../shared/time";
import { sportName } from "./days";
import { APP_NAME } from "./brand";

/**
 * Coaches (native plan §3 "Coach discovery: Full", M4): the same three reads as the website's /coaches pages, under the
 * player's own session. coaches_directory, coach_card and coach_availability are granted to signed-in users only
 * (0020, 0022), so a signed-out visitor makes no call. Booking a coach stays outside the app: the player contacts the
 * coach on WhatsApp, as on the website. Nothing here writes.
 */
export type CoachRow = {
  coach_id: string; name: string | null; sports: string[]; levels: string[]; price_usd: number;
  whatsapp: string | null; club_id: string; club_name: string; club_slug: string; town: string | null;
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
  const from = club ? todayIn(club.timezone) : "";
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

/** The sports the listed coaches teach, each once, in the catalogue's name order (next milestone: coach sport filter). */
export function coachSports(rows: readonly CoachRow[], nameOf: (code: string) => string = sportName): string[] {
  return [...new Set(rows.flatMap((r) => r.sports))].sort((a, b) => nameOf(a).localeCompare(nameOf(b)));
}
/** The coaches who teach `sport` (all of them when no sport is chosen). */
export function withSport(rows: readonly CoachRow[], sport: string | null): CoachRow[] {
  return sport ? rows.filter((r) => r.sports.includes(sport)) : [...rows];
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
export function priceLine(usd: number | string): string {
  return `$${Number(usd).toFixed(0)}/h`;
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
