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

/** The catalogue columns the app reads. */
export const SPORT_COLUMNS = "code, name_en, name_ar, active";
/** A row of the `sports` table; optional columns are used only when present. */
export type SportRow = { code: string; name_en: string | null; name_ar?: string | null; active?: boolean | null; icon?: string | null; has_courts?: boolean | null };
const clean = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const CODE = /^[a-z][a-z0-9_]{1,30}$/;

/** Rows from the table → the chips: active only, "other" left out of choice lists, alphabetical by display name. */
export function choosable(rows: SportRow[] | null | undefined, ar: boolean = isArabic): CatalogueSport[] {
  if (!rows?.length) return KNOWN_SPORTS;
  return sortByName(rows.filter((r) => r.active !== false && r.code !== "other" && CODE.test(r.code)).map((r) => {
    const s: CatalogueSport = { code: r.code, name: (ar && clean(r.name_ar)) || clean(r.name_en) || sportName(r.code) };
    const icon = clean(r.icon);
    if (icon) s.icon = icon;
    if (r.has_courts === false) s.courts = false;   // absent = played on courts, as every sport before the flag
    return s;
  }), ar ? "ar" : "en");
}

/** Every row → the catalogue (names in both languages for every sport, deactivated included; icons; no-court set). */
export function buildCatalogue(rows: SportRow[], ar: boolean = isArabic): Catalogue {
  const namesAr = new Map<string, string>(), icons = new Map<string, string>(), noCourts = new Set<string>();
  for (const r of rows) {
    if (!r.code) continue;
    const a = clean(r.name_ar), i = clean(r.icon);
    if (a) namesAr.set(r.code, a);
    if (i) icons.set(r.code, i);
    if (r.has_courts === false) noCourts.add(r.code);
  }
  return { choices: choosable(rows, ar), names: catalogueNameMap(rows), namesAr, icons, noCourts };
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

export function useCatalogue() {
  return useQuery({
    queryKey: sportsKey,
    staleTime: CATALOGUE_STALE_MS,
    retry: 1,
    queryFn: async (): Promise<Catalogue> => {
      // Every row, active or not (readable by anyone, 0032): the names of deactivated sports stay available for old
      // bookings and games; only active ones are offered (choosable).
      // Named columns only (Main 27 Dec: a new admin-only column must never reach the app unexpectedly). name_ar is in
      // the table since 0029. `icon` and `has_courts` are read by buildCatalogue when present, i.e. once a reviewed stage
      // adds them and this list names them.
      const { data, error } = await supabase.from("sports").select(SPORT_COLUMNS).order("name_en");
      if (error) throw new Error("sports");
      return rememberCatalogue(buildCatalogue((data ?? []) as SportRow[]));
    },
  });
}

/** Active sports, alphabetical: the choices. Until the catalogue loads (or if it can't), the sports this version knows. */
export function useSports(): CatalogueSport[] {
  return useCatalogue().data?.choices ?? KNOWN_SPORTS;
}
/** A13: the active sports played on courts: court search, court booking and games offer only these. */
export function useCourtSports(): CatalogueSport[] {
  return useSports().filter((s) => s.courts !== false);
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
