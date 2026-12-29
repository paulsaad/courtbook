/** 27 Dec (Main M7 renders): a system dialog's message of several lines is translated line by line in Arabic. */
import type { Alert } from "react-native";
jest.mock("expo-secure-store", () => ({ getItem: (k: string) => (k === "matchslot.language.v1" ? "ar" : null), setItem: jest.fn(), getItemAsync: jest.fn(async () => null), setItemAsync: jest.fn(async () => {}), deleteItemAsync: jest.fn(async () => {}) }));
jest.mock("../lib/supabase", () => ({ supabase: {} }));
jest.mock("expo-updates", () => ({ channel: "staging", reloadAsync: jest.fn() }));
import { installAlertTranslation } from "../lib/i18n/alert";
import { priceChangeText, type Quote } from "../lib/quote";

it("the price-change question reaches Arabic line by line (no English left), blank lines kept", () => {
  const spy = jest.fn();
  const fake = { alert: spy as unknown as typeof Alert.alert };
  expect(installAlertTranslation(fake)).toBe(true);
  const now: Quote = { v: 1, court_id: "k", start_at: "2026-12-26T16:00:00Z", end_at: "2026-12-26T17:30:00Z", payment_mode: "at_desk", currency: "USD",
    court_price: 40, platform_fee: 0, online_amount: 0, at_club_amount: 40, total: 40 };
  for (const before of [{ court_price: 30, platform_fee: 0, payment_mode: "at_desk" }, { court_price: 40, platform_fee: 1, payment_mode: "fee_online" }, { court_price: 40, platform_fee: 0, payment_mode: "at_desk" }]) {
    spy.mockClear();
    const t = priceChangeText(before, now, 90);
    fake.alert(t.title, t.message, [{ text: "Not now" }, { text: t.accept }]);
    const [title, message, buttons] = spy.mock.calls[0];
    expect(message.split("\n").length).toBe(t.message.split("\n").length);
    for (const s of [title, message, ...buttons.map((b: { text: string }) => b.text)]) expect(s).not.toMatch(/[A-Za-z]{2,}/);
  }
});
