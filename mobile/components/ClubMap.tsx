/**
 * 0.9.0 without the interactive map: the native map is removed (no MapLibre in the build). Courts never renders this on
 * phones (mapAvailability is not ok there); it stays so the screen's code is unchanged. The web preview uses ClubMap.web.tsx.
 */
import type { LatLng } from "@shared/places";
import type { MapAvailability } from "../lib/mapAvailability";
import type { MapFailure } from "../lib/mapHealth";
import type { MapClub } from "../lib/clubMap";

export type ClubMapProps = {
  clubs: MapClub[]; origin: LatLng | null; date: string; sport: string | null; availability: Extract<MapAvailability, { ok: true }>;
  /** the map is not showing streets (style failed, tiles never drawn, or the provider stopped later): courts.tsx shows the list */
  onLoadError: (why: MapFailure) => void; height: number;
  /** the card opened or closed: how far below the top of the map area the card ends (dp), so the page can scroll to it */
  onReveal?: (bottom: number) => void;
  /** a finger is on the map itself (not the toolbar or the card): the page stops scrolling so the map gets the gesture */
  onMapTouch?: (on: boolean) => void;
};

export const CREDITS_H = 22;

export function ClubMap(_props: ClubMapProps): null {   // eslint-disable-line @typescript-eslint/no-unused-vars
  return null;
}
