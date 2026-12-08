import { Connectivity, FOREGROUND_GRACE_MS, NetState, REFRESH_DEADLINE_MS, RESUME_LOSS_GRACE_MS, strictOnline } from "../lib/connectivity";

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
    await h.advance(RESUME_LOSS_GRACE_MS);            // 0.8.0: past the resume window, where a loss shows at once
    h.c.report(UNREACHABLE);                          // still in the unreachable grace: a question is pending
    await h.advance(0);                               // the question is asked (its answer is still on its way)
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

// 0.8.0 (plan §5): the resume window, two checks before "unreachable" is shown, and our own failed requests as evidence.
// The strict signal (reserve, cancel, pay) follows every report at once, always.
describe("genuine connectivity loss", () => {
  it("lost OUTSIDE the 3 s resume window: shown at once", async () => {
    const h = setup();
    h.c.foreground();
    await h.advance(RESUME_LOSS_GRACE_MS);
    h.c.report(NO_NETWORK);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.shown).toEqual([false]);
  });
  it("lost WITHIN 3 s of resuming: asked again; shown when the answer confirms it (within 1.5 s); the safeguards saw it at once", async () => {
    const h = setup(async () => NO_NETWORK);
    h.c.foreground();
    h.c.report(NO_NETWORK);
    expect(h.c.reachableNow()).toBe(false);           // strict: at once
    expect(h.c.shownOnline()).toBe(true);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.refresh).toHaveBeenCalledTimes(1);
  });
  it("a momentary 'not connected' on resume (the radio waking) that the re-check contradicts: never shown", async () => {
    const h = setup(async () => UP);
    h.c.foreground();
    h.c.report(NO_NETWORK);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.shown).toEqual([]);
    expect(h.c.shownOnline()).toBe(true);
  });
  it("a cold start is not a resume: a lost connection at launch is shown at once", () => {
    const h = setup();
    h.c.report(NO_NETWORK);
    expect(h.c.shownOnline()).toBe(false);
  });
  it("connected but unreachable while in use: shown only after a SECOND failed check", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(true);             // one slow probe never takes the app offline
    expect(h.c.reachableNow()).toBe(false);           // the safeguards: at once
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);
    expect(h.c.shownOnline()).toBe(false);
  });
  it("connected but unreachable while in use, and the second check says reachable: never shown", async () => {
    const h = setup(async () => UP);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.shown).toEqual([]);
  });
  it("one of our own requests just failed with no answer (none since): unreachable is shown at once", async () => {
    const h = setup(async () => UP);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS + SERVER_EVIDENCE_MS);
    h.c.serverFailed();
    h.c.report(UNREACHABLE);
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

// iPhone 11, 5 Dec: the iOS probe (a request to a third party every 60 s) failing once while the app was in use took the
// whole app offline although our server was answering. Our server's answers now count as evidence.
import { SERVER_EVIDENCE_MS } from "../lib/connectivity";
import { observedFetch, reachabilityConfig } from "../lib/reachability";

describe("our server's answers are evidence of reachability (iPhone 11, 5 Dec)", () => {
  it("the probe says unreachable right after our server answered: asked again, not shown; the safeguards saw it at once", async () => {
    const h = setup(async () => UP);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);          // well into use: the resume grace is over
    h.c.serverAnswered();
    h.c.report(UNREACHABLE);
    expect(h.c.shownOnline()).toBe(true);          // before: offline at once
    expect(h.strict).toEqual([false]);             // the reservation safeguards are not delayed
    await h.advance(SERVER_EVIDENCE_MS);
    expect(h.refresh).toHaveBeenCalledTimes(1);    // asked again
    expect(h.shown).toEqual([]);                   // the answer was "reachable": never shown offline
  });
  it("a genuine outage is still shown: unreachable when asked again, at the latest when the evidence window ends", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.serverAnswered();
    h.c.report(UNREACHABLE);
    await h.advance(SERVER_EVIDENCE_MS);
    expect(h.c.shownOnline()).toBe(false);
    expect(h.shown).toEqual([false]);
  });
  it("no answer from our server recently: an unreachable probe in use is shown after the second check (0.8.0)", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    h.c.serverAnswered();
    await h.advance(SERVER_EVIDENCE_MS + FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.c.shownOnline()).toBe(false);
  });
  it("offline shown from the probe, then our server answers: back online at once (genuine recovery)", async () => {
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    await h.advance(REFRESH_DEADLINE_MS);
    expect(h.c.shownOnline()).toBe(false);
    h.c.serverAnswered();
    expect(h.c.shownOnline()).toBe(true);
    expect(h.shown).toEqual([false, true]);
  });
  it("a lost connection (isConnected false) is never overruled by an earlier answer", async () => {
    const h = setup();
    h.c.serverAnswered();
    h.c.report(NO_NETWORK);
    expect(h.c.shownOnline()).toBe(false);
    h.c.serverAnswered();                           // e.g. a response that was already on its way
    expect(h.c.shownOnline()).toBe(false);
  });
});

describe("the probe and the client's fetch (lib/reachability.ts)", () => {
  it("the probe asks our own server, with the public key, and any HTTP answer is reachable", async () => {
    const c = reachabilityConfig("https://abc.supabase.co", "anon");
    expect(c.reachabilityUrl).toBe("https://abc.supabase.co/auth/v1/health");
    expect(c.reachabilityUrl).not.toMatch(/google/);
    expect(c.reachabilityHeaders).toEqual({ apikey: "anon" });
    for (const status of [200, 204, 401, 404, 503]) await expect(c.reachabilityTest({ status })).resolves.toBe(true);
  });
  it("every HTTP answer (even 500) reports evidence; a failed request reports nothing and still fails", async () => {
    const answered = jest.fn();
    const ok = observedFetch(jest.fn(async () => ({ status: 500 }) as Response) as unknown as typeof fetch, answered);
    await expect(ok("https://x")).resolves.toEqual({ status: 500 });
    expect(answered).toHaveBeenCalledTimes(1);
    const down = observedFetch(jest.fn(async () => { throw new TypeError("Network request failed"); }) as unknown as typeof fetch, answered);
    await expect(down("https://x")).rejects.toThrow("Network request failed");
    expect(answered).toHaveBeenCalledTimes(1);
  });
});

describe("the test-build connection log (privacy-safe)", () => {
  it("records reports, what was shown and recoveries; counts answers and failures; nothing else; bounded", async () => {
    const { LOG_SIZE } = jest.requireActual("../lib/connectivity");
    const h = setup(async () => UNREACHABLE);
    h.c.foreground();
    await h.advance(FOREGROUND_GRACE_MS);
    h.c.report(UNREACHABLE);
    await h.advance(REFRESH_DEADLINE_MS);             // the second check confirms it
    h.c.serverFailed();
    h.c.serverAnswered();
    const d = h.c.diagnostics();
    expect(d.events.map((e) => e.ev)).toEqual(["foreground", "report", "shown", "server-failed", "server-recovered", "shown"]);
    expect(d.serverAnswers).toBe(1);
    expect(d.serverFailures).toBe(1);
    for (const e of d.events) expect(Object.keys(e).every((k) => ["at", "ev", "connected", "reachable", "online"].includes(k))).toBe(true);
    for (let i = 0; i < LOG_SIZE + 10; i++) h.c.serverFailed();
    expect(h.c.diagnostics().events).toHaveLength(LOG_SIZE);
  });
});
