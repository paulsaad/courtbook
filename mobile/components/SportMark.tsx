import { color as palette } from "../lib/theme";
import { DRAWN, glyphKey, SportGlyph } from "./SportGlyph";
import { sportIconKey } from "../lib/sportNames";

export const SPORTS = [...DRAWN, "other"] as const;
export type Sport = (typeof SPORTS)[number];

/**
 * Direction A (Paul, 13 Dec): each sport as its equipment (racket, ball, shuttlecock, paddle), recognisable at 16–28 pt;
 * the court plans they replace blurred together at chip size. Red stays the marks' colour. Unknown sports: a plain ball.
 * 27 Dec: own drawing first (a code's drawing can't be replaced), then the admin's chosen icon, then the plain ball.
 */
export function SportMark({ sport, size = 28, color = palette.cedarDeep }: { sport: string; size?: number; color?: string }) {
  // A12: the admin's icon for this sport (sports.icon) when set, else the sport's own drawing, else the generic mark;
  // a sport added from the dashboard never needs an app change to show a sensible icon
  const own = glyphKey(sport);
  const s = own !== "other" ? own : glyphKey(sportIconKey(sport));
  return <SportGlyph sport={s} size={size} color={color} />;
}
