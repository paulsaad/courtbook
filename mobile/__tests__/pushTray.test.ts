/** Tray clearing and the icon badge (0.8.0 plan §3.5, R1; should-fix 3). */
jest.mock("../lib/push/native", () => ({ nativePush: {} }));
import { __setTrayDeps, applyBadge, clearOtherAccounts, clearRead, resetTray } from "../lib/push/tray";

const ME = "u-me";
function tray(items: { id: string; data: Record<string, unknown> }[]) {
  const shown = [...items];
  const badges: number[] = [];
  __setTrayDeps({
    presented: async () => shown.map((s) => ({ identifier: s.id, data: s.data })),
    dismiss: async (id) => { const i = shown.findIndex((s) => s.id === id); if (i >= 0) shown.splice(i, 1); },
    dismissAll: async () => { shown.length = 0; },
    setBadge: async (n) => { badges.push(n); return true; },
  });
  return { shown, badges, ids: () => shown.map((s) => s.id) };
}
const notice = (id: string, r: number, p = ME) => ({ v: 1, t: "n", id, r, k: "player_left", m: "g1", p, g: 1 });
const chat = (m: string, s: number) => ({ v: 1, t: "c", m, s, p: ME, g: 1 });

afterEach(() => __setTrayDeps(null));

it("should-fix 3: X read while Y arrives (count 1 → 1): X leaves the tray, Y stays, whatever the count", async () => {
  const t = tray([{ id: "x", data: notice("X", 1) }, { id: "y", data: notice("Y", 1) }]);
  await clearRead([{ n: "X", r: 1 }]);
  expect(t.ids()).toEqual(["y"]);
});
it("the same for a chat read while another chat message arrives", async () => {
  const t = tray([{ id: "a", data: chat("g1", 10) }, { id: "b", data: chat("g2", 3) }]);
  await clearRead([{ c: "g1", s: 10 }]);
  expect(t.ids()).toEqual(["b"]);
});
it("R1: a clear for rev 1 keeps a delivered rev 2; a chat read through 9 keeps a delivery at 10", async () => {
  const t = tray([{ id: "x2", data: notice("X", 2) }, { id: "c10", data: chat("g1", 10) }]);
  await clearRead([{ n: "X", r: 1 }, { c: "g1", s: 9 }]);
  expect(t.ids()).toEqual(["x2", "c10"]);
});
it("a badge is applied only when its generation is newer; a stale sync still clears", async () => {
  const t = tray([{ id: "x", data: notice("X", 1) }]);
  expect(await applyBadge(3, 5)).toBe(true);
  expect(await applyBadge(9, 4)).toBe(false);          // older generation, late
  expect(await applyBadge(9, 5)).toBe(false);          // same generation
  expect(await applyBadge(2, 6)).toBe(true);
  expect(t.badges).toEqual([3, 2]);
  await clearRead([{ n: "X", r: 1 }]);                 // the clears of a stale-g sync are still applied
  expect(t.ids()).toEqual([]);
});
it("sign-out or switch: the tray emptied, badge 0, and the next account's generations start fresh", async () => {
  const t = tray([{ id: "x", data: notice("X", 1) }]);
  await applyBadge(4, 100);
  await resetTray();
  expect(t.ids()).toEqual([]);
  expect(t.badges).toEqual([4, 0]);
  expect(await applyBadge(1, 1)).toBe(true);           // the new account's generation 1 applies
});
it("delivered notifications of another account (a late push after a switch) are removed on return", async () => {
  const t = tray([{ id: "mine", data: notice("X", 1) }, { id: "theirs", data: notice("Z", 1, "u-other") }, { id: "junk", data: { hello: 1 } }]);
  await clearOtherAccounts(ME);
  expect(t.ids()).toEqual(["mine"]);
});
