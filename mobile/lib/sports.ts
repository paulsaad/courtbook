import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { useCallback, useContext } from "react";
import { sportName } from "./days";

/**
 * The sports catalogue (admin-managed, F15): which sports players can choose, by display name, alphabetically (F16).
 * Loaded from the `sports` table (active only). Until it has loaded, or if it cannot load, the sports this app version
 * knows are shown, so the filters never flash empty. A sport added later appears without an app update; its mark is the
 * neutral "other" mark until a build draws one (components/SportMark.tsx). Every row's name (inactive included) also
 * becomes the display name everywhere (lib/days.ts sportName), so a renamed sport reads as renamed and a deactivated one
 * keeps its name on old bookings and games (#203).
 */
export type CatalogueSport = { code: string; name: string };

// Only sports active everywhere. Table tennis is left out (I-7, #108 review): it starts inactive (0100) and appears from
// the catalogue once an admin activates it, so an app that cannot read the catalogue never offers it early.
export const KNOWN_SPORTS: CatalogueSport[] = sortByName(
  ["padel", "tennis", "football", "basketball", "volleyball", "squash", "badminton"].map((code) => ({ code, name: sportName(code) })),
);

export function sortByName(list: CatalogueSport[]): CatalogueSport[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

/** Rows from the table → the chips: active only, "other" left out of choice lists, alphabetical by name. */
export function choosable(rows: { code: string; name_en: string | null; active?: boolean | null }[] | null | undefined): CatalogueSport[] {
  if (!rows?.length) return KNOWN_SPORTS;
  return sortByName(rows.filter((r) => r.active !== false && r.code !== "other").map((r) => ({ code: r.code, name: r.name_en?.trim() || sportName(r.code) })));
}

/** code → the admin's English name, for every row (active or not); blank names are left to the code fallback. */
export function catalogueNameMap(rows: { code: string; name_en: string | null }[]): Map<string, string> {
  const m = new Map<string, string>();
  for (const r of rows) { const n = r.name_en?.trim(); if (r.code && n) m.set(r.code, n); }
  return m;
}

export const sportsKey = ["sports-catalogue"] as const;

/** The whole catalogue, as one React Query entry: the active choices and every row's name (inactive included). */
export type Catalogue = { choices: CatalogueSport[]; names: Map<string, string> };

/**
 * Refreshed like every other read (lib/query.ts): when the app comes back to the foreground or a screen asks again,
 * once it is older than CATALOGUE_STALE_MS. An admin's rename, addition or deactivation therefore reaches open screens
 * within minutes, without a restart: every screen reads the names through this query (useSportName), so a new answer
 * re-renders them.
 */
export const CATALOGUE_STALE_MS = 10 * 60 * 1000;

export function useCatalogue() {
  return useQuery({
    queryKey: sportsKey,
    staleTime: CATALOGUE_STALE_MS,
    retry: 1,
    queryFn: async (): Promise<Catalogue> => {
      // Every row, active or not (readable by anyone, 0032): the names of deactivated sports stay available for old
      // bookings and games; only active ones are offered (choosable).
      const { data, error } = await supabase.from("sports").select("code, name_en, active").order("name_en");
      if (error) throw new Error("sports");
      const rows = (data ?? []) as { code: string; name_en: string | null; active: boolean | null }[];
      return { choices: choosable(rows), names: catalogueNameMap(rows) };
    },
  });
}

/** Active sports, alphabetical: the choices. Until the catalogue loads (or if it can't), the sports this version knows. */
export function useSports(): CatalogueSport[] {
  return useCatalogue().data?.choices ?? KNOWN_SPORTS;
}

/** code → the display name: the catalogue's (any sport, deactivated included) once loaded, else the readable code. */
export function useSportName(): (code: string) => string {
  // A label never breaks a screen: outside a query client (a component rendered on its own) the readable code name is
  // used. In the app the root provider is always there, so this is the catalogue, live.
  const client = QueryClientContext ? useContext(QueryClientContext) : undefined;
  return client ? useCatalogueNames() : sportName;
}
function useCatalogueNames(): (code: string) => string {
  const names = useCatalogue().data?.names;
  return useCallback((code: string) => (code && names?.get(code)) || sportName(code), [names]);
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
