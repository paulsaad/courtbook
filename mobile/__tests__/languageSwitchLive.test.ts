/**
 * Paul 23 Dec: switching language keeps the person signed in. The live switch touches only the language key in secure
 * storage (the sign-in session is stored under its own keys, lib/secureStorage) and restarts the JavaScript (the
 * direction change restarts with expo-updates' reload, which keeps storage). Nothing signs out.
 */
const mockStore = new Map<string, string>([["sb-staging-auth-token", "session"]]);
const mockSetItem = jest.fn((k: string, v: string) => void mockStore.set(k, v));
const mockDelete = jest.fn();
const mockReload = jest.fn(async () => {});
jest.mock("expo-secure-store", () => ({
  setItem: (k: string, v: string) => mockSetItem(k, v),
  getItem: (k: string) => mockStore.get(k) ?? null,
  deleteItemAsync: (...a: unknown[]) => mockDelete(...a),
  setItemAsync: jest.fn(), getItemAsync: jest.fn(),
}));
jest.mock("expo-updates", () => ({ reloadAsync: () => mockReload() }));
const mockSettle = jest.fn((rtl: boolean) => ({ draw: false, restarting: mockReload().then(() => void rtl) }));
jest.mock("../lib/direction", () => ({ settleDirection: (rtl: boolean) => mockSettle(rtl) }));

import { LANGUAGE_KEY } from "../lib/i18n";
import { switchLanguage } from "../lib/i18n/switch";

it("English → Arabic: only the language key is written, the session is still there, one reload, no sign-out", async () => {
  expect(await switchLanguage("ar")).toBe("restarting");
  expect(mockSetItem.mock.calls).toEqual([[LANGUAGE_KEY, "ar"]]);
  expect(mockStore.get("sb-staging-auth-token")).toBe("session");
  expect(mockDelete).not.toHaveBeenCalled();
  expect(mockSettle.mock.calls).toEqual([[true]]);   // right to left, and settleDirection restarts (with expo-updates' reload)
  expect(mockReload).toHaveBeenCalledTimes(1);
});
