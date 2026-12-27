/** A11: with the interface in Arabic, every label uses the admin's Arabic name (no app translation entry). */
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => (k === "matchslot.language.v1" ? "ar" : null), setItem: jest.fn(), getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }));
jest.mock("expo-updates", () => ({ channel: "staging", reloadAsync: jest.fn() }));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { buildCatalogue } from "../lib/sports";
import { displaySportName, rememberCatalogue } from "../lib/sportNames";
import { isArabic } from "../lib/i18n";
it("Arabic interface: catalogue Arabic names everywhere; English only when the admin left it blank", () => {
  expect(isArabic).toBe(true);
  rememberCatalogue(buildCatalogue([{ code: "yoga", name_en: "Yoga", name_ar: "اليوغا", active: true }, { code: "archery", name_en: "Archery", name_ar: null, active: true }]));
  expect(displaySportName("yoga")).toBe("اليوغا");
  expect(displaySportName("archery")).toBe("Archery");
});
