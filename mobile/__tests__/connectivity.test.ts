import { Connectivity, FOREGROUND_GRACE_MS, NetState, REFRESH_DEADLINE_MS, strictOnline } from "../lib/connectivity";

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
  // Fires due timers in time order, each at its own moment (a timer set by a timer is honoured in the same advance).
  const advance = async (ms: number) => {
    const end = t + ms;
    for (;;) {
      await Promise.resolve(); await Promise.resolve();
      const due = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at)[0];
      if (!due) break;
      timers.splice(timers.indexOf(due), 1);
      t = Math.max(t, due.at);
      due.fn();
    }
    t = end;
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
    const h = setup(() => new Promise<NetState | undefined>(() => {}));   // no answer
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

describe("bounded (review of #211)", () => {
  const deferred = () => {
    let resolve!: (v: NetState | undefined) => void;
    const p = new Promise<NetState | undefined>((r) => { resolve = r; });
    return { p, resolve };
  };

  it("refresh never answers: the display still decides when the grace ends, not later", async () => {
    const h = setup(() => new Promise<NetState | undefined>(() => {}));
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS - REFRESH_DEADLINE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);       // asked before the end, leaving time for an answer
    await h.advance(REFRESH_DEADLINE_MS - 1);
    expect(h.c.shownOnline()).toBe(true);
    await h.advance(1);                               // exactly activeSince + FOREGROUND_GRACE_MS
    expect(h.c.shownOnline()).toBe(false);
    expect(h.pending()).toBe(0);
  });

  it("refresh throws synchronously: decided at once as unreachable", async () => {
    const h = setup(() => { throw new Error("native module missing"); });
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS - REFRESH_DEADLINE_MS);
    expect(h.c.shownOnline()).toBe(false);
  });

  it("reconnection while the refresh is pending: the older 'unreachable' answer cannot take the display offline", async () => {
    const d = deferred();
    const h = setup(() => d.p);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS - REFRESH_DEADLINE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    h.c.report(UP);                                   // newer notification: back
    expect(h.c.shownOnline()).toBe(true);
    d.resolve(UNREACHABLE);                           // the older answer arrives late
    await h.advance(0);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.c.shownOnline()).toBe(true);
    expect(h.c.reachableNow()).toBe(true);            // the strict signal is not rewound either
    expect(h.shown).toEqual([]);
    expect(h.strict).toEqual([false, true]);
  });

  it("a lost connection while the refresh is pending: the older 'reachable' answer cannot bring the display back", async () => {
    const d = deferred();
    const h = setup(() => d.p);
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS - REFRESH_DEADLINE_MS);
    h.c.report(NO_NETWORK);                           // newer notification: lost
    expect(h.c.shownOnline()).toBe(false);
    d.resolve(UP);                                    // the older answer says reachable
    await h.advance(0);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.c.reachableNow()).toBe(false);
  });

  it("a retired question cannot cancel or decide a later grace", async () => {
    const first = deferred();
    let calls = 0;
    const h = setup(() => (++calls === 1 ? first.p : new Promise<NetState | undefined>(() => {})));
    h.c.foreground();
    h.c.report(UNREACHABLE);
    await h.advance(FOREGROUND_GRACE_MS - REFRESH_DEADLINE_MS);
    h.c.report(UP);                                   // retires the first question
    await h.advance(10_000);
    h.c.foreground();                                 // a new return to the app
    h.c.report(UNREACHABLE);                          // a new grace starts its own wait
    first.resolve(UNREACHABLE);                       // the first question answers now
    await h.advance(0);
    expect(h.c.shownOnline()).toBe(true);             // it did not decide the new grace
    expect(h.pending()).toBe(1);                      // nor cancel its timer
    await h.advance(FOREGROUND_GRACE_MS);
    expect(h.c.shownOnline()).toBe(false);            // the new grace decides on its own deadline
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
