import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { sportName } from "./days";
import { CATALOGUE_STALE_MS, rememberCatalogue, sportsKey, type Catalogue, type CatalogueSport } from "./sportNames";
import { isArabic } from "./i18n";
export { CATALOGUE_STALE_MS, sportsKey, useSportName, type Catalogue, type CatalogueSport } from "./sportNames";

/**
 * The sports catalogue (admin-managed, F15): which sports players can choose, by display name, alphabetically (F16).
 * Loaded from the `sports` table (active only). Until it has loaded, or if it cannot load, the sports this app version
 * knows are shown, so the filters never flash empty. A sport added later appears without an app update; its mark is the
 * neutral "other" mark until a build draws one (components/SportMark.tsx). Every row's name (inactive included) also
 * becomes the display name everywhere (lib/days.ts sportName), so a renamed sport reads as renamed and a deactivated one
 * keeps its name on old bookings and games (#203).
 */

// Only sports active everywhere. Table tennis is left out (I-7, #108 review): it starts inactive (0100) and appears from
// the catalogue once an admin activates it, so an app that cannot read the catalogue never offers it early.
export const KNOWN_SPORTS: CatalogueSport[] = sortByName(
  ["padel", "tennis", "football", "basketball", "volleyball", "squash", "badminton"].map((code) => ({ code, name: sportName(code) })),
);

export function sortByName(list: CatalogueSport[], lang: "ar" | "en" = isArabic ? "ar" : "en"): CatalogueSport[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, lang, { sensitivity: "base" }));
}

/**
 * The catalogue columns the app reads (Paul A11/A12, 27 Dec night; contract proposed to Main on #517). All public, no
 * admin-only field. CAPABILITY_COLUMNS arrive with Main's capability stage; until then a database without them answers
 * 42703 / PGRST204 and the app reads SPORT_COLUMNS (every sport behaves as before: court, games, lessons, levels).
 *  - icon:        the admin's choice among the app's drawn icons (SportGlyph DRAWN + aliases), else the generic mark
 *  - facility:    what is booked at clubs ('court' | 'lane' | 'pitch' | 'table'); null = not bookable at clubs
 *  - has_games:   players can post and join games
 *  - has_lessons: coaches can offer it
 *  - has_levels:  beginner–advanced is asked and shown
 */
export const SPORT_COLUMNS = "code, name_en, name_ar, active";
// written out (not built from SPORT_COLUMNS) so the stage check reads the exact columns asked for
export const CAPABILITY_COLUMNS = "code, name_en, name_ar, active, icon, facility, has_games, has_lessons, has_levels";
export type Facility = "court" | "lane" | "pitch" | "table";
const FACILITIES: readonly string[] = ["court", "lane", "pitch", "table"];
/** A row of the `sports` table; capability columns are undefined on a database without them. */
export type SportRow = {
  code: string; name_en: string | null; name_ar?: string | null; active?: boolean | null;
  icon?: string | null; facility?: string | null; has_games?: boolean | null; has_lessons?: boolean | null; has_levels?: boolean | null;
};
/** Capabilities of one row. A column the database doesn't have yet (undefined) keeps today's behaviour. */
export function capabilitiesOf(r: SportRow): { facility: Facility | null; games: boolean; lessons: boolean; levels: boolean } {
  const facility = r.facility === undefined ? "court" : (typeof r.facility === "string" && FACILITIES.includes(r.facility) ? (r.facility as Facility) : null);
  return { facility, games: r.has_games !== false, lessons: r.has_lessons !== false, levels: r.has_levels !== false };
}
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const CODE = /^[a-z][a-z0-9_]{1,30}$/;

/** Rows from the table → the chips: active only, "other" left out of choice lists, alphabetical by display name. */
export function choosable(rows: SportRow[] | null | undefined, ar: boolean = isArabic): CatalogueSport[] {
  if (!rows?.length) return KNOWN_SPORTS;
  return sortByName(rows.filter((r) => r.active !== false && r.code !== "other" && CODE.test(r.code)).map((r) => {
    const s: CatalogueSport = { code: r.code, name: (ar && clean(r.name_ar)) || clean(r.name_en) || sportName(r.code) };
    const icon = clean(r.icon);
    if (icon) s.icon = icon;
    const c = capabilitiesOf(r);   // only what differs from today's default is set, so older shapes stay equal
    if (c.facility === null) s.courts = false;
    else if (c.facility !== "court") s.facility = c.facility;
    if (!c.games) s.games = false;
    if (!c.lessons) s.lessons = false;
    if (!c.levels) s.levels = false;
    return s;
  }), ar ? "ar" : "en");
}

/** Every row → the catalogue (names in both languages for every sport, deactivated included; icons; capabilities). */
export function buildCatalogue(rows: SportRow[], ar: boolean = isArabic): Catalogue {
  const namesAr = new Map<string, string>(), icons = new Map<string, string>(), noCourts = new Set<string>();
  const facilities = new Map<string, string>(), noGames = new Set<string>(), noLessons = new Set<string>(), noLevels = new Set<string>();
  for (const r of rows) {
    if (!r.code) continue;
    const a = clean(r.name_ar), i = clean(r.icon), c = capabilitiesOf(r);
    if (a) namesAr.set(r.code, a);
    if (i) icons.set(r.code, i);
    if (c.facility === null) noCourts.add(r.code); else facilities.set(r.code, c.facility);
    if (!c.games) noGames.add(r.code);
    if (!c.lessons) noLessons.add(r.code);
    if (!c.levels) noLevels.add(r.code);
  }
  return { choices: choosable(rows, ar), names: catalogueNameMap(rows), namesAr, icons, noCourts, facilities, noGames, noLessons, noLevels };
}

/** code → the admin's English name, for every row (active or not); blank names are left to the code fallback. */
export function catalogueNameMap(rows: { code: string; name_en: string | null }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) { const n = r.name_en?.trim(); if (r.code && n) m.set(r.code, n); }
  return m;
}



/**
 * Refreshed like every other read (lib/query.ts): when the app comes back to the foreground or a screen asks again,
 * once it is older than CATALOGUE_STALE_MS. An admin's rename, addition or deactivation therefore reaches open screens
 * within minutes, without a restart: every screen reads the names through this query (useSportName), so a new answer
 * re-renders them.
 */

let capabilityColumnsMissing = false;
export function __resetCatalogueColumns() { capabilityColumnsMissing = false; }
/** The catalogue read (exported for tests). */
export async function catalogueQueryFn(): Promise<Catalogue> {
      // Every row, active or not (readable by anyone, 0032): the names of deactivated sports stay available for old
      // bookings and games; only active ones are offered (choosable).
      // Named columns only (Main 27 Dec: a new admin-only column must never reach the app unexpectedly). The capability
      // columns first; a database before Main's capability stage answers "no such column" and the base list is read.
      type Read = { data: unknown[] | null; error: { code?: string; message?: string } | null };
      // A20: once this run has seen the database without them, later refreshes ask for the base list directly (no
      // doubled request every refresh until the capability stage); a new run tries again
      let r: Read = capabilityColumnsMissing
        ? await supabase.from("sports").select(SPORT_COLUMNS).order("name_en")
        : await supabase.from("sports").select(CAPABILITY_COLUMNS).order("name_en");
      if (!capabilityColumnsMissing && r.error && missingColumn(r.error)) {
        capabilityColumnsMissing = true;
        r = await supabase.from("sports").select(SPORT_COLUMNS).order("name_en");
      }
      if (r.error) throw new Error("sports");
      return rememberCatalogue(buildCatalogue((r.data ?? []) as SportRow[]));
    }

export function useCatalogue() {
  return useQuery({
    queryKey: sportsKey,
    staleTime: CATALOGUE_STALE_MS,
    retry: 1,
    queryFn: catalogueQueryFn,
  });
}

const missingColumn = (e: { code?: string; message?: string }) => e.code === "42703" || e.code === "PGRST204" || /column .* does not exist/i.test(e.message ?? "");

/** Active sports, alphabetical: the choices. Until the catalogue loads (or if it can't), the sports this version knows. */
export function useSports(): CatalogueSport[] {
  return useCatalogue().data?.choices ?? KNOWN_SPORTS;
}
/** A12: the active sports bookable at clubs (a facility): court search, club courts and club registration. */
export function useCourtSports(): CatalogueSport[] {
  return useSports().filter((s) => s.courts !== false);
}
/** A12: the active sports with matchmaking: finding, posting and joining games. */
export function useGameSports(): CatalogueSport[] {
  return useSports().filter((s) => s.games !== false && s.courts !== false);
}
/** A12: the active sports coaches can offer: coach registration, offerings, coach search, lesson requests. */
export function useLessonSports(): CatalogueSport[] {
  return useSports().filter((s) => s.lessons !== false);
}

/** Mounted once at the root: starts the catalogue read at launch, so names are the admin's from the first screens. */
export function SportsCatalogueLoader(): null {
  useCatalogue();
  return null;
}

/** The catalogue's name for a code, else a readable fallback. */
export function nameOf(code: string, list: CatalogueSport[]): string {
  return list.find((s) => s.code === code)?.name ?? sportName(code);
}
