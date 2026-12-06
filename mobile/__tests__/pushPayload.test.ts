/** Push payloads, tap routing and foreground rules (0.8.0 plan §3.1, §3.3, O7; CONTRACT-080 §5). */
import { CLEAR_MAX, parsePush, pushKey, pushTarget } from "../lib/push/payload";
import { showInForeground } from "../lib/push/foreground";

const ME = "u-me";
const n = (o: Record<string, unknown> = {}) => ({ v: 1, t: "n", id: "n1", r: 2, k: "join_request", m: "g1", p: ME, g: 7, ...o });
const c = (o: Record<string, unknown> = {}) => ({ v: 1, t: "c", m: "g1", s: 41, p: ME, g: 8, ...o });

describe("parsePush: exact shapes only", () => {
  it("notice, chat and sync", () => {
    expect(parsePush(n())).toEqual({ t: "n", id: "n1", r: 2, k: "join_request", b: null, m: "g1", p: ME, g: 7 });
    expect(parsePush(c())).toEqual({ t: "c", m: "g1", s: 41, p: ME, g: 8 });
    expect(parsePush({ v: 1, t: "r", p: ME, g: 9, badge: 3, clear: [{ n: "n1", r: 2 }, { c: "g1", s: 41 }] }))
      .toEqual({ t: "r", p: ME, g: 9, badge: 3, clear: [{ n: "n1", r: 2 }, { c: "g1", s: 41 }] });
  });
  it("Android data as strings (numbers and the clear list as JSON) is read the same", () => {
    expect(parsePush({ v: "1", t: "n", id: "n1", r: "2", k: "booking_confirmed", b: "b1", p: ME, g: "7" })).toMatchObject({ r: 2, g: 7, b: "b1" });
    expect(parsePush({ v: "1", t: "r", p: ME, g: "9", badge: "0", clear: JSON.stringify([{ n: "n1", r: 2 }]) })).toMatchObject({ badge: 0, clear: [{ n: "n1", r: 2 }] });
  });
  it.each([
    ["another version", n({ v: 2 })], ["no recipient", n({ p: undefined })], ["no generation", n({ g: undefined })],
    ["a negative rev", n({ r: -1 })], ["text in a field", n({ r: "two" })], ["an unknown type", n({ t: "x" })],
    ["a malformed clear item", { v: 1, t: "r", p: ME, g: 1, badge: 0, clear: [{ n: "n1" }] }],
    ["too many clear items", { v: 1, t: "r", p: ME, g: 1, badge: 0, clear: Array.from({ length: CLEAR_MAX + 1 }, (_, i) => ({ n: `n${i}`, r: 1 })) }],
    ["not an object", "hello"], ["null", null],
  ])("ignored: %s", (_l, raw) => { expect(parsePush(raw)).toBeNull(); });
  it("the replace/clear key: n:<id> or c:<match>", () => {
    expect(pushKey(parsePush(n()) as never)).toBe("n:n1");
    expect(pushKey(parsePush(c()) as never)).toBe("c:g1");
  });
});

describe("tap routing (navigation only)", () => {
  it.each([
    ["a join request → the game with its requests", n(), { pathname: "/game/[id]", params: { id: "g1", focus: "requests" } }],
    ["a game update → the game", n({ k: "player_left" }), { pathname: "/game/[id]", params: { id: "g1" } }],
    ["a booking confirmation → the booking (a game's court booking too)", n({ k: "booking_confirmed", b: "b1", m: "g1" }), { pathname: "/booking/[id]", params: { id: "b1" } }],
    ["a platform cancellation → Bookings", n({ k: "booking_cancelled_platform", b: null, m: null }), { pathname: "/bookings" }],
    ["chat → the chat", c(), { pathname: "/chat/[id]", params: { id: "g1" } }],
    ["an unknown kind without a target → the Bell", n({ k: "new_kind", m: null }), { pathname: "/activity" }],
  ])("%s", (_l, raw, target) => { expect(pushTarget(parsePush(raw), ME)).toEqual(target); });
  it("another account's payload, or nobody signed in → Home, showing nothing of it (O7)", () => {
    expect(pushTarget(parsePush(n({ p: "u-other" })), ME)).toEqual({ pathname: "/" });
    expect(pushTarget(parsePush(n()), null)).toEqual({ pathname: "/" });
    expect(pushTarget(null, ME)).toEqual({ pathname: "/" });
  });
});

describe("foreground", () => {
  const off = { chat: null, game: null };
  it("a banner normally", () => { expect(showInForeground(parsePush(n({ k: "player_left" })), ME, off)).toBe(true); });
  it("no banner for the chat on screen, or for a join request of the game on screen", () => {
    expect(showInForeground(parsePush(c()), ME, { chat: "g1", game: null })).toBe(false);
    expect(showInForeground(parsePush(c()), ME, { chat: "g2", game: null })).toBe(true);
    expect(showInForeground(parsePush(n()), ME, { chat: null, game: "g1" })).toBe(false);
    expect(showInForeground(parsePush(n({ k: "player_left" })), ME, { chat: null, game: "g1" })).toBe(true);
  });
  it("another account's push is dropped; a sync is never shown", () => {
    expect(showInForeground(parsePush(n({ p: "u-other" })), ME, off)).toBe(false);
    expect(showInForeground(parsePush({ v: 1, t: "r", p: ME, g: 1, badge: 0, clear: [] }), ME, off)).toBe(false);
    expect(showInForeground(parsePush(n()), null, off)).toBe(false);
  });
});
