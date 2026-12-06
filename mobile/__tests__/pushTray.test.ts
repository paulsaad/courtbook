/**
 * Tray clearing and the icon badge (0.8.0 plan §3.5, R1; should-fix 3), and the overnight review of 6 Dec
 * (ChatGPT §5): ordered native writes, failed writes, account-scoped generations, reset races, restarts.
 */
jest.mock("../lib/push/native", () => ({ nativePush: {} }));
import { __setTrayDeps, applyBadge, clearOtherAccounts, clearRead, resetTray, setAccount, setBadgeFromCounts, trayAccount, trayConditions, WRITE_CAP_MS } from "../lib/push/tray";

const A = "u-a", B = "u-b";
const flush = async () => { for (let i = 0; i < 40; i++) await Promise.resolve(); };
type Pending = { n: number; finish: (ok?: boolean | Error) => void };
function tray(items: { id: string; data: Record<string, unknown> }[] = [], { manual = false } = {}) {
  const shown = [...items];
  const badge: number[] = [];            // what the phone shows, in the order writes COMPLETE
  const pending: Pending[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const saved = new Map<string, number>();
  __setTrayDeps({
    presented: async () => shown.map((s) => ({ identifier: s.id, data: s.data })),
    dismiss: async (id) => { const i = shown.findIndex((s) => s.id === id); if (i >= 0) shown.splice(i, 1); },
    dismissAll: async () => { shown.length = 0; },
    setBadge: (n) => manual
      ? new Promise<boolean>((res, rej) => { pending.push({ n, finish: (ok = true) => { if (ok instanceof Error) return rej(ok); if (ok) badge.push(n); res(ok); } }); })
      : (badge.push(n), Promise.resolve(true)),
    loadG: async (acc) => saved.get(acc) ?? null,
    saveG: async (acc, g) => { saved.set(acc, g); },
    setTimer: (fn, ms) => { timers.push({ fn, ms }); return timers.length; },
    clearTimer: () => {},
  });
  return { shown, badge, pending, timers, saved, ids: () => shown.map((s) => s.id) };
}
const notice = (id: string, r: number, p = A) => ({ v: 1, t: "n", id, r, k: "player_left", m: "g1", p, g: 1 });
const chat = (m: string, s: number, p = A) => ({ v: 1, t: "c", m, s, p, g: 1 });

afterEach(() => __setTrayDeps(null));

describe("§5.1 native writes in order; failed writes do not block", () => {
  it("generation 10's slow write can never land after generation 11's (before the fix: the phone showed 10's number)", async () => {
    const t = tray([], { manual: true }); setAccount(A); await flush();
    const w5 = applyBadge(4, 9, A); await flush();        // a write in progress (slow)
    const w10 = applyBadge(5, 10, A), w11 = applyBadge(6, 11, A);
    await flush();
    expect(t.pending.map((p) => p.n)).toEqual([4]);       // 10 and 11 wait for 9 to settle: never in parallel
    t.pending[0].finish(); await flush();
    expect(t.pending.map((p) => p.n)).toEqual([4, 6]);    // 10 was overtaken by 11 while queued: not written at all
    t.pending[1].finish(); await w5;
    expect(await w10).toBe(false); expect(await w11).toBe(true);
    expect(t.badge).toEqual([4, 6]);                      // the last number on the phone is the newest generation's
  });
  it("an older generation queued behind a newer one is dropped, not written", async () => {
    const t = tray([], { manual: true }); setAccount(A); await flush();
    const w11 = applyBadge(6, 11, A);
    expect(await applyBadge(5, 10, A)).toBe(false);
    await flush(); t.pending[0].finish(); await w11;
    expect(t.badge).toEqual([6]);
  });
  it.each([["false", false], ["an error", new Error("native")]])("a write that returns %s leaves the same generation free to be applied again", async (_l, outcome) => {
    const t = tray([], { manual: true }); setAccount(A); await flush();
    const first = applyBadge(3, 7, A); await flush();
    t.pending[0].finish(outcome as boolean | Error);
    expect(await first).toBe(false);
    const again = applyBadge(3, 7, A); await flush();
    t.pending[1].finish(); expect(await again).toBe(true);
    expect(t.badge).toEqual([3]);
    expect(trayConditions.writeFailed).toBe(1);
  });
  it("a write that never settles: the queue moves on after the cap, and the case is recorded", async () => {
    const t = tray([], { manual: true }); setAccount(A); await flush();
    void applyBadge(3, 7, A); await flush();
    const next = applyBadge(4, 8, A); await flush();
    expect(t.pending).toHaveLength(1);
    t.timers.filter((x) => x.ms === WRITE_CAP_MS).forEach((x) => x.fn()); await flush();
    expect(t.pending.map((p) => p.n)).toEqual([3, 4]);
    t.pending[1].finish(); expect(await next).toBe(true);
    expect(trayConditions.writeTimedOut).toBe(1);
  });
});

describe("§5.2 generations belong to one account", () => {
  it("A at 500, A signs out, B signs in at 3, A's delayed 501 arrives: ignored; B's badge stays", async () => {
    const t = tray(); setAccount(A); await flush();
    await applyBadge(9, 500, A);
    await resetTray(B); await flush();
    expect(await applyBadge(1, 3, B)).toBe(true);
    expect(await applyBadge(9, 501, A)).toBe(false);       // before the fix: applied, B's phone showed A's 9
    expect(t.badge.at(-1)).toBe(1);
  });
  it("a sync for the account not signed in is ignored; nobody signed in: nothing applied", async () => {
    const t = tray(); setAccount(null);
    expect(await applyBadge(4, 1, A)).toBe(false);
    setAccount(B); await flush();
    expect(await applyBadge(4, 1, A)).toBe(false);
    expect(t.badge).toEqual([]);
  });
  it("counts-based badge (app in front) only for the current account", async () => {
    const t = tray(); setAccount(B); await flush();
    expect(await setBadgeFromCounts(2, A)).toBe(false);
    expect(await setBadgeFromCounts(2, B)).toBe(true);
    expect(t.badge).toEqual([2]);
  });
  it("after a restart the last written generation is remembered: an old sync cannot overwrite a newer number", async () => {
    const t = tray(); setAccount(A); await flush();
    await applyBadge(7, 40, A);
    const saved = new Map(t.saved);
    __setTrayDeps({ presented: async () => [], dismiss: async () => {}, dismissAll: async () => {}, setBadge: async (n) => { t.badge.push(n); return true; },
      loadG: async (acc) => saved.get(acc) ?? null, saveG: async () => {} });
    setAccount(A); await flush();                          // the app restarted: in-memory state lost
    expect(await applyBadge(3, 39, A)).toBe(false);
    expect(await applyBadge(5, 41, A)).toBe(true);
  });
});

describe("§5.3 reset races", () => {
  it("A's reset begins, B signs in and B's badge is applied: the reset finishes FIRST; the final badge is B's", async () => {
    const t = tray([{ id: "a1", data: notice("X", 1, A) }], { manual: true }); setAccount(A); await flush();
    const reset = resetTray(B);
    const bBadge = applyBadge(2, 1, B);
    await flush();
    t.pending[0].finish(); await reset;                    // the reset's badge 0
    await flush();
    t.pending[1].finish(); await bBadge;
    expect(t.badge).toEqual([0, 2]);
    expect(trayAccount()).toBe(B);
  });
  it("a clear started for A while A was signed in removes nothing of B's", async () => {
    const t = tray([{ id: "b1", data: notice("X", 1, B) }]);
    setAccount(B); await flush();
    expect(await clearRead([{ n: "X", r: 1 }], A)).toBe(0);
    expect(t.ids()).toEqual(["b1"]);
  });
});

describe("§5.4 clearing independent of the count, by version", () => {
  it("one unread, read on a second device while another arrives (count 1 → 1): the sync removes the old one only", async () => {
    const t = tray([{ id: "x", data: notice("X", 1) }, { id: "y", data: notice("Y", 1) }]); setAccount(A); await flush();
    await applyBadge(1, 5, A);
    await applyBadge(1, 6, A);                             // the aggregate stays 1
    await clearRead([{ n: "X", r: 1 }], A);
    expect(t.ids()).toEqual(["y"]);
  });
  it("notice rev 1 read while rev 2 is delivered: rev 2 stays", async () => {
    const t = tray([{ id: "x2", data: notice("X", 2) }]); setAccount(A); await flush();
    await clearRead([{ n: "X", r: 1 }], A);
    expect(t.ids()).toEqual(["x2"]);
  });
  it("chat read through 20 while 21 arrives: 21 stays; 20 goes", async () => {
    const t = tray([{ id: "c20", data: chat("g1", 20) }, { id: "c21", data: chat("g1", 21) }]); setAccount(A); await flush();
    await clearRead([{ c: "g1", s: 20 }], A);
    expect(t.ids()).toEqual(["c21"]);
  });
  it("a delayed clear for an older revision removes nothing newer", async () => {
    const t = tray([{ id: "x3", data: notice("X", 3) }]); setAccount(A); await flush();
    await clearRead([{ n: "X", r: 2 }], A);
    expect(t.ids()).toEqual(["x3"]);
  });
  it("a stale-generation sync still clears what it lists (its badge is ignored)", async () => {
    const t = tray([{ id: "x", data: notice("X", 1) }]); setAccount(A); await flush();
    await applyBadge(2, 10, A);
    expect(await applyBadge(9, 4, A)).toBe(false);
    await clearRead([{ n: "X", r: 1 }], A);
    expect(t.ids()).toEqual([]);
    expect(t.badge).toEqual([2]);
  });
  it("a notification delivered AFTER its clear stays until the next clear covering it (application limit: the OS shows it)", async () => {
    const t = tray([]); setAccount(A); await flush();
    await clearRead([{ n: "X", r: 1 }], A);
    t.shown.push({ id: "late", data: notice("X", 1) });
    expect(t.ids()).toEqual(["late"]);
    await clearRead([{ n: "X", r: 1 }], A);                // the app's next comparison (opening, next mark or sync)
    expect(t.ids()).toEqual([]);
  });
  it("other accounts' notifications are removed on return; this account's stay", async () => {
    const t = tray([{ id: "mine", data: notice("X", 1, A) }, { id: "theirs", data: notice("Z", 1, B) }, { id: "junk", data: { hello: 1 } }]);
    setAccount(A); await flush();
    await clearOtherAccounts();
    expect(t.ids()).toEqual(["mine"]);
  });
  it("sign-out: the tray emptied and badge 0; nobody's badge applies until the next sign-in", async () => {
    const t = tray([{ id: "x", data: notice("X", 1) }]); setAccount(A); await flush();
    await applyBadge(4, 100, A);
    await resetTray(null);
    expect(t.ids()).toEqual([]);
    expect(t.badge).toEqual([4, 0]);
    expect(await applyBadge(1, 101, A)).toBe(false);
  });
});
