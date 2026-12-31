/**
 * Read rules, Option A (0.8.0 plan §2.2, R1–R3): only content actually on screen is marked, as the exact (id, rev),
 * with timers that run only in the foreground on the active screen, and bounded retries.
 */
import { SEEN_MS, SEND_RETRY_MS, SeenTracker, type SendResult } from "../lib/seenTracker";

function harness(owner = "me") {
  const timers: { fn: () => void; ms: number; id: number }[] = [];
  let n = 0;
  let account: string | null = owner;
  const sends: { id: string; rev: number }[][] = [];
  const answers: SendResult[] = [];
  const t = new SeenTracker(owner, {
    setTimer: (fn, ms) => { const x = { fn, ms, id: ++n }; timers.push(x); return x.id; },
    clearTimer: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    send: async (items) => { sends.push(items); return answers.shift() ?? "ok"; },
    account: () => account,
  });
  const run = async (ms?: number) => {
    const due = timers.filter((x) => ms === undefined || x.ms === ms);
    due.forEach((x) => { timers.splice(timers.indexOf(x), 1); x.fn(); });
    for (let i = 0; i < 5; i++) await Promise.resolve();
  };
  return { t, timers, sends, answers, run, setAccount: (a: string | null) => { account = a; } };
}
const N = (id: string, rev = 1, region: string | null = "request:p1") => ({ id, rev, region });

it("the rule is one second, written as a number here so a change to the constant cannot pass unnoticed (L47)", async () => {
  expect(SEEN_MS).toBe(1000);
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true);
  h.t.setRegion("request:p1", 1);
  expect(h.timers.map((x) => x.ms)).toEqual([1000]);         // the timer the tracker asks for is 1000 ms, not SEEN_MS
  expect(h.sends).toEqual([]);                               // nothing is sent before the timer fires
});

it("opening the screen marks nothing: the content must be at least half visible for 1 s", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]);
  h.t.setActive(true);
  expect(h.timers).toHaveLength(0);                          // the request row is off screen
  h.t.setRegion("request:p1", 0.4);
  expect(h.timers).toHaveLength(0);                          // under half
  h.t.setRegion("request:p1", 0.6);
  expect(h.timers.map((x) => x.ms)).toEqual([SEEN_MS]);
  await h.run(SEEN_MS);
  expect(h.sends).toEqual([[{ id: "n1", rev: 1 }]]);
});

it("scrolled away before 1 s: cancelled, nothing marked; shown again: starts from zero", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true);
  h.t.setRegion("request:p1", 1);
  h.t.setRegion("request:p1", 0);
  expect(h.timers).toHaveLength(0);
  h.t.setRegion("request:p1", 1);
  expect(h.timers).toHaveLength(1);
});

it.each([["background or inactive", (h: ReturnType<typeof harness>) => h.t.setActive(false)],
         ["blur or navigation", (h: ReturnType<typeof harness>) => h.t.setActive(false)],
         ["account switch", (h: ReturnType<typeof harness>) => { h.setAccount("other"); h.t.setRegion("x", 0); }]])(
  "R2: %s cancels the timer at once; nothing is marked", async (_n, act) => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  act(h);
  await h.run();
  expect(h.sends).toHaveLength(0);
});

it("R2: after a return the content must be shown again (no mark from the earlier visibility)", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  h.t.setActive(false); h.t.setActive(true);
  expect(h.timers).toHaveLength(0);
  h.t.setRegion("request:p1", 1);
  await h.run(SEEN_MS);
  expect(h.sends).toHaveLength(1);
});

it("R1: refreshed to rev 2 while the timer runs → restarts for rev 2; only rev 2 is sent", async () => {
  const h = harness();
  h.t.setNotices([N("n1", 1)]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  h.t.setNotices([N("n1", 2)]);
  expect(h.timers).toHaveLength(1);
  await h.run(SEEN_MS);
  expect(h.sends).toEqual([[{ id: "n1", rev: 2 }]]);
});

it("R1: a timer that fires for an old version (refreshed meanwhile) sends nothing", async () => {
  const h = harness();
  h.t.setNotices([N("n1", 1)]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  const old = h.timers[0];
  h.t.setNotices([N("n1", 2, null)]);                        // refreshed, and no longer shown here
  old.fn();
  await h.run();
  expect(h.sends).toHaveLength(0);
});

it("a kind with no content on this screen (region null) is never marked", async () => {
  const h = harness();
  h.t.setNotices([N("n9", 1, null)]); h.t.setActive(true);
  h.t.setRegion("players", 1); h.t.setRegion("status", 1);
  await h.run();
  expect(h.sends).toHaveLength(0);
});

it("only the rows seen: 30 notices, 8 visible → only those 8; scrolling marks the next ones", async () => {
  const h = harness();
  const all = Array.from({ length: 30 }, (_, i) => N(`n${i}`, 1, `row:n${i}`));
  h.t.setNotices(all); h.t.setActive(true);
  for (let i = 0; i < 8; i++) h.t.setRegion(`row:n${i}`, 1);
  await h.run(SEEN_MS);
  expect(h.sends.flat().map((x) => x.id).sort()).toEqual(all.slice(0, 8).map((x) => x.id).sort());
  for (let i = 0; i < 8; i++) h.t.setRegion(`row:n${i}`, 0);
  for (let i = 8; i < 12; i++) h.t.setRegion(`row:n${i}`, 1);
  await h.run(SEEN_MS);
  expect(h.sends.flat()).toHaveLength(12);
});

it("a notice arriving while its content is shown is marked after 1 s, and marked 'new' for this visit", async () => {
  const h = harness();
  h.t.setActive(true); h.t.setRegion("request:p1", 1);
  h.t.setNotices([N("n1")]);
  expect(h.t.newIds().has("n1")).toBe(true);
  await h.run(SEEN_MS);
  expect(h.sends).toHaveLength(1);
});

it("R3: one send at a time; a failure is retried after 2, 8, 30 s, then stops; a new seen notice tries again", async () => {
  const h = harness();
  h.answers.push("failed", "failed", "failed", "failed");
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  await h.run(SEEN_MS);
  const delays: number[] = [];
  for (let i = 0; i < 6; i++) {
    const r = h.timers.find((x) => (SEND_RETRY_MS as readonly number[]).includes(x.ms));
    if (!r) break;
    delays.push(r.ms);
    await h.run(r.ms);
  }
  expect(delays).toEqual([...SEND_RETRY_MS]);
  expect(h.sends).toHaveLength(4);                           // the send and three retries, then nothing
  h.t.setNotices([N("n1"), N("n2", 1, "players")]);
  h.t.setRegion("players", 1);
  await h.run(SEEN_MS);
  expect(h.sends).toHaveLength(5);
  expect(h.sends[4].map((x) => x.id).sort()).toEqual(["n1", "n2"]);
});

it("an answered (id, rev) is never sent again", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  await h.run(SEEN_MS);
  h.t.setRegion("request:p1", 0); h.t.setRegion("request:p1", 1);
  await h.run(SEEN_MS);
  expect(h.sends).toHaveLength(1);
});

it("disposed (unmount): no timer, no send", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  h.t.dispose();
  expect(h.timers).toHaveLength(0);
  await h.run();
  expect(h.sends).toHaveLength(0);
});

// WS48 (11 Dec): the account check at the moment of marking, on its own. In the case above, the screen's own update
// (setRegion) cancels the timer first, so removing the check inside ok() went unnoticed. Here the account changes
// with NO call on the tracker (the session changed elsewhere) and the running timer fires: nothing may be sent.
it("account switch with no screen update: the running timer fires but sends nothing for the old account", async () => {
  const h = harness();
  h.t.setNotices([N("n1")]); h.t.setActive(true); h.t.setRegion("request:p1", 1);
  expect(h.timers).toHaveLength(1);
  h.setAccount("other");
  await h.run();
  expect(h.sends).toHaveLength(0);
});
