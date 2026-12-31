/**
 * 29 Dec (Paul: verify the four new sports end to end before the 12-sport update). The catalogue rows are read from the
 * real migration 0177 (supabase/migrations/0177_sport_capabilities.sql), not retyped, and passed through the app's own
 * catalogue code (lib/sports.ts) and icon set (components/SportGlyph.tsx): what each new sport is offered for in the app
 * must equal what the database allows (0177's checks), in English and in Arabic, and nothing changes while they are off.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { buildCatalogue, choosable, type SportRow } from "../lib/sports";
import { DRAWN } from "../components/SportGlyph";

const SQL = readFileSync(join(__dirname, "..", "..", "supabase", "migrations", "0177_sport_capabilities.sql"), "utf8");
/** the four rows of 0177's insert, parsed: (code, name_en, name_ar, sort_order, active, aliases, facility, has_lessons, has_games, has_levels, icon) */
function rows0177(): SportRow[] {
  const block = SQL.slice(SQL.indexOf("insert into sports (code, name_en, name_ar, sort_order, active, aliases, facility, has_lessons, has_games, has_levels, icon) values"));
  const out: SportRow[] = [];
  for (const m of block.matchAll(/\(\s*'([a-z_]+)',\s*'([^']+)',\s*'([^']+)',\s*\d+,\s*(true|false),\s*'[^']*',\s*(null|'[a-z]+'),\s*(true|false),\s*(true|false),\s*(true|false),\s*'([a-z_]+)'\s*\)/g)) {
    out.push({ code: m[1], name_en: m[2], name_ar: m[3], active: m[4] === "true", facility: m[5] === "null" ? null : m[5].slice(1, -1),
      has_lessons: m[6] === "true", has_games: m[7] === "true", has_levels: m[8] === "true", icon: m[9] });
    if (out.length === 4) break;
  }
  return out;
}
// the eight existing sports keep 'court' and everything on (0177's header); two stand in for them
const EXISTING: SportRow[] = [
  { code: "padel", name_en: "Padel", name_ar: "بادل", active: true, icon: null, facility: "court", has_games: true, has_lessons: true, has_levels: true },
  { code: "tennis", name_en: "Tennis", name_ar: "تنس", active: true, icon: null, facility: "court", has_games: true, has_lessons: true, has_levels: true },
];
const NEW = rows0177();
const on = (r: SportRow) => ({ ...r, active: true });
const pick = <T extends { code: string }>(list: T[], code: string): T | undefined => list.find((s) => s.code === code);

it("0177 adds exactly the four, all OFF, with Paul's table (lessons, club booking, games, levels)", () => {
  expect(NEW.map((r) => r.code).sort()).toEqual(["personal_training", "skiing", "swimming", "yoga"]);
  expect(NEW.every((r) => r.active === false)).toBe(true);
  const t = Object.fromEntries(NEW.map((r) => [r.code, [r.has_lessons, r.facility, r.has_games, r.has_levels]]));
  expect(t).toEqual({
    personal_training: [true, null, false, false],
    yoga: [true, null, false, false],
    skiing: [true, null, false, true],
    swimming: [true, "lane", false, true],
  });
});

it("while OFF (as on staging with the closed testers): nothing new is offered anywhere; names and icons stay readable", () => {
  const cat = buildCatalogue([...EXISTING, ...NEW], false);
  expect(cat.choices.map((s) => s.code).sort()).toEqual(["padel", "tennis"]);
  for (const r of NEW) { expect(cat.names.get(r.code)).toBe(r.name_en); expect(cat.icons?.get(r.code)).toBe(r.code); }
});

it("every new icon key is one the app draws (no generic fallback for the four)", () => {
  for (const r of NEW) expect(DRAWN).toContain(r.icon);
});

describe("once switched ON: the app offers each only where the database allows it", () => {
  const list = choosable([...EXISTING, ...NEW.map(on)], false);
  const courts = list.filter((s) => s.courts !== false).map((s) => s.code);          // useCourtSports
  const games = list.filter((s) => s.games !== false && s.courts !== false).map((s) => s.code);   // useGameSports
  const lessons = list.filter((s) => s.lessons !== false).map((s) => s.code);         // useLessonSports
  const levels = list.filter((s) => s.levels !== false).map((s) => s.code);
  it("club booking: swimming only (by lane); personal training, yoga and skiing are not bookable at clubs", () => {
    expect(courts.sort()).toEqual(["padel", "swimming", "tennis"]);
    expect(pick(list, "swimming")).toMatchObject({ facility: "lane" });
  });
  it("games: none of the four (0177 refuses a game for them: sport_no_games)", () => {
    expect(games.sort()).toEqual(["padel", "tennis"]);
  });
  it("coaching: all four (lessons at a non-club place need no court)", () => {
    expect(lessons.sort()).toEqual(["padel", "personal_training", "skiing", "swimming", "tennis", "yoga"]);
  });
  it("levels: skiing and swimming yes; personal training and yoga no (0177 refuses a level: sport_no_levels)", () => {
    expect(levels.sort()).toEqual(["padel", "skiing", "swimming", "tennis"]);
  });
});

it("Arabic: the four read their catalogue names (no app translation needed), sorted by the Arabic name", () => {
  const ar = choosable([...EXISTING, ...NEW.map(on)], true);
  expect(Object.fromEntries(NEW.map((r) => [r.code, pick(ar, r.code)?.name]))).toEqual({
    personal_training: "التدريب الشخصي", skiing: "التزلج", swimming: "السباحة", yoga: "اليوغا",
  });
  const names = ar.map((s) => s.name);
  expect([...names].sort((a, b) => a.localeCompare(b, "ar"))).toEqual(names);
});
