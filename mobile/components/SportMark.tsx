import { color as palette } from "../lib/theme";
import { SportGlyph } from "./SportGlyph";

export const SPORTS = ["padel", "tennis", "football", "basketball", "volleyball", "squash", "badminton", "table_tennis", "other"] as const;
export type Sport = (typeof SPORTS)[number];

/**
 * Direction A (Paul, 13 Dec): each sport as its equipment (racket, ball, shuttlecock, paddle), recognisable at 16–28 pt;
 * the court plans they replace blurred together at chip size. Red stays the marks' colour. Unknown sports: a plain ball.
 */
export function SportMark({ sport, size = 28, color = palette.cedarDeep }: { sport: string; size?: number; color?: string }) {
  const s = (SPORTS as readonly string[]).includes(sport) ? sport : "other";
  return <SportGlyph sport={s} size={size} color={color} />;
}
