/**
 * Connectivity, as two signals (iPhone 11 finding, 3 Dec: "You're offline" flashed for a few seconds each time the app
 * came back to the foreground, with the club's times switching to "Offline · times as of…").
 *
 * Cause: NetInfo checks internet reachability with its own small web request. When an iPhone app resumes, that request
 * can fail while the phone's network stack is still waking up. NetInfo then reports `isInternetReachable: false` with
 * `isConnected: true`, and re-checks only after its short timeout (5 s). We mapped every such report straight to
 * "offline", so the bar flashed.
 *
 * - **strict** (`reachableNow`, `subscribeReachable`): every NetInfo report, immediately, exactly as before. The
 *   safeguards use it: the reservation and cancellation pre-send checks, and their re-check on reconnection. Nothing
 *   about them is delayed.
 * - **shown** (drives React Query's onlineManager, so the offline bar, "Offline · times as of…" and paused reads):
 *   - a lost connection (`isConnected: false`) shows at once;
 *   - "connected but unreachable" also shows at once, except in the first FOREGROUND_GRACE_MS after the app becomes
 *     active. There it is asked again (NetInfo.refresh) REFRESH_DEADLINE_MS before the grace ends, and shown if it is
 *     still unreachable when the answer comes or when the grace ends, whichever is first;
 *   - coming back online shows at once.
 * Bounded (review of #211): the display decides by activeSince + FOREGROUND_GRACE_MS at the latest, even if the refresh
 * never answers. A refresh answer is used only if no newer NetInfo report arrived while it was pending.
 */
export const FOREGROUND_GRACE_MS = 4000;
export const REFRESH_DEADLINE_MS = 1500;

/*
 * iPhone 11, 5 Dec (the problem came back: "You're offline" with working Wi-Fi, outside the first seconds after
 * resuming). On iOS, NetInfo has no native reachability: `isInternetReachable` comes ONLY from its JavaScript probe, a
 * HEAD request to clients3.google.com every 60 s with a 15 s timeout. One slow or failed probe, to a third party, made
 * the whole app "offline": the bar, every screen's offline state, and every read paused, then all re-read at once.
 * Two changes, neither hides a real loss:
 *   1. The probe asks our own server (lib/query.ts: NetInfo.configure), which is what the app needs to reach.
 *   2. Any HTTP answer from our server is evidence that it is reachable (serverAnswered, from the Supabase client's
 *      fetch). A "connected but unreachable" probe within SERVER_EVIDENCE_MS of such an answer is asked again before it
 *      is shown, like the foreground grace; and an answer while "offline" is shown brings the display back at once.
 *   A lost connection (isConnected false) still shows at once. A failed request is never by itself shown as offline.
 */
export const SERVER_EVIDENCE_MS = 10_000;

/*
 * 0.8.0 (plan §5, A20 issue 2: "You're offline" on reopening the iPhone, with working Wi-Fi). Three changes to the
 * DISPLAY only; the strict signal used immediately before reserving, cancelling and paying is unchanged:
 *   1. Within RESUME_LOSS_GRACE_MS of resuming, even "not connected" (isConnected false) is asked again before it is
 *      shown (iOS can report the link down for a moment while the radio wakes). Outside that window a lost connection
 *      still shows at once.
 *   2. The grace starts on any change away from the background (lib/query.ts), not only on "active".
 *   3. Outside the grace, "connected but unreachable" is shown only after TWO failed checks (the report and one re-ask),
 *      or at once when one of our own requests just failed with no answer and none has answered since.
 */
export const RESUME_LOSS_GRACE_MS = 3_000;

export type NetState = { isConnected: boolean | null; isInternetReachable: boolean | null };

export type ConnectivityDeps = {
  now: () => number;
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
  /** Ask the platform again (NetInfo.refresh). Resolves with the fresh state (also delivered to `report`). */
  refresh: () => Promise<NetState | undefined>;
};

/** Same reading as before 3 Dec: unknown (null) counts as online, only an explicit false is offline. */
export function strictOnline(s: NetState): boolean {
  return s.isConnected !== false && s.isInternetReachable !== false;
}

/**
 * Privacy-safe connection log (test builds show it under Profile → Test tools): only times and the yes/no answers below.
 * No address, no request, no account, nothing typed. Kept in memory, the last LOG_SIZE events; gone when the app closes.
 */
export const LOG_SIZE = 40;
export type ConnEvent = { at: number; ev: "foreground" | "report" | "shown" | "server-recovered" | "server-failed"; connected?: boolean | null; reachable?: boolean | null; online?: boolean };
export type ConnDiagnostics = { shownOnline: boolean; strictOnline: boolean; serverAnswers: number; serverFailures: number; lastServerAnswerAt: number | null; events: ConnEvent[] };

export class Connectivity {
  private log: ConnEvent[] = [];
  private answers = 0;
  private failures = 0;
  private note(e: Omit<ConnEvent, "at">) { this.log.push({ at: this.d.now(), ...e }); if (this.log.length > LOG_SIZE) this.log.shift(); }
  /** For the test-build connection log; never sent anywhere. */
  diagnostics(): ConnDiagnostics {
    return { shownOnline: this.shown, strictOnline: this.strict, serverAnswers: this.answers, serverFailures: this.failures,
      lastServerAnswerAt: Number.isFinite(this.serverOkAt) ? this.serverOkAt : null, events: [...this.log] };
  }
  /** A request to our server failed without an HTTP answer. Counted for the log; evidence for rule 3 (never shown by itself). */
  serverFailed(): void { this.failures++; this.serverFailedAt = this.d.now(); this.note({ ev: "server-failed" }); }
  private serverFailedAt = Number.NEGATIVE_INFINITY;
  /** the last RESUME (not the cold start): rule 1 applies only after the app came back from the background */
  private resumedAt = Number.NEGATIVE_INFINITY;
  private strict = true;
  private shown = true;
  private activeSince: number;
  private serverOkAt = Number.NEGATIVE_INFINITY;
  private timer: unknown = null;
  private seq = 0;
  private round = 0; // the current grace's question; reconnection retires it
  private last: NetState = { isConnected: null, isInternetReachable: null };
  private strictListeners = new Set<(online: boolean) => void>();
  private shownListeners = new Set<(online: boolean) => void>();

  constructor(private d: ConnectivityDeps) {
    this.activeSince = d.now(); // a cold start is a foreground too
  }

  reachableNow(): boolean { return this.strict; }
  shownOnline(): boolean { return this.shown; }

  subscribeReachable(fn: (online: boolean) => void): () => void {
    this.strictListeners.add(fn);
    return () => { this.strictListeners.delete(fn); };
  }
  subscribeShown(fn: (online: boolean) => void): () => void {
    this.shownListeners.add(fn);
    return () => { this.shownListeners.delete(fn); };
  }

  /** Tests only: the resume window over (a plain on/off in the screen tests is a definitive loss, followed at once). */
  __endResumeGrace(): void { this.resumedAt = Number.NEGATIVE_INFINITY; }

  /** The app became active (AppState "active"). */
  foreground(): void {
    this.activeSince = this.d.now();
    this.resumedAt = this.activeSince;
    this.note({ ev: "foreground" });
  }

  /**
   * Our server answered an HTTP request (any status). It is reachable now: a display showing "offline" only because the
   * probe said "unreachable" while connected comes back at once. A lost connection (isConnected false) is not overruled:
   * NetInfo reports the link coming back itself. The strict signal (safeguards) is NetInfo's alone, unchanged.
   */
  serverAnswered(): void {
    this.serverOkAt = this.d.now();
    this.answers++;
    if (!this.shown && this.last.isConnected !== false) { this.note({ ev: "server-recovered" }); this.show(true); }
  }

  /** A NetInfo report. */
  report(s: NetState): void {
    this.seq++;
    this.note({ ev: "report", connected: s.isConnected, reachable: s.isInternetReachable });
    this.take(s);
    if (strictOnline(s)) return;
    const now = this.d.now();
    if (s.isConnected === false) {
      // rule 1: right after resuming, a lost connection is asked again; afterwards it was shown at once (take)
      const lossLeft = this.resumedAt + RESUME_LOSS_GRACE_MS - now;
      if (lossLeft > 0 && this.timer === null) this.timer = this.d.setTimer(() => this.ask(Math.min(REFRESH_DEADLINE_MS, lossLeft)), 0);
      return;
    }
    // asked again before it is shown: right after resuming, or right after our server answered (it contradicts the probe)
    const left = Math.max(this.activeSince + FOREGROUND_GRACE_MS, this.serverOkAt + SERVER_EVIDENCE_MS) - now;
    if (left <= 0) {
      // rule 3: shown at once only with our own evidence (a request with no answer, none answered since)
      if (this.serverFailedAt > this.serverOkAt) return this.show(false);
      if (this.timer !== null) return;                    // the second check is already on its way
      this.timer = this.d.setTimer(() => this.ask(REFRESH_DEADLINE_MS), 0);   // a second check decides
      return;
    }
    if (this.timer !== null) return;                      // already waiting for this grace
    const askIn = Math.max(0, left - REFRESH_DEADLINE_MS);
    this.timer = this.d.setTimer(() => this.ask(left - askIn), askIn);
  }

  /** Record a state: the strict signal at once; online or a lost connection shown at once. */
  private take(s: NetState): void {
    this.last = s;
    const online = strictOnline(s);
    if (online !== this.strict) {
      this.strict = online;
      for (const fn of [...this.strictListeners]) fn(online);
    }
    if (online) return this.show(true);
    // a lost connection: shown at once, except within RESUME_LOSS_GRACE_MS of resuming (rule 1: asked again first)
    if (s.isConnected === false && this.d.now() - this.resumedAt >= RESUME_LOSS_GRACE_MS) return this.show(false);
  }

  /** Ask again; decide when it answers or after `deadline` ms, whichever is first. */
  private ask(deadline: number): void {
    const asked = this.seq;
    const round = ++this.round;
    const settle = (fresh?: NetState) => {
      if (round !== this.round) return;                   // answered already, or retired by a reconnection
      this.round++;
      if (this.timer !== null) { this.d.clearTimer(this.timer); this.timer = null; }
      // An answer is used only if nothing newer arrived while it was pending; otherwise the newer report stands.
      if (fresh && this.seq === asked) this.take(fresh);  // recorded without starting another grace
      if (!strictOnline(this.last)) this.show(false);     // still unreachable, or no answer in time
    };
    this.timer = this.d.setTimer(() => settle(), deadline);
    let answer: Promise<NetState | undefined>;
    try { answer = this.d.refresh(); } catch { answer = Promise.reject(new Error("refresh threw")); }
    void answer.then((fresh) => settle(fresh), () => settle());
  }

  private show(online: boolean): void {
    if (online) {
      this.round++;                                       // a pending question can no longer decide anything
      if (this.timer !== null) { this.d.clearTimer(this.timer); this.timer = null; }
    }
    if (online === this.shown) return;
    this.shown = online;
    this.note({ ev: "shown", online });
    for (const fn of [...this.shownListeners]) fn(online);
  }
}
