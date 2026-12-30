/**
 * 30 Dec (Paul via Main, #517): all 12 sports ON at public launch, production only, with Main's switch
 * docs/ops/switches/sports-on.sql (prep/146-launch a9826d14). The four new rows are read from migration 0177 and the five
 * approved rules from the switch itself (not retyped), then passed through the app's own catalogue code, icon choice,
 * capability helpers and booking-panel wording: lists, icons, no game for the four, a swimming lane booked as a lane.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCatalogue, choosable, type SportRow } from "../lib/sports";
import { facilityOf, hasGames, hasLessons, hasLevels, sportIconKey, usesCourts } from "../lib/sportNames";
import { DRAWN, glyphKey } from "../components/SportGlyph";
import { panelTerms } from "../lib/bookingTerms";
import ar from "../lib/i18n/ar.json";

const ROOT = join(__dirname, "..", "..");
const M0177 = readFileSync(join(ROOT, "supabase", "migrations", "0177_sport_capabilities.sql"), "utf8");
const SWITCH = join(ROOT, "docs", "ops", "switches", "sports-on.sql");

function rows0177(): SportRow[] {
  const block = M0177.slice(M0177.indexOf("insert into sports (code, name_en, name_ar, sort_order, active, aliases, facility, has_lessons, has_games, has_levels, icon) values"));
  const out: SportRow[] = [];
  for (const m of block.matchAll(/\(\s*'([a-z_]+)',\s*'([^']+)',\s*'([^']+)',\s*\d+,\s*(true|false),\s*'[^']*',\s*(null|'[a-z]+'),\s*(true|false),\s*(true|false),\s*(true|false),\s*'([a-z_]+)'\s*\)/g)) {
    out.push({ code: m[1], name_en: m[2], name_ar: m[3], active: m[4] === "true", facility: m[5] === "null" ? null : m[5].slice(1, -1),
      has_lessons: m[6] === "true", has_games: m[7] === "true", has_levels: m[8] === "true", icon: m[9] });
    if (out.length === 4) break;
  }
  return out;
}
/** the switch's approved rules: (code, facility, lessons, games, levels) */
function switchRules(sql: string) {
  const v = sql.slice(sql.indexOf("join (values"), sql.indexOf(") w(code, facility, lessons, games, levels)"));
  return Object.fromEntries([...v.matchAll(/\('([a-z_]+)',\s*(null|'[a-z]+'),\s*(true|false),\s*(true|false),\s*(true|false)\)/g)]
    .map((m) => [m[1], { facility: m[2] === "null" ? null : m[2].slice(1, -1), lessons: m[3] === "true", games: m[4] === "true", levels: m[5] === "true" }]));
}

// the seven already on in production keep 'court' and everything on (0177's header); names as the app's own catalogue
const SEVEN: SportRow[] = [
  ["padel", "Padel", "بادل"], ["tennis", "Tennis", "تنس"], ["football", "Football", "كرة القدم"], ["basketball", "Basketball", "كرة السلة"],
  ["volleyball", "Volleyball", "الكرة الطائرة"], ["squash", "Squash", "الاسكواش"], ["badminton", "Badminton", "الريشة الطائرة"],
].map(([code, name_en, name_ar]) => ({ code, name_en, name_ar, active: true, icon: null, facility: "court", has_games: true, has_lessons: true, has_levels: true }));
// table tennis after the switch: 0100's row (court, all on), Arabic name set by the switch
const TABLE_TENNIS: SportRow = { code: "table_tennis", name_en: "Table tennis", name_ar: "كرة الطاولة", active: true, icon: null, facility: "court", has_games: true, has_lessons: true, has_levels: true };
const FOUR = rows0177().map((r) => ({ ...r, active: true }));
const ALL = [...SEVEN, TABLE_TENNIS, FOUR].flat();
const cat = buildCatalogue(ALL, false);
const codes = (f: (c: string) => boolean) => cat.choices.map((s) => s.code).filter(f).sort();

it("the switch (when present on this line) approves exactly 0177's rules for the four, and table tennis as a court sport with everything", () => {
  const want = { ...Object.fromEntries(FOUR.map((r) => [r.code, { facility: r.facility, lessons: r.has_lessons, games: r.has_games, levels: r.has_levels }])),
    table_tennis: { facility: "court", lessons: true, games: true, levels: true } };
  if (existsSync(SWITCH)) {
    const sql = readFileSync(SWITCH, "utf8");
    expect(switchRules(sql)).toEqual(want);
    expect(sql).toContain("'كرة الطاولة'");
  }
  expect(Object.keys(want).sort()).toEqual(["personal_training", "skiing", "swimming", "table_tennis", "yoga"]);
});

it("lists: all 12 are offered, with both names (English and Arabic), sorted by display name", () => {
  expect(cat.choices).toHaveLength(12);
  expect(codes(() => true)).toEqual(["badminton", "basketball", "football", "padel", "personal_training", "skiing", "squash", "swimming", "table_tennis", "tennis", "volleyball", "yoga"]);
  const arList = choosable(ALL, true);
  for (const r of ALL) {
    expect(arList.find((s) => s.code === r.code)?.name).toBe(r.name_ar);
    expect(cat.choices.find((s) => s.code === r.code)?.name).toBe(r.name_en);
  }
  expect((ar as Record<string, string>)["Table tennis"]).toBe("كرة الطاولة");   // the app's own word = the switch's
});

it("icons: every sport draws its own picture (no generic ball)", () => {
  for (const r of ALL) {
    const own = glyphKey(r.code);
    const key = own !== "other" ? own : glyphKey(sportIconKey(r.code, cat));
    expect(DRAWN).toContain(key);
    expect(key).toBe(r.code);
  }
});

it("club booking: the eight court sports and swimming (by lane); personal training, yoga and skiing are never bookable at a club", () => {
  expect(codes((c) => usesCourts(c, cat))).toEqual(["badminton", "basketball", "football", "padel", "squash", "swimming", "table_tennis", "tennis", "volleyball"]);
  expect(facilityOf("swimming", cat)).toBe("lane");
  for (const c of ["padel", "table_tennis", "football"]) expect(facilityOf(c, cat)).toBe("court");
});

it("games: none of the four (only the eight court sports)", () => {
  expect(codes((c) => hasGames(c, cat))).toEqual(["badminton", "basketball", "football", "padel", "squash", "table_tennis", "tennis", "volleyball"]);
  for (const c of ["personal_training", "skiing", "swimming", "yoga"]) expect(hasGames(c, cat)).toBe(false);
});

it("lessons: all 12; levels: all but personal training and yoga", () => {
  expect(codes((c) => hasLessons(c, cat))).toHaveLength(12);
  expect(codes((c) => !hasLevels(c, cat))).toEqual(["personal_training", "yoga"]);
});

it("a swimming lane is booked as a lane: the booking panel says Lane, in English and Arabic", () => {
  const base = { fee: 0, feeClub: false, atDesk: true, cutoffHours: null, start: "2027-01-05T16:00:00Z", timezone: "Asia/Beirut", now: Date.parse("2027-01-01T00:00:00Z") };
  expect(panelTerms({ ...base, price: 12, facility: facilityOf("swimming", cat) })?.parts[0]).toBe("Lane $12, paid at the club");
  expect(panelTerms({ ...base, price: null, facility: facilityOf("swimming", cat) })?.parts[0]).toBe("Lane price set by the club, paid at the club");
  expect(panelTerms({ ...base, price: 12, facility: facilityOf("padel", cat) })?.parts[0]).toBe("Court $12, paid at the club");
  const A = ar as Record<string, string>;
  expect(A["Lane {0}, paid at the club"]).toBe("الحارة {0}، تُدفع في النادي");
  expect(A["Lane price set by the club, paid at the club"]).toBeTruthy();
});
