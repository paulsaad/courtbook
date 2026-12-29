import { useCallback, useContext } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { sportName } from "./days";
import { isArabic } from "./i18n";

/**
 * Live sport names for screens (#203/#205), without the database client: this module only OBSERVES the catalogue's
 * React Query entry. The read itself (lib/sports.ts useCatalogue) runs from the root (SportsCatalogueLoader) and from
 * the screens that offer sports, and is refreshed like other reads (on resume, once older than CATALOGUE_STALE_MS).
 * Every new answer re-renders the screens that show a sport, so a rename reaches an open screen without a restart.
 */
export const sportsKey = ["sports-catalogue"] as const;
export const CATALOGUE_STALE_MS = 10 * 60 * 1000;
/**
 * A11/A12/A13 (Paul 27 Dec: 12 activities, more added from the dashboard with no app change):
 *  - `name` is the display name in the interface language: the admin's Arabic name (sports.name_ar) in Arabic, else the
 *    English one; a sport added from the dashboard needs no translation entry in the app;
 *  - `icon` is the admin's choice among the app's drawn icons (sports.icon), else the code;
 *  - capabilities (sports.facility / has_games / has_lessons / has_levels, lib/sports.ts CAPABILITY_COLUMNS): absent =
 *    today's behaviour (a court, games, lessons, levels). Such an activity is offered for coaches, lessons and profiles, never for court
 *    search, court booking or games.
 */
export type CatalogueSport = { code: string; name: string; icon?: string | null; courts?: boolean; facility?: string; games?: boolean; lessons?: boolean; levels?: boolean };
export type Catalogue = {
  choices: CatalogueSport[]; names: Map<string, string>; namesAr?: Map<string, string>; icons?: Map<string, string>;
  noCourts?: Set<string>; facilities?: Map<string, string>; noGames?: Set<string>; noLessons?: Set<string>; noLevels?: Set<string>;
};

/** The catalogue last read (any screen's read refreshes it), for code that is not a component (labels in lib/). */
let latest: Catalogue | null = null;
export function rememberCatalogue(c: Catalogue): Catalogue { latest = c; return c; }
export function __forgetCatalogue() { latest = null; }

/** code → display name: the admin's name in the interface language, else the English one, else the readable code. */
export function displaySportName(code: string, cat: Catalogue | null | undefined = latest): string {
  if (!code) return sportName(code);
  return (isArabic && cat?.namesAr?.get(code)) || cat?.names.get(code) || sportName(code);
}
/** The icon to draw for a code: the admin's choice, else the code itself (SportMark falls back to the generic mark). */
export function sportIconKey(code: string, cat: Catalogue | null | undefined = latest): string {
  return cat?.icons?.get(code) ?? code;
}
/** Bookable at clubs (has a facility)? Unknown sports and catalogues without the column: yes (as before). */
export function usesCourts(code: string, cat: Catalogue | null | undefined = latest): boolean {
  return !cat?.noCourts?.has(code);
}
/** What is booked for this sport: "court" (default), "lane", "pitch" or "table". */
export function facilityOf(code: string, cat: Catalogue | null | undefined = latest): "court" | "lane" | "pitch" | "table" {
  return (cat?.facilities?.get(code) as "court" | "lane" | "pitch" | "table" | undefined) ?? "court";
}
export function hasGames(code: string, cat: Catalogue | null | undefined = latest): boolean { return !cat?.noGames?.has(code) && usesCourts(code, cat); }
export function hasLessons(code: string, cat: Catalogue | null | undefined = latest): boolean { return !cat?.noLessons?.has(code); }
export function hasLevels(code: string, cat: Catalogue | null | undefined = latest): boolean { return !cat?.noLevels?.has(code); }

/** code → the display name: the catalogue's (any sport, deactivated included) once loaded, else the readable code. */
export function useSportName(): (code: string) => string {
  // A label never breaks a screen: outside a query client (a component rendered on its own) the readable code name.
  const client = QueryClientContext ? useContext(QueryClientContext) : undefined;
  return client ? useObservedNames() : (code: string) => displaySportName(code);
}
function useObservedNames(): (code: string) => string {
  // observe only (enabled: false): never starts a read from here
  const data = useQuery<Catalogue>({ queryKey: sportsKey, enabled: false, staleTime: CATALOGUE_STALE_MS }).data;
  return useCallback((code: string) => displaySportName(code, data), [data]);
}
