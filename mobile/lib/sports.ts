import { useQuery } from "@tanstack/react-query";
import { supabase } from "./supabase";
import { setSportNames, sportName } from "./days";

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

export function useSports() {
  const q = useQuery({
    queryKey: sportsKey,
    staleTime: 6 * 60 * 60 * 1000,
    retry: 1,
    queryFn: async () => {
      // Every row, active or not (readable by anyone, 0032): the names of deactivated sports stay available for old
      // bookings and games; only active ones are offered (choosable).
      const { data, error } = await supabase.from("sports").select("code, name_en, active").order("name_en");
      if (error) throw new Error("sports");
      const rows = (data ?? []) as { code: string; name_en: string | null; active: boolean | null }[];
      setSportNames(catalogueNameMap(rows));
      return choosable(rows);
    },
  });
  return q.data ?? KNOWN_SPORTS;
}

/** The catalogue's name for a code, else a readable fallback. */
export function nameOf(code: string, list: CatalogueSport[]): string {
  return list.find((s) => s.code === code)?.name ?? sportName(code);
}

/** Mounted once at the root: loads the catalogue at start, so every screen's sport names (sportName) are the admin's,
 *  including on Bookings and games before any sport filter has been opened. Renders nothing. */
export function SportsCatalogueLoader(): null {
  useSports();
  return null;
}
