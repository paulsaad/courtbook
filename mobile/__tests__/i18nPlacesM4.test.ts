/**
 * M4 (26 Dec, Paul's Arabic screenshots of staging build 7): text that stayed English in the Arabic interface.
 *  - place names (governorates, districts, seeded towns) now come from lib/i18n/ar-places.json, the file the website
 *    already used (generated from the database seed), loaded under the interface catalogue;
 *  - sentences whose gap held an English word ("Free times today at 8 clubs", "3 clubs aren't on the map yet…",
 *    "Levels 2–4") have whole-sentence entries; the number agreement turns نادٍ into the right form.
 * Each case also shows the English it replaces still matches nothing without the new entries (control).
 */
import { makeTranslator } from "../lib/i18n";
import { agreeNumbers } from "../lib/i18n/numbers";
import AR from "../lib/i18n/ar.json";
import PLACES from "../lib/i18n/ar-places.json";

const t = makeTranslator({ ...(PLACES as Record<string, string>), ...(AR as Record<string, string>) });
const ar = (s: string) => agreeNumbers(t.translate(s));

test.each([
  ["Free times today at 8 clubs", "الأوقات المتاحة اليوم في 8 أندية"],
  ["Free times today at 1 club", "الأوقات المتاحة اليوم في نادٍ واحد"],
  ["Free times today at 12 clubs", "الأوقات المتاحة اليوم في 12 نادياً"],
  ["Free times today at 8+ clubs", "الأوقات المتاحة اليوم في 8 أندية أو أكثر"],
  ["3 clubs aren't on the map yet: listed under the map.", "عدد الأندية خارج الخريطة بعد: 3. القائمة تحت الخريطة."],
  ["1 club isn't on the map yet: listed under the map.", "نادٍ واحد ليس على الخريطة بعد: مدرج تحت الخريطة."],
  ["The 4 clubs that match aren't on the map yet: listed under the map.", "الأندية المطابقة (4) ليست على الخريطة بعد: مدرجة تحت الخريطة."],
  ["5 clubs aren't on the map yet (no map point):", "عدد الأندية خارج الخريطة بعد (بلا نقطة على الخريطة): 5"],
  ["Levels 2–4", "المستويات 2–4"],
  ["Levels 2–10", "المستويات 2–10"],
  ["Levels 3–5 (approx.)", "المستويات 3–5 (تقريباً)"],
  ["North", "الشمال"], ["Akkar", "عكار"], ["Koura", "الكورة"], ["Minieh–Danniyeh", "المنية - الضنية"], ["Mount Lebanon", "جبل لبنان"],
  ["All Lebanon", "كل لبنان"], ["All sports", "كل الرياضات"], ["Today 26", "اليوم 26"],
])("%s", (en, want) => { expect(ar(en)).toBe(want); });

test("control: without the new entries these stay English", () => {
  const old = makeTranslator(AR as Record<string, string>);
  const added = ["Free times today at {0} club", "Free times today at {0} clubs", "Free times today at {0}+ clubs", "Levels {0}–{1}", "Levels {0}–{1} (approx.)",
    "{0} clubs aren't on the map yet: listed under the map.",
    // Aux 113 (26 Dec) adds a second route for a level range ("Levels {0}"); the control removes both
    "Levels {0}"];
  const before = makeTranslator(Object.fromEntries(Object.entries(AR as Record<string, string>).filter(([k]) => !added.includes(k))));
  expect(before.translate("Free times today at 8 clubs")).toBe("Free times today at 8 clubs");
  expect(before.translate("Levels 2–4")).toBe("Levels 2–4");
  expect(before.translate("3 clubs aren't on the map yet: listed under the map.")).toBe("3 clubs aren't on the map yet: listed under the map.");
  expect(old.translate("Koura")).toBe("Koura");
});

test("club and player names are not place names: no key of the places file is also an interface key", () => {
  const overlap = Object.keys(PLACES).filter((k) => k in (AR as Record<string, string>));
  expect(overlap).toEqual([]);
});
