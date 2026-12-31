// The website's read rules (0.8.0 plan §2.2–§2.4, R1–R3), engine level, with fake timers.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SeenTracker, type SendResult } from "./tracker";
import type { SeenItem } from "./readRules";

const A1 = { id: "a", rev: 1 }, A2 = { id: "a", rev: 2 }, B1 = { id: "b", rev: 1 }, C1 = { id: "c", rev: 1 };

function setup(opts: { user?: () => Promise<string | null>; answers?: (SendResult | Error)[] } = {}) {
  const sent: { items: SeenItem[]; via: string }[] = [];
  const marked: SeenItem[][] = [];
  const answers = [...(opts.answers ?? [])];
  const t = new SeenTracker({
    userId: "u1",
    readVia: "web-game",
    currentUser: opts.user ?? (async () => "u1"),
    send: async (items, via) => {
      sent.push({ items, via });
      const a = answers.shift() ?? { ok: true, stale: [] };
      if (a instanceof Error) throw a;
      return a;
    },
    onMarked: (i) => marked.push(i),
  });
  return { t, sent, marked };
}
const tick = async (ms: number) => { await vi.advanceTimersByTimeAsync(ms); };

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("seen: only what was on screen for 1 s, page active", () => {
  it("a zone that never becomes visible is never marked (the row below the fold)", async () => {
    const { t, sent } = setup();
    t.setActive(true);
    t.setZone("request:x", [A1]);
    await tick(10_000);
    expect(sent).toEqual([]);
  });

  it("visible for 1 s: exactly that (id, rev) is sent, with its read_via; 999 ms is not enough", async () => {
    const { t, sent, marked } = setup();
    t.setActive(true);
    t.setZone("players", [A1]);
    t.setVisible("players", true);
    await tick(999);
    expect(sent).toEqual([]);
    await tick(1);
    expect(sent).toEqual([{ items: [A1], via: "web-game" }]);
    expect(marked).toEqual([[A1]]);
    await tick(60_000);
    expect(sent).toHaveLength(1);   // never sent again
  });

  it("scrolling away before 1 s cancels; coming back starts from zero", async () => {
    const { t, sent } = setup();
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(800);
    t.setVisible("z", false);
    expect(t.timing()).toEqual([]);
    await tick(5000);
    t.setVisible("z", true);
    await tick(800);
    expect(sent).toEqual([]);
    await tick(200);
    expect(sent).toHaveLength(1);
  });

  it("a hidden page or a blur cancels the timer at once; nothing is timed while inactive", async () => {
    const { t, sent } = setup();
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(900);
    t.setActive(false);
    expect(t.timing()).toEqual([]);
    await tick(10_000);
    expect(sent).toEqual([]);
    t.setActive(true);
    await tick(1000);
    expect(sent).toHaveLength(1);
  });

  it("never active (a background tab opened with the game in view): nothing is marked", async () => {
    const { t, sent } = setup();
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(60_000);
    expect(sent).toEqual([]);
  });
});

describe("R1: an older version never clears a newer one", () => {
  it("refreshed to rev 2 while its timer runs: rev 1 is never sent; rev 2 needs its own full second", async () => {
    const { t, sent } = setup();
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(700);
    t.setZone("z", [A2]);
    await tick(700);
    expect(sent).toEqual([]);
    await tick(300);
    expect(sent).toEqual([{ items: [A2], via: "web-game" }]);
  });

  it("the server reports the shown version stale: it is not reported as marked and is not retried", async () => {
    const { t, sent, marked } = setup({ answers: [{ ok: true, stale: ["a"] }] });
    t.setActive(true);
    t.setZone("z", [A1, B1]);
    t.setVisible("z", true);
    await tick(1000);
    expect(sent).toHaveLength(1);
    expect(marked).toEqual([[B1]]);
    await tick(60_000);
    expect(sent).toHaveLength(1);
  });

  it("a newer version arriving during the call is not included; it is timed and sent on its own", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => { release = r; });
    const sent: SeenItem[][] = [];
    const t = new SeenTracker({ userId: "u1", readVia: "web-bell", currentUser: async () => "u1",
      send: async (items) => { sent.push(items); if (sent.length === 1) await gate; return { ok: true, stale: [] }; } });
    t.setActive(true);
    t.setZone("row-a", [A1]);
    t.setVisible("row-a", true);
    await tick(1000);
    t.setZone("row-a", [A2]);
    release();
    await tick(1000);
    expect(sent).toEqual([[A1], [A2]]);
  });
});

describe("R2: same account only", () => {
  it("another account in the browser at send time: nothing is sent, and the tracker stops for good", async () => {
    const { t, sent } = setup({ user: async () => "u2" });
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(1000);
    expect(sent).toEqual([]);
    t.setZone("z", [B1]);
    await tick(10_000);
    expect(sent).toEqual([]);
    expect(t.timing()).toEqual([]);
  });

  it("signed out (no account) or the account check fails: nothing is sent", async () => {
    for (const user of [async () => null, async () => { throw new Error("x"); }]) {
      const { t, sent } = setup({ user });
      t.setActive(true);
      t.setZone("z", [A1]);
      t.setVisible("z", true);
      await tick(5000);
      expect(sent).toEqual([]);
    }
  });

  it("stop() (navigation, unmount, sign-out) cancels running timers and queued marks", async () => {
    const { t, sent } = setup();
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(500);
    t.stop();
    await tick(10_000);
    expect(sent).toEqual([]);
  });
});

describe("R3: single-flight, bounded retries", () => {
  it("a failing server: retries at 2, 8 and 30 s, then stops; shown again, one new run", async () => {
    const fail = { ok: false } as const;
    const { t, sent } = setup({ answers: [fail, fail, fail, fail, fail] });
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(1000);
    expect(sent).toHaveLength(1);
    await tick(1999); expect(sent).toHaveLength(1);
    await tick(1);    expect(sent).toHaveLength(2);
    await tick(8000); expect(sent).toHaveLength(3);
    await tick(30000); expect(sent).toHaveLength(4);
    await tick(600_000); expect(sent).toHaveLength(4);   // stopped: no loop
    t.setVisible("z", false);
    t.setVisible("z", true);
    await tick(1000);
    expect(sent).toHaveLength(5);                        // the next trigger: one new attempt run
  });

  it("an exception from the network counts as a failure, not a crash", async () => {
    const { t, sent } = setup({ answers: [new Error("offline")] });
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(1000);
    await tick(2000);
    expect(sent).toHaveLength(2);
  });

  it("no retry while the page is hidden; the queue waits for the page to be active again", async () => {
    const { t, sent } = setup({ answers: [{ ok: false }] });
    t.setActive(true);
    t.setZone("z", [A1]);
    t.setVisible("z", true);
    await tick(1000);
    t.setActive(false);
    await tick(120_000);
    expect(sent).toHaveLength(1);
    t.setActive(true);
    await tick(1000);
    expect(sent).toHaveLength(2);
  });

  it("several notices seen together: one batched call, never overlapping calls", async () => {
    let inflight = 0, max = 0;
    const calls: SeenItem[][] = [];
    const t = new SeenTracker({ userId: "u1", readVia: "web-bell", currentUser: async () => "u1",
      send: async (items) => { inflight++; max = Math.max(max, inflight); calls.push(items); await new Promise((r) => setTimeout(r, 300)); inflight--; return { ok: true, stale: [] }; } });
    t.setActive(true);
    t.setZone("r1", [A1]); t.setZone("r2", [B1]);
    t.setVisible("r1", true); t.setVisible("r2", true);
    await tick(1100);
    t.setZone("r3", [C1]); t.setVisible("r3", true);
    await tick(3000);
    expect(max).toBe(1);
    expect(calls.flat().map((i) => i.id).sort()).toEqual(["a", "b", "c"]);
  });
});
