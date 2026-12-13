/**
 * WS10 / review 10 Dec: the 3-second calendar refresh under slow requests, background, offline, several screens and
 * account changes. Fake timers; `fetch` is a controllable stand-in for desk_day_version.
 */
import { createLivePoller, MAX_BACKOFF_MS, type VersionAnswer } from "../lib/desk/livePoller";

type Call = { key: string; resolve: (a: VersionAnswer) => void; reject: (e: unknown) => void };
function server() {
  const calls: Call[] = [];
  let open = 0, maxOpen = 0;
  const fetch = (key: string) => new Promise<VersionAnswer>((resolve, reject) => {
    open++; maxOpen = Math.max(maxOpen, open);
    calls.push({ key, resolve: (a) => { open--; resolve(a); }, reject: (e) => { open--; reject(e); } });
  });
  return { calls, fetch, get maxOpen() { return maxOpen; }, get open() { return open; }, last: () => calls[calls.length - 1] };
}
const ok = (v: string): VersionAnswer => ({ kind: "ok", value: v });
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve(); };
const advance = async (ms: number) => { jest.advanceTimersByTime(ms); await flush(); };

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe("live poller", () => {
  it("polls every 3 s; a version change triggers one re-read", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const fn = jest.fn();
    p.subscribe("A|c1|d", fn);
    expect(s.calls).toHaveLength(1);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000); expect(s.calls).toHaveLength(2);
    s.last().resolve(ok("v1")); await flush(); expect(fn).not.toHaveBeenCalled();
    await advance(3000); s.last().resolve(ok("v2")); await flush();
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it("slow request: no second request while one is out, however long it takes (no overlap)", async () => {
    const s = server(); const p = createLivePoller(s.fetch, { deadlineMs: 60_000 });
    p.subscribe("A|c1|d", jest.fn());
    await advance(45_000);
    expect(s.calls).toHaveLength(1);
    expect(s.maxOpen).toBe(1);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000); expect(s.calls).toHaveLength(2);
    expect(s.maxOpen).toBe(1);
  });

  it("request past its deadline: abandoned, its late answer ignored, and still no second request until it settles", async () => {
    const s = server(); const p = createLivePoller(s.fetch, { deadlineMs: 10_000 }); const fn = jest.fn();
    p.subscribe("A|c1|d", fn);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000);                              // second request goes out and hangs
    await advance(10_000);                            // deadline passes
    expect(s.calls).toHaveLength(2); expect(s.open).toBe(1);
    await advance(60_000); expect(s.calls).toHaveLength(2);   // hung: nothing piles up
    s.last().resolve(ok("v2-late")); await flush();
    expect(fn).not.toHaveBeenCalled();                // the late answer is stale
    await advance(6000);                              // resumes after the back-off (one failure: 6 s)
    expect(s.calls).toHaveLength(3); expect(s.maxOpen).toBe(1);
  });

  it("offline: errors back off 6 → 12 → 24 → 30 s (cap) and return to 3 s after a good answer", async () => {
    const s = server(); const p = createLivePoller(s.fetch);
    p.subscribe("A|c1|d", jest.fn());
    const gaps: number[] = [];
    for (let i = 0; i < 6; i++) {
      s.last().reject(new TypeError("Network request failed")); await flush();
      const before = s.calls.length; let waited = 0;
      while (s.calls.length === before) { await advance(1000); waited += 1000; }
      gaps.push(waited);
    }
    expect(gaps).toEqual([6000, 12000, 24000, MAX_BACKOFF_MS, MAX_BACKOFF_MS, MAX_BACKOFF_MS]);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000); expect(s.calls).toHaveLength(8);
    // load while offline for 10 minutes: at most ~22 requests, not 200
    const t = s.calls.length;
    for (let i = 0; i < 600; i++) { if (s.open) s.last().reject(new Error("offline")); await advance(1000); }
    expect(s.calls.length - t).toBeLessThanOrEqual(22);
  });

  it("background: no requests and no timers; back to the front: one request at once", async () => {
    const s = server(); const p = createLivePoller(s.fetch);
    p.subscribe("A|c1|d", jest.fn());
    s.last().resolve(ok("v1")); await flush();
    p.setActive(false);
    expect(jest.getTimerCount()).toBe(0);              // the scheduled ask is cancelled at once, not left to fire
    await advance(10 * 60_000);
    expect(s.calls).toHaveLength(1);
    expect(jest.getTimerCount()).toBe(0);
    p.setActive(true);
    expect(s.calls).toHaveLength(2);
  });

  it("background while a request is out: its answer is used, but nothing is scheduled until active again", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const fn = jest.fn();
    p.subscribe("A|c1|d", fn);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000);
    p.setActive(false);
    s.last().resolve(ok("v2")); await flush();
    expect(fn).toHaveBeenCalledTimes(1);
    await advance(60_000); expect(s.calls).toHaveLength(2);
    p.setActive(true); expect(s.calls).toHaveLength(3);
  });

  it("returning to the front while the old request is still out does not start a second one", async () => {
    const s = server(); const p = createLivePoller(s.fetch);
    p.subscribe("A|c1|d", jest.fn());
    p.setActive(false); p.setActive(true);
    expect(s.calls).toHaveLength(1); expect(s.maxOpen).toBe(1);
  });

  it("several screens on the same day share ONE request stream; each is told of a change", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const a = jest.fn(), b = jest.fn();
    const offA = p.subscribe("A|c1|d", a); p.subscribe("A|c1|d", b);
    expect(s.calls).toHaveLength(1);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000); s.last().resolve(ok("v2")); await flush();
    expect(s.calls).toHaveLength(2);
    expect(a).toHaveBeenCalledTimes(1); expect(b).toHaveBeenCalledTimes(1);
    offA();
    await advance(3000); expect(s.calls).toHaveLength(3);   // still polling for b
  });

  it("the last screen leaves: polling stops; an answer arriving afterwards is ignored", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const fn = jest.fn();
    const off = p.subscribe("A|c1|d", fn);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000);
    off();
    s.last().resolve(ok("v2")); await flush();
    expect(fn).not.toHaveBeenCalled();
    await advance(60_000); expect(s.calls).toHaveLength(2);
    expect(p.stats().keys).toBe(0);
  });

  it("account change (or club change): a new key; the old account's in-flight answer never reaches the new screen", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const old = jest.fn(), next = jest.fn();
    const offOld = p.subscribe("acct-A|c1|d", old);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000);                               // A's request is out
    offOld();                                          // sign-out / switch: the screen for A unmounts
    p.subscribe("acct-B|c1|d", next);                  // B's screen
    const bCall = s.last(); expect(bCall.key).toBe("acct-B|c1|d");
    s.calls[1].resolve(ok("A-secret-version")); await flush();
    expect(next).not.toHaveBeenCalled(); expect(old).not.toHaveBeenCalled();
    bCall.resolve(ok("b1")); await flush();
    expect(next).not.toHaveBeenCalled();               // first answer only records
  });

  it("server without the live version (unavailable): that key stops asking", async () => {
    const s = server(); const p = createLivePoller(s.fetch);
    p.subscribe("A|c1|d", jest.fn());
    s.last().resolve({ kind: "unavailable" }); await flush();
    await advance(60_000); expect(s.calls).toHaveLength(1);
  });

  it("R1 revocation: a refused live check tells every watcher at once (an open calendar closes within one poll), then backs off", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const change = jest.fn(); const r1 = jest.fn(); const r2 = jest.fn();
    p.subscribe("A|c1|d", change, r1); p.subscribe("A|c1|d", jest.fn(), r2);
    s.last().resolve(ok("v1")); await flush();
    await advance(3000); s.last().resolve({ kind: "refused" } as VersionAnswer); await flush();
    expect(r1).toHaveBeenCalledTimes(1); expect(r2).toHaveBeenCalledTimes(1); expect(change).not.toHaveBeenCalled();
    await advance(3000); expect(s.calls).toHaveLength(2);         // backed off (6 s), not hammering a refusing server
    await advance(3000); expect(s.calls).toHaveLength(3);
  });

  it("R2 a refusal for one account's key never reaches another key's watchers; an unsubscribed watcher is not told", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const a = jest.fn(); const b = jest.fn(); const gone = jest.fn();
    p.subscribe("A|c1|d", jest.fn(), a); p.subscribe("B|c1|d", jest.fn(), b); const un = p.subscribe("A|c1|d", jest.fn(), gone); un();
    s.calls[0].resolve({ kind: "refused" } as VersionAnswer); s.calls[1].resolve(ok("v1")); await flush();
    expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled(); expect(gone).not.toHaveBeenCalled();
  });

  it("measured: one open calendar for an hour, answers taking ~1 s: one request per ~4 s (3 s after each answer) = 900, never two at once", async () => {
    const s = server(); const p = createLivePoller(s.fetch);
    p.subscribe("A|c1|d", jest.fn());
    for (let t = 0; t < 3600; t++) { if (s.open) s.last().resolve(ok("v1")); await advance(1000); }
    expect(s.calls.length).toBeGreaterThanOrEqual(899); expect(s.calls.length).toBeLessThanOrEqual(901);
    expect(s.maxOpen).toBe(1);
  });
});

describe("WS41: sharing never crosses identities", () => {
  it("two accounts watching the same club and day get two separate request streams and their own answers", async () => {
    const s = server(); const p = createLivePoller(s.fetch); const a = jest.fn(), b = jest.fn();
    p.subscribe("acct-A|c1|d", a); p.subscribe("acct-B|c1|d", b);
    expect(s.calls.map((c) => c.key).sort()).toEqual(["acct-A|c1|d", "acct-B|c1|d"]);
    s.calls[0].resolve(ok("A1")); s.calls[1].resolve(ok("B1")); await flush();
    await advance(3000);
    const [ca, cb] = [s.calls.find((c, i) => i > 1 && c.key.startsWith("acct-A")), s.calls.find((c, i) => i > 1 && c.key.startsWith("acct-B"))];
    ca!.resolve(ok("A2")); cb!.resolve(ok("B1")); await flush();
    expect(a).toHaveBeenCalledTimes(1); expect(b).not.toHaveBeenCalled();   // B's screen is not refreshed by A's change
  });
});
