/**
 * Notification destinations (E17, 7 Dec): every notice kind the server writes (0124 push_category + the in-app kinds),
 * through the Bell (noticeTarget) and through a push tap (pushTarget), with and without a game or booking id. This
 * table is the specification; docs/native/NOTIFICATIONS.md explains each row. Authorization is the destination
 * screen's job (it re-reads with RLS); a destination here never grants access.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { noticeTarget } from "../lib/activity";
import { parsePush, pushTarget } from "../lib/push/payload";

const G = "11111111-1111-4111-8111-111111111111", B = "22222222-2222-4222-8222-222222222222", ME = "me";
const KINDS = ["booking_cancelled", "booking_cancelled_platform", "booking_changed", "booking_confirmed", "booking_moved", "booking_unlinked",
  "court_lost", "court_resolved", "join_accepted", "join_declined", "join_request", "match_cancelled", "match_full_waiting",
  "match_message", "photo_approved", "photo_declined", "player_joined", "player_left", "player_removed"];
const bell = (k: string, m: string | null, b: string | null) => { const t = noticeTarget({ kind: k, match_id: m, booking_id: b }); return t ? `${t.pathname}${"id" in t.params ? ` ${t.params.id === G ? "G" : "B"}` : ""}` : "none"; };
const push = (k: string, m: string | null, b: string | null) => { const t = pushTarget(parsePush({ v: 1, t: "n", id: "n1", r: 1, k, b, m, p: ME, g: 1 }), ME); const q = (t.params ?? {}) as { id?: string; focus?: string }; return `${t.pathname}${t.params ? ` ${q.id === G ? "G" : "B"}${q.focus ? " requests" : ""}` : ""}`; };

test("the Bell's destination for every kind (game id / booking id / both / none)", () => {
  const table = Object.fromEntries(KINDS.map((k) => [k, [bell(k, G, null), bell(k, null, B), bell(k, G, B), bell(k, null, null)]]));
  expect(table).toMatchSnapshot();
});
test("a push tap's destination for every kind (game id / booking id / both / none)", () => {
  const table = Object.fromEntries(KINDS.map((k) => [k, [push(k, G, null), push(k, null, B), push(k, G, B), push(k, null, null)]]));
  expect(table).toMatchSnapshot();
});
test("chat: the Bell and a push both open that game's chat", () => {
  expect(bell("match_message", G, null)).toBe("/chat/[id] G");
  expect(pushTarget(parsePush({ v: 1, t: "c", m: G, s: 5, p: ME, g: 1 }), ME)).toEqual({ pathname: "/chat/[id]", params: { id: G } });
});
test("unknown kind: a game notice opens the game; with nothing to open, the Bell row is not a link and a push opens the Bell", () => {
  expect(bell("some_future_kind", G, null)).toBe("/game/[id] G");
  expect(bell("some_future_kind", null, null)).toBe("none");
  expect(push("some_future_kind", null, null)).toBe("/activity");
});
test("malformed, wrong account, signed out: Home, nothing of the payload shown", () => {
  for (const raw of [null, {}, { v: 2, t: "c", m: G, s: 1, p: ME, g: 1 }, { v: 1, t: "c", m: "", s: 1, p: ME, g: 1 }, { v: 1, t: "c", m: G, s: -1, p: ME, g: 1 },
    { v: 1, t: "n", id: "x", r: 1, k: "join_request", m: { evil: 1 }, p: ME, g: 1 }, { v: 1, t: "c", m: "00000000-0000-4000-8000-0000000000ff".repeat(65), s: 1, p: ME, g: 1 }])
    expect(pushTarget(parsePush(raw), ME)).toEqual({ pathname: "/" });
  expect(pushTarget(parsePush({ v: 1, t: "c", m: G, s: 1, p: "someone-else", g: 1 }), ME)).toEqual({ pathname: "/" });
  expect(pushTarget(parsePush({ v: 1, t: "c", m: G, s: 1, p: ME, g: 1 }), null)).toEqual({ pathname: "/" });
});

describe("P1 (Paul, 7 Dec): booking notices open the booking from the Bell AND from a push; game notices open the game", () => {
  const G = "33333333-3333-4333-8333-333333333333", B = "44444444-4444-4444-8444-444444444444";
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { noticeTarget } = require("../lib/activity");
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { pushTarget } = require("../lib/push/payload");
  const push = (k: string, ids: { m?: string; b?: string }) => pushTarget({ t: "n", id: "n1", p: "me", k, ...ids }, "me");
  it.each(["booking_confirmed", "booking_changed", "booking_cancelled"])("%s of a game's booking: the booking, from both", (k) => {
    expect(noticeTarget({ kind: k, match_id: G, booking_id: B })).toMatchObject({ pathname: "/booking/[id]", params: { id: B } });
    expect(push(k, { m: G, b: B })).toEqual({ pathname: "/booking/[id]", params: { id: B } });
  });
  it.each(["booking_confirmed", "booking_changed", "booking_cancelled"])("%s without its booking id (before 0115): Bookings from both, never the game", (k) => {
    expect(noticeTarget({ kind: k, match_id: G })).toMatchObject({ pathname: "/bookings" });
    expect(push(k, { m: G })).toEqual({ pathname: "/bookings" });
  });
  it.each(["join_request", "join_accepted", "match_cancelled", "court_lost", "match_full_waiting"])("%s (a game notice, even carrying a booking id): the game, from both", (k) => {
    expect(noticeTarget({ kind: k, match_id: G, booking_id: B })).toMatchObject({ pathname: "/game/[id]", params: { id: G } });
    expect(push(k, { m: G, b: B })).toMatchObject({ pathname: "/game/[id]", params: { id: G } });
  });
});
