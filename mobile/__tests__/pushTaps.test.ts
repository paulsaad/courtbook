/**
 * Notification taps (overnight review §6): navigation only, once per response, never replayed at the next launch,
 * malformed or foreign payloads open Home; no sensitive values in push code logs.
 */
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { __resetTaps, handleTap } from "../lib/push/taps";

const ME = "u-me";
const resp = (data: unknown, id = "notif-1", action = "expo.modules.notifications.actions.DEFAULT", date = 1_700_000_000) =>
  ({ notification: { request: { identifier: id, content: { data } }, date }, actionIdentifier: action });
const n = (o: Record<string, unknown> = {}) => ({ v: 1, t: "n", id: "n1", r: 1, k: "join_request", m: "00000000-0000-4000-8000-0000000000a1", p: ME, g: 1, ...o });

beforeEach(() => __resetTaps());

it("the listener and the cold-start API deliver the same response: one navigation; the stored response is cleared", () => {
  const nav = jest.fn(), clear = jest.fn();
  expect(handleTap(resp(n()), ME, nav, clear)).toEqual({ pathname: "/game/[id]", params: { id: "00000000-0000-4000-8000-0000000000a1", focus: "requests" } });
  expect(handleTap(resp(n()), ME, nav, clear)).toBeNull();
  expect(nav).toHaveBeenCalledTimes(1);
  expect(clear).toHaveBeenCalledTimes(2);
});

it("rapid repeated taps on the same notification: one navigation", () => {
  const nav = jest.fn();
  for (let i = 0; i < 5; i++) handleTap(resp(n()), ME, nav, () => {});
  expect(nav).toHaveBeenCalledTimes(1);
});

it("two different notifications: each navigates once", () => {
  const nav = jest.fn();
  handleTap(resp(n(), "a"), ME, nav, () => {});
  handleTap(resp(n({ k: "booking_confirmed", b: "00000000-0000-4000-8000-0000000000b1", m: null }), "b"), ME, nav, () => {});
  expect(nav.mock.calls.map((c) => c[0].pathname)).toEqual(["/game/[id]", "/booking/[id]"]);
});

it.each([
  ["malformed", { hello: "world" }], ["missing id", n({ id: undefined })], ["no recipient", n({ p: undefined })],
  ["another account's", n({ p: "u-other" })], ["a sync", { v: 1, t: "r", p: ME, g: 1, badge: 0, clear: [] }], ["another version", n({ v: 2 })],
])("%s payload: Home, nothing of it shown", (_l, data) => {
  const nav = jest.fn();
  handleTap(resp(data), ME, nav, () => {});
  expect(nav).toHaveBeenCalledWith({ pathname: "/" });
});

it("an old notification tapped after an account switch opens Home (the destination screens refuse foreign content too)", () => {
  const nav = jest.fn();
  handleTap(resp(n({ p: "u-previous" })), ME, nav, () => {});
  expect(nav).toHaveBeenCalledWith({ pathname: "/" });
});

it("a deleted game or booking: the tap only opens the screen, which shows its own 'not available' state", () => {
  const nav = jest.fn();
  handleTap(resp(n({ k: "booking_changed", b: "00000000-0000-4000-8000-00000000dead", m: null })), ME, nav, () => {});
  expect(nav).toHaveBeenCalledWith({ pathname: "/booking/[id]", params: { id: "00000000-0000-4000-8000-00000000dead" } });
});

describe("static: push code never acts and never logs", () => {
  const dir = join(__dirname, "..", "lib", "push");
  const files = readdirSync(dir).map((f) => [f, readFileSync(join(dir, f), "utf8")] as const);
  it("no console output, no crash breadcrumbs or reports from push code", () => {
    for (const [, s] of files) {
      expect(s).not.toMatch(/console\.(log|info|warn|error|debug)/);
      expect(s).not.toMatch(/Sentry|captureException|captureMessage|addBreadcrumb/);
    }
  });
  it("taps only navigate: the tap handler calls no server function and marks nothing", () => {
    const taps = files.find(([f]) => f === "taps.ts")![1];
    expect(taps).not.toMatch(/rpc\(|supabase|markRead|mark_|cancel_booking|hold_slot|book_at_desk|decide|payController|fetch\(/i);
  });
});

// WS5 / brief §6 (8 Dec): a "removed from a game" or "request declined" notice opens the game itself, which asks the
// server again (match_detail): a game the player may still see (open and joinable) is shown; otherwise the screen says
// "Game not available" with nothing of the game (games.test: not-visible) and offers Find a game. Never the game's
// requests or members; nothing is marked or changed by the tap.
it.each(["player_removed", "join_declined"])("%s: the game screen (re-checked by the server), never its requests view", (k) => {
  const nav = jest.fn();
  handleTap(resp(n({ k, m: "00000000-0000-4000-8000-0000000000a7", b: null })), ME, nav, () => {});
  expect(nav).toHaveBeenCalledWith({ pathname: "/game/[id]", params: { id: "00000000-0000-4000-8000-0000000000a7" } });
});
