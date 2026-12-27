/** A9–A15 (Paul 27 Dec): 12 activities, admin-managed; Arabic names from the catalogue; icons; activities without courts. */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildCatalogue, choosable, KNOWN_SPORTS, type SportRow } from "../lib/sports";
import { displaySportName, sportIconKey, usesCourts, rememberCatalogue, __forgetCatalogue } from "../lib/sportNames";
import { glyphKey, DRAWN } from "../components/SportGlyph";

const EIGHT: SportRow[] = [
  { code: "padel", name_en: "Padel", name_ar: "بادل", active: true }, { code: "tennis", name_en: "Tennis", name_ar: "تنس", active: true },
  { code: "football", name_en: "Football", name_ar: "كرة القدم", active: true }, { code: "basketball", name_en: "Basketball", name_ar: "كرة السلة", active: true },
  { code: "volleyball", name_en: "Volleyball", name_ar: "الكرة الطائرة", active: true }, { code: "squash", name_en: "Squash", name_ar: "اسكواش", active: true },
  { code: "badminton", name_en: "Badminton", name_ar: "ريشة طائرة", active: true }, { code: "table_tennis", name_en: "Table tennis", name_ar: null, active: false },
];
const FOUR: SportRow[] = [
  { code: "personal_training", name_en: "Personal training", name_ar: "التدريب الشخصي", active: true, facility: null, has_games: false },
  { code: "skiing", name_en: "Skiing", name_ar: "التزلج", active: true, facility: null, has_games: false },
  { code: "swimming", name_en: "Swimming", name_ar: "السباحة", active: true, facility: "lane", has_games: false },
  { code: "yoga", name_en: "Yoga", name_ar: "اليوغا", active: true, facility: null, has_games: false },
];
afterEach(() => __forgetCatalogue());

describe("dynamic catalogue", () => {
  it("12 activities: 7 active of the eight (table tennis inactive) + 4 new; inactive never offered, names kept for history", () => {
    const c = buildCatalogue([...EIGHT, ...FOUR], false);
    expect(c.choices.map((s) => s.code)).toHaveLength(11);
    expect(c.choices.find((s) => s.code === "table_tennis")).toBeUndefined();
    expect(displaySportName("table_tennis", c)).toBe("Table tennis");   // old bookings still read
  });
  it("a sport added from the dashboard appears with its names and the generic icon, without an app change", () => {
    const c = buildCatalogue([...EIGHT, { code: "archery", name_en: "Archery", name_ar: "الرماية", active: true }], false);
    expect(c.choices.map((s) => s.code)).toContain("archery");
    expect(displaySportName("archery", c)).toBe("Archery");
    expect(glyphKey(sportIconKey("archery", c))).toBe("other");
  });
  it("Arabic: the admin's Arabic name, no translation entry needed; falls back to English when blank", () => {
    const c = buildCatalogue([...FOUR, { code: "archery", name_en: "Archery", name_ar: "  ", active: true }], true);
    expect(c.choices.map((s) => s.name)).toEqual(expect.arrayContaining(["التدريب الشخصي", "التزلج", "السباحة", "اليوغا", "Archery"]));
    expect(c.namesAr!.get("yoga")).toBe("اليوغا");
    expect(c.namesAr!.has("archery")).toBe(false);
  });
  it("renaming reaches every label; deactivating removes it from choices only", () => {
    const before = buildCatalogue(FOUR, false), after = buildCatalogue(FOUR.map((r) => (r.code === "yoga" ? { ...r, name_en: "Yoga & stretching", active: false } : r)), false);
    expect(displaySportName("yoga", before)).toBe("Yoga");
    expect(displaySportName("yoga", after)).toBe("Yoga & stretching");
    expect(after.choices.map((s) => s.code)).not.toContain("yoga");
  });
  it("activities without courts are flagged; a catalogue without the column treats every sport as played on courts", () => {
    const c = buildCatalogue([...EIGHT, ...FOUR], false);
    expect(["personal_training", "skiing", "yoga"].every((k) => !usesCourts(k, c))).toBe(true);
    expect(usesCourts("swimming", c) && usesCourts("padel", c)).toBe(true);
    const legacy = buildCatalogue([...EIGHT, ...FOUR].map(({ facility: _f, has_games: _g, ...r }) => r), false);
    expect(usesCourts("yoga", legacy)).toBe(true);
  });
  it("the admin's icon choice (or a plain-word alias) is used for a new code; the eight keep their own drawing", () => {
    const c = buildCatalogue([{ code: "crossfit", name_en: "CrossFit", active: true, icon: "dumbbell" }, { code: "padel", name_en: "Padel", active: true, icon: "skis" }], false);
    expect(glyphKey(sportIconKey("crossfit", c))).toBe("personal_training");
    expect(glyphKey("padel")).toBe("padel");
    expect(DRAWN).toEqual(expect.arrayContaining(["personal_training", "skiing", "swimming", "yoga"]));
    expect(glyphKey("nonsense")).toBe("other");
  });
  it("30 sports: all offered, sorted by display name, no duplicates; malformed codes ignored", () => {
    const many: SportRow[] = Array.from({ length: 30 }, (_, i) => ({ code: `sport_${String(i).padStart(2, "0")}`, name_en: `Sport ${30 - i}`, active: true }));
    const list = choosable([...many, { code: "Bad Code", name_en: "Bad", active: true }], false);
    expect(list).toHaveLength(30);
    expect(new Set(list.map((s) => s.code)).size).toBe(30);
    expect(list[0].name.localeCompare(list[1].name)).toBeLessThan(0);
  });
  it("no catalogue: the version's known sports, never empty", () => {
    expect(choosable([], false)).toBe(KNOWN_SPORTS);
  });
  it("labels outside components read the last catalogue", () => {
    rememberCatalogue(buildCatalogue(FOUR, false));
    expect(displaySportName("personal_training")).toBe("Personal training");
  });
});

// Paul A11/A12 (27 Dec night): capabilities come from the catalogue; nothing is special-cased by name
import { capabilitiesOf } from "../lib/sports";
import { facilityOf, hasGames, hasLessons, hasLevels } from "../lib/sportNames";
describe("capabilities from the catalogue", () => {
  const CAPS: SportRow[] = [
    { code: "padel", name_en: "Padel", active: true, facility: "court", has_games: true, has_lessons: true, has_levels: true },
    { code: "personal_training", name_en: "Personal training", active: true, facility: null, has_games: false, has_lessons: true, has_levels: false },
    { code: "swimming", name_en: "Swimming", active: true, facility: "lane", has_games: false, has_lessons: true, has_levels: true },
    { code: "crossfit", name_en: "CrossFit", active: true, facility: null, has_games: false, has_lessons: true, has_levels: false, icon: "dumbbell" },
    { code: "chess", name_en: "Chess", active: true, facility: "table", has_games: true, has_lessons: false, has_levels: true },
  ];
  it("Paul's initial configuration adapts the app; a future activity behaves by its row alone", () => {
    const c = buildCatalogue(CAPS, false);
    expect([hasGames("personal_training", c), usesCourts("personal_training", c), hasLessons("personal_training", c), hasLevels("personal_training", c)]).toEqual([false, false, true, false]);
    expect([facilityOf("swimming", c), hasGames("swimming", c), hasLessons("swimming", c), usesCourts("swimming", c)]).toEqual(["lane", false, true, true]);
    expect([usesCourts("crossfit", c), hasGames("crossfit", c), hasLevels("crossfit", c)]).toEqual([false, false, false]);   // added from the dashboard
    expect([facilityOf("chess", c), hasGames("chess", c), hasLessons("chess", c)]).toEqual(["table", true, false]);
  });
  it("hooks' filters: court search ⊇ facility sports, games = facility + has_games, lessons = has_lessons", () => {
    const ch = buildCatalogue(CAPS, false).choices;
    expect(ch.filter((s) => s.courts !== false).map((s) => s.code).sort()).toEqual(["chess", "padel", "swimming"]);
    expect(ch.filter((s) => s.games !== false && s.courts !== false).map((s) => s.code).sort()).toEqual(["chess", "padel"]);
    expect(ch.filter((s) => s.lessons !== false).map((s) => s.code).sort()).toEqual(["crossfit", "padel", "personal_training", "swimming"]);
  });
  it("a database before the capability stage: every sport keeps today's behaviour", () => {
    expect(capabilitiesOf({ code: "padel", name_en: "Padel" })).toEqual({ facility: "court", games: true, lessons: true, levels: true });
    const legacy = buildCatalogue([{ code: "yoga", name_en: "Yoga", active: true }], false);
    expect([usesCourts("yoga", legacy), hasGames("yoga", legacy), hasLessons("yoga", legacy), hasLevels("yoga", legacy)]).toEqual([true, true, true, true]);
  });
  it("an unknown facility value is treated as not bookable (never invents a court)", () => {
    expect(capabilitiesOf({ code: "x", name_en: "X", facility: "ice rink" }).facility).toBeNull();
  });
});
