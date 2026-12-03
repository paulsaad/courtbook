import { Connectivity, FOREGROUND_GRACE_MS, NetState, strictOnline } from "../lib/connectivity";

/**
 * iPhone 11, 3 Dec: "You're offline" flashed after returning from another app. NetInfo's own reachability request can
 * fail while the network wakes up: isConnected true, isInternetReachable false, re-checked 5 s later.
 * The display waits for a second answer in the first seconds after the app becomes active. The safeguards never wait.
 */
const UP: NetState = { isConnected: true, isInternetReachable: true };
const UNREACHABLE: NetState = { isConnected: true, isInternetReachable: false };
const NO_NETWORK: NetState = { isConnected: false, isInternetReachable: false };
const UNKNOWN: NetState = { isConnected: true, isInternetReachable: null };

function setup(refreshAnswer: () => Promise<NetState | undefined> = async () => UP) {
  let t = 1_000_000;
  const timers: { at: number; fn: () => void; id: number }[] = [];
  let next = 1;
  const refresh = jest.fn(refreshAnswer);
  const c = new Connectivity({
    now: () => t,
    setTimer: (fn, ms) => { const id = next++; timers.push({ at: t + ms, fn, id }); return id; },
    clearTimer: (id) => { const i = timers.findIndex((x) => x.id === id); if (i >= 0) timers.splice(i, 1); },
    refresh,
  });
  const shown: boolean[] = [];
  const strict: boolean[] = [];
  c.subscribeShown((o) => shown.push(o));
  c.subscribeReachable((o) => strict.push(o));
  const advance = async (ms: number) => {
    t += ms;
    for (const x of [...timers].filter((x) => x.at <= t)) { timers.splice(timers.indexOf(x), 1); x.fn(); }
    await Promise.resolve(); await Promise.resolve();
  };
  return { c, shown, strict, refresh, advance, pending: () => timers.length, clock: { set: (v: number) => { t = v; }, get: () => t } };
}

describe("strictOnline (the reading used before 3 Dec, unchanged)", () => {
  it("only an explicit false is offline; unknown is online", () => {
    expect(strictOnline(UP)).toBe(true);
    expect(strictOnline(UNKNOWN)).toBe(true);
    expect(strictOnline(UNREACHABLE)).toBe(false);
    expect(strictOnline(NO_NETWORK)).toBe(false);
  });
});

describe("foreground recovery", () => {
  it("a reachability blip right after returning to the app never shows offline; the safeguards still saw it at once", async () => {
    const h = setup(async () => UP);
    await h.advance(60_000);
    h.c.foreground();
    await h.advance(300);
    h.c.report(UNREACHABLE);                 // the failed wake-up request
    expect(h.c.shownOnline()).toBe(true);    // no bar, no "Offline · times as of…"
    expect(h.c.reachableNow()).toBe(false);  // strict: a reservation tapped now is held back as before
    expect(h.strict).toEqual([false]);
    h.c.report(UP);                          // NetInfo's own re-check
    expect(h.c.reachableNow()).toBe(true);
    expect(h.strict).toEqual([false, true]); // the reservation/cancel re-check on reconnection still fires
    expect(h.pending()).toBe(0);             // the grace timer is cancelled
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.refresh).not.toHaveBeenCalled();
    expect(h.shown).toEqual([]);             // the display never changed
  });

  it("still unreachable at the end of the grace: asked again, and the answer is shown", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(true);
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.shown).toEqual([false]);
  });

  it("the second question finds the connection back: stays online", async () => {
    const h = setup(async () => UP);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.c.shownOnline()).toBe(true);
    expect(h.c.reachableNow()).toBe(true);
    expect(h.shown).toEqual([]);
  });

  it("the second question fails: treated as still unreachable (shows offline)", async () => {
    const h = setup(async () => { throw new Error("refresh failed"); });
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.c.shownOnline()).toBe(false);
  });

  it("the grace counts from becoming active: a report late in the window waits only for what is left", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS - 1000);
    h.c.report(UNREACHABLE);
    await h.advance(999);
    expect(h.c.shownOnline()).toBe(true);
    await h.advance(1);
    expect(h.c.shownOnline()).toBe(false);
  });

  it("a cold start is a foreground too", async () => {
    const h = setup(async () => UP);
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(true);
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.c.shownOnline()).toBe(true);
  });

  it("unknown reachability is online, as before (no grace needed)", () => {
    const h = setup();
    h.c.foreground();
    h.c.report(UNKNOWN);
    expect(h.c.shownOnline()).toBe(true);
    expect(h.c.reachableNow()).toBe(true);
    expect(h.pending()).toBe(0);
  });
});

describe("genuine connectivity loss: shown at once, never delayed", () => {
  it("connection lost (isConnected false), even right after returning to the app", () => {
    const h = setup();
    h.c.foreground();
    h.c.report(NO_NETWORK);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.c.reachableNow()).toBe(false);
    expect(h.shown).toEqual([false]);
    expect(h.pending()).toBe(0);
  });

  it("connected but unreachable while the app is in use (after the grace)", async () => {
    const h = setup();
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.shown).toEqual([false]);
    expect(h.refresh).not.toHaveBeenCalled();
  });

  it("a real loss during the grace: the lost connection wins at once over a pending check", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(true);
    h.c.report(NO_NETWORK);
    expect(h.c.shownOnline()).toBe(false);
  });
});

describe("successful reconnection", () => {
  it("shows online at once and the safeguards hear it once", async () => {
    const h = setup();
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(NO_NETWORK);
    h.c.report(NO_NETWORK);
    h.c.report(UP);
    expect(h.c.shownOnline()).toBe(true);
    expect(h.shown).toEqual([false, true]);
    expect(h.strict).toEqual([false, true]);
  });

  it("reconnecting during a grace cancels the pending check", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    h.c.report(UP);
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.refresh).not.toHaveBeenCalled();
    expect(h.c.shownOnline()).toBe(true);
  });

  it("unsubscribing stops both signals", () => {
    const h = setup();
    const a = jest.fn(); const b = jest.fn();
    const ua = h.c.subscribeShown(a); const ub = h.c.subscribeReachable(b);
    ua(); ub();
    h.c.report(NO_NETWORK);
    expect(a).not.toHaveBeenCalled();
    expect(b).not.toHaveBeenCalled();
  });
});
