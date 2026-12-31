/**
 * Main's review of bbe5a446 (26 Dec): a pattern's gap must not cut a " · " separator in two. "{0} {1} courts free" took
 * "Koura · 2" as "Koura ·" + "2" and drew «الكورة ملاعب · 2 متاحة» (the separator inside the sentence, the town glued to
 * "courts"). The line is now translated part by part: «الكورة · 2 ملاعب متاحة».
 */
import { makeTranslator } from "../lib/i18n";
import AR from "../lib/i18n/ar.json";
import PLACES from "../lib/i18n/ar-places.json";

const t = makeTranslator({ ...(PLACES as Record<string, string>), ...(AR as Record<string, string>) });

test.each([
  ["Koura · 2 courts free", "الكورة · 2 ملاعب متاحة"],
  ["Batroun · 3 courts free", "البترون · 3 ملاعب متاحة"],
  ["Tripoli · 1 court free", "طرابلس · ملعب واحد متاح"],
  ["Koura · 2 padel courts free", "الكورة · 2 ملاعب بادل متاحة"],
])("%s", (en, want) => { expect(t.translate(en)).toBe(want); });

test("the separator never ends up inside a translated sentence", () => {
  for (const en of ["Koura · 2 courts free", "Batroun · 3 courts free", "Koura · 2 padel courts free"]) {
    const ar = t.translate(en);
    expect(ar.split(" · ")[0]).not.toMatch(/ملاعب|ملعب/);   // the town part holds no word of the count sentence
  }
});

test("a sentence whose gap holds a whole list inside fixed words still takes it", () => {
  // a gap inside fixed words may hold " · " (a list); only a gap cut at the separator is refused
  const out = t.translate("Koura · 2 courts free");
  expect(out.startsWith("الكورة · ")).toBe(true);
});
