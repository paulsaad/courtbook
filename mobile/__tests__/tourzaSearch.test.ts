jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { matchTowns } from "../lib/clubApplications";
const towns = [{ id: "1", name_en: "Tourza", name_ar: "طورزا", district: "bsharri" }, { id: "2", name_en: "Tourzaiya", name_ar: "طورزيا", district: "jbeil" }, { id: "3", name_en: "Bsharri", name_ar: "بشري", district: "bsharri" }] as never[];
const ids = (q: string) => (matchTowns(towns, q) as { id: string }[]).map((t) => t.id);
it("Tourza in English, Arabic, any case, part of the name", () => {
  expect(ids("tourza")).toContain("1"); expect(ids("TOUR")).toEqual(expect.arrayContaining(["1", "2"]));
  expect(ids("طورزا")).toContain("1"); expect(ids("طور")).toEqual(expect.arrayContaining(["1", "2"]));
  expect(ids("bsh")).toEqual(["3"]); expect(ids("xyz")).toEqual([]);
});
it("18 Dec: Arabic spelling variants find the same town", () => {
  expect(ids("طورزة")).toContain("1");          // taa marbuta for the final alef
  expect(ids("طُورزا")).toContain("1");          // a short vowel typed
  expect(ids("بشرى")).toEqual(["3"]);            // ى typed for ي: still Bsharri
  expect(ids("بشري")).toEqual(["3"]);
});
