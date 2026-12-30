import { useCallback, useContext } from "react";
import { QueryClientContext, useQuery } from "@tanstack/react-query";
import { sportName } from "./days";

/**
 * Live sport names for screens (#203/#205), without the database client: this module only OBSERVES the catalogue's
 * React Query entry. The read itself (lib/sports.ts useCatalogue) runs from the root (SportsCatalogueLoader) and from
 * the screens that offer sports, and is refreshed like other reads (on resume, once older than CATALOGUE_STALE_MS).
 * Every new answer re-renders the screens that show a sport, so a rename reaches an open screen without a restart.
 */
export const sportsKey = ["sports-catalogue"] as const;
export const CATALOGUE_STALE_MS = 10 * 60 * 1000;
export type CatalogueSport = { code: string; name: string };
export type Catalogue = { choices: CatalogueSport[]; names: Map<string, string> };

/** code → the display name: the catalogue's (any sport, deactivated included) once loaded, else the readable code. */
export function useSportName(): (code: string) => string {
  // A label never breaks a screen: outside a query client (a component rendered on its own) the readable code name.
  const client = QueryClientContext ? useContext(QueryClientContext) : undefined;
  return client ? useObservedNames() : sportName;
}
function useObservedNames(): (code: string) => string {
  // observe only (enabled: false): never starts a read from here
  const names = useQuery<Catalogue>({ queryKey: sportsKey, enabled: false, staleTime: CATALOGUE_STALE_MS }).data?.names;
  return useCallback((code: string) => (code && names?.get(code)) || sportName(code), [names]);
}
