import Svg, { Circle, Ellipse, Line, Path, Rect } from "react-native-svg";
/**
 * Equipment pictograms for the eight sports (Direction A, 13 Dec): 24-unit grid, stroke 1.75, round caps, drawn here
 * (no icon library has padel, squash or badminton). Decorative: the control carries the sport's name.
 * 27 Dec (Paul A12): personal training (dumbbell), skiing (skier), swimming (swimmer) and yoga (tree pose), same grid and
 * stroke. DRAWN lists every icon key; an admin may pick any of them for a new sport (sports.icon); anything else draws
 * the generic mark (a plain ball with a centre dot).
 */
export const DRAWN = ["padel", "tennis", "football", "basketball", "volleyball", "squash", "badminton", "table_tennis",
  "personal_training", "skiing", "swimming", "yoga"] as const;
/** Plain-word names an admin may also type for the four new icons. */
export const ICON_ALIASES: Record<string, (typeof DRAWN)[number]> = { dumbbell: "personal_training", fitness: "personal_training", gym: "personal_training", ski: "skiing", skis: "skiing", skier: "skiing", swim: "swimming", swimmer: "swimming", pool: "swimming", pose: "yoga", meditation: "yoga" };
export function glyphKey(key: string | null | undefined): string {
  const k = (key ?? "").trim().toLowerCase();
  if ((DRAWN as readonly string[]).includes(k)) return k;
  return ICON_ALIASES[k] ?? "other";
}
export function SportGlyph({ sport, size = 24, color, strokeWidth = 1.75 }: { sport: string; size?: number; color: string; strokeWidth?: number }) {
  const p = { fill: "none", stroke: color, strokeWidth, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" accessible={false}>
      {sport === "padel" && (<><Rect {...p} x={4.5} y={2.5} width={10} height={12} rx={5} /><Path {...p} d="M9.5 14.5v3.2M8.3 17.7h2.4l.4 3.8H7.9z" /><Circle cx={7.6} cy={6.6} r={0.75} fill={color} /><Circle cx={11.4} cy={6.6} r={0.75} fill={color} /><Circle cx={9.5} cy={9.4} r={0.75} fill={color} /><Circle {...p} cx={18.5} cy={17.5} r={2.3} /></>)}
      {sport === "tennis" && (<><Circle {...p} cx={12} cy={12} r={8.5} /><Path {...p} d="M5.2 6.8c3.3 2.4 3.3 8 0 10.4M18.8 6.8c-3.3 2.4-3.3 8 0 10.4" /></>)}
      {sport === "football" && (<><Circle {...p} cx={12} cy={12} r={8.5} /><Path {...p} d="m12 8.2 3.4 2.5-1.3 4h-4.2l-1.3-4zM12 8.2V3.6M15.4 10.7l4.3-1.4M14.1 14.7l2.7 3.6M9.9 14.7l-2.7 3.6M8.6 10.7 4.3 9.3" /></>)}
      {sport === "basketball" && (<><Circle {...p} cx={12} cy={12} r={8.5} /><Path {...p} d="M3.5 12h17M12 3.5v17M6 6c2.6 2.4 2.6 9.6 0 12M18 6c-2.6 2.4-2.6 9.6 0 12" /></>)}
      {sport === "volleyball" && (<><Circle {...p} cx={12} cy={12} r={8.5} /><Path {...p} d="M12 12V3.5M12 12l7.4 4.3M12 12l-7.4 4.3M12 3.5c-3.6 2-5.6 6.5-4.6 11.2M19.4 16.3c-.4-4.1-3.3-8.1-7.9-9.6M4.6 16.3c3.7 1.7 8.6 1.3 12.1-2" /></>)}
      {sport === "squash" && (<><Ellipse {...p} cx={10} cy={7.5} rx={4.2} ry={5.5} transform="rotate(-30 10 7.5)" /><Path fill="none" stroke={color} strokeWidth={1} d="M7.4 5.2l5.3 4.2M8.2 9.8l3.6-5.6" /><Path {...p} d="m12.6 12.2 1.6 2.8M13.4 14.2l3.6 6.2" strokeWidth={strokeWidth * 1.2} /><Circle cx={18.6} cy={6} r={1.6} fill={color} /></>)}
      {sport === "badminton" && (<><Path {...p} d="M9.2 13.8 5 4.5M12 13.3V3.8M14.8 13.8 19 4.5M5 4.5c2.3 1 4.6 1.3 7 1.3s4.7-.3 7-1.3M7.2 9.5c1.6.5 3.2.7 4.8.7s3.2-.2 4.8-.7" /><Path {...p} d="M8.6 13.8h6.8v1.4a3.4 3.4 0 0 1-6.8 0z" /></>)}
      {sport === "table_tennis" && (<><Circle cx={10} cy={10} r={6.5} fill={color} /><Path {...p} d="m14.8 14.8 4.2 4.2" strokeWidth={strokeWidth * 1.7} /><Circle {...p} cx={19} cy={5} r={1.7} /></>)}
      {sport === "personal_training" && (<><Path {...p} d="M8 12h8M3.2 10v4M20.8 10v4" /><Rect {...p} x={5} y={7.5} width={3} height={9} rx={1} /><Rect {...p} x={16} y={7.5} width={3} height={9} rx={1} /></>)}
      {sport === "skiing" && (<><Circle {...p} cx={14.6} cy={4.4} r={1.7} /><Path {...p} d="M13.7 7.3 10.6 11l3.2 2.4-1.5 4.2M10.6 11 8 14.3M12.3 9.2l4.2 2M16.5 11.2l1.4 5.6" /><Path {...p} d="M3.5 19.6 19.8 16c.9-.2 1.4-1 1.2-1.8" /></>)}
      {sport === "swimming" && (<><Circle {...p} cx={17} cy={6.2} r={1.7} /><Path {...p} d="M4 13l4.8-3.6 3.6 2.6 2.8-2" /><Path {...p} d="M3 16.5c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0M3 20.3c1.5 1 3 1 4.5 0s3-1 4.5 0 3 1 4.5 0 3-1 4.5 0" /></>)}
      {sport === "yoga" && (<><Circle {...p} cx={12} cy={5.3} r={1.6} /><Path {...p} d="M12 8.4v5.8M12 8.4 8.2 3.4M12 8.4l3.8-5M12 14.2v7.2M12 14.2l3.8 2.6-3.8 2" /></>)}
      {!(DRAWN as readonly string[]).includes(sport) && (<><Circle {...p} cx={12} cy={12} r={8.5} /><Circle cx={12} cy={12} r={1.4} fill={color} /></>)}
    </Svg>
  );
}
