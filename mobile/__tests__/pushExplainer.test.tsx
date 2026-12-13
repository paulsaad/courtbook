/**
 * 13 Dec (Paul): one card explains notifications and the icon number before the system question, at the booking and
 * game moments. Push OFF (0.9.0 as built): never shown, nothing asked.
 */
const mockN = { permission: "undetermined" as "undetermined" | "granted" | "denied", asked: 0, available: true };
jest.mock("../lib/push/native", () => ({ nativePush: { available: () => mockN.available, permission: async () => mockN.permission, ask: async () => { mockN.asked++; return "denied"; } } }));
let mockOn = true;
jest.mock("../lib/push/switch", () => ({ pushOn: () => mockOn }));
jest.mock("../lib/push/PushRoot", () => ({ registerNow: jest.fn(async () => {}) }));
const mockKv = new Map<string, string>();
jest.mock("expo-secure-store", () => ({ getItemAsync: async (k: string) => mockKv.get(k) ?? null, setItemAsync: async (k: string, v: string) => { mockKv.set(k, v); } }));
import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { PushExplainer } from "../components/PushExplainer";
import { PUSH_EXPLAIN_BODY, PUSH_EXPLAIN_TITLE } from "../lib/push/prompt";

beforeEach(() => { mockN.permission = "undetermined"; mockN.asked = 0; mockN.available = true; mockOn = true; mockKv.clear(); });
const show = async (when = true) => { const r = await render(<PushExplainer when={when} />); await act(async () => {}); return r; };

it("E1 push ON, phone not answered, at the moment: the card, with the title and the icon sentence", async () => {
  await show();
  expect(screen.getByText(PUSH_EXPLAIN_TITLE)).toBeTruthy();
  expect(screen.getByText(PUSH_EXPLAIN_BODY)).toBeTruthy();
  expect(PUSH_EXPLAIN_BODY).toContain("a number on the MatchSlot icon");
  expect(mockN.asked).toBe(0);                                   // nothing asked before a tap
});
it("E2 Turn on notifications: the system question once, and the card goes", async () => {
  await show();
  await act(async () => { fireEvent.press(screen.getByText("Turn on notifications")); });
  expect(mockN.asked).toBe(1);
  expect(screen.queryByTestId("push-explainer")).toBeNull();
});
it("E3 Not now: nothing asked, the card goes and does not come back on this phone", async () => {
  const r = await show();
  await act(async () => { fireEvent.press(screen.getByText("Not now")); });
  expect(mockN.asked).toBe(0);
  expect(screen.queryByTestId("push-explainer")).toBeNull();
  await r.unmount(); await show();
  expect(screen.queryByTestId("push-explainer")).toBeNull();
});
it.each([
  ["push OFF (0.9.0 as built)", () => { mockOn = false; }],
  ["the phone already answered (granted)", () => { mockN.permission = "granted"; }],
  ["the phone already answered (denied)", () => { mockN.permission = "denied"; }],
  ["no native push on this device", () => { mockN.available = false; }],
])("E4 %s: no card, nothing asked", async (_n, set) => {
  set(); await show();
  expect(screen.queryByTestId("push-explainer")).toBeNull();
  expect(mockN.asked).toBe(0);
});
it("E5 not at a meaningful moment (when=false): no card", async () => {
  await show(false);
  expect(screen.queryByTestId("push-explainer")).toBeNull();
});
