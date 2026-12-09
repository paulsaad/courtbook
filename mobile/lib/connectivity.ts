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

export class Connectivity {
  private strict = true;
  private shown = true;
  private activeSince: number;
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

  /** The app became active (AppState "active"). */
  foreground(): void {
    this.activeSince = this.d.now();
  }

  /** A NetInfo report. */
  report(s: NetState): void {
    this.seq++;
    this.take(s);
    if (strictOnline(s) || s.isConnected === false) return;
    const left = this.activeSince + FOREGROUND_GRACE_MS - this.d.now();
    if (left <= 0) return this.show(false);               // unreachable while in use: no grace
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
    if (s.isConnected === false) return this.show(false); // a lost connection: no grace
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
    for (const fn of [...this.shownListeners]) fn(online);
  }
}
