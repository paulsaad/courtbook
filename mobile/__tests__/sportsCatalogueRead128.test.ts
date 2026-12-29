/** Paul A11: capability columns read when the database has them; an older database answers 42703 → base columns. */
const mockCalls: string[] = [];
let mockMissing = true;
jest.mock("../lib/supabase", () => ({ supabase: { from: () => ({ select: (cols: string) => ({ order: async () => {
  mockCalls.push(cols);
  if (cols.includes("facility") && mockMissing) return { data: null, error: { code: "42703", message: "column sports.facility does not exist" } };
  return { data: [{ code: "yoga", name_en: "Yoga", name_ar: "اليوغا", active: true, ...(cols.includes("facility") ? { facility: null, has_games: false, has_lessons: true, has_levels: false } : {}) }], error: null };
} }) }) } }));
import { QueryClient } from "@tanstack/react-query";
import { CAPABILITY_COLUMNS, SPORT_COLUMNS } from "../lib/sports";
import { usesCourts } from "../lib/sportNames";
async function read() {
  const { useCatalogue } = jest.requireActual("../lib/sports");
  void useCatalogue;
  const qc = new QueryClient();
  const mod = jest.requireActual("../lib/sports") as { __catalogueQueryFn?: () => Promise<unknown> };
  return { qc, mod };
}
it("columns: named, no admin fields", () => {
  expect(SPORT_COLUMNS).toBe("code, name_en, name_ar, active");
  expect(CAPABILITY_COLUMNS).toBe("code, name_en, name_ar, active, icon, facility, has_games, has_lessons, has_levels");
  void read;
});
it("older database: falls back to the base columns; newer: capabilities apply", async () => {
  const { catalogueQueryFn } = jest.requireActual("../lib/sports") as { catalogueQueryFn: () => Promise<{ choices: unknown[] }> };
  mockCalls.length = 0; mockMissing = true;
  const old = await catalogueQueryFn();
  expect(mockCalls).toEqual([CAPABILITY_COLUMNS, SPORT_COLUMNS]);
  expect(old.choices).toHaveLength(1);
  expect(usesCourts("yoga")).toBe(true);
  mockCalls.length = 0;
  await catalogueQueryFn();   // the same run: the base list straight away, no doubled request (A20)
  expect(mockCalls).toEqual([SPORT_COLUMNS]);
  (jest.requireActual("../lib/sports") as { __resetCatalogueColumns: () => void }).__resetCatalogueColumns();   // a new run
  mockCalls.length = 0; mockMissing = false;
  await catalogueQueryFn();
  expect(mockCalls).toEqual([CAPABILITY_COLUMNS]);
  expect(usesCourts("yoga")).toBe(false);
});
