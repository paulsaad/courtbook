import { liveDecider, LIVE_POLL_MS } from "./live";

/**
 * WS10 / review 10 Dec: the 3-second live check without needless server load.
 *
 *  - ONE poll per key (account | club | range), however many screens watch it: screens subscribe, the poller asks.
 *  - Never two requests in flight for a key: the next ask is scheduled only after the previous answer (or its
 *    deadline). A slow request delays the next one; it never piles up behind it.
 *  - A request that has not answered within `deadlineMs` is abandoned (its late answer is ignored) and counted as an
 *    error; the next ask waits for the back-off. One abandoned request at a time at most per key: until it settles
 *    the poller does not start another (a hung connection cannot multiply).
 *  - Errors and offline: back-off 3 s → 6 → 12 → 24 → 30 s (cap), back to 3 s after the first good answer.
 *  - App in the background or inactive: no requests at all, no timers. Back to active: one ask at once.
 *  - "unavailable" (server without 0143): that key stops asking; the screens' own periodic re-read remains.
 *  - Last subscriber gone: the key stops; an answer arriving afterwards is ignored.
 *  - Account or club change gives a new key: an answer for the old key never reaches the new screens.
 *  - "refused" (13 Dec, revocation): the server said this account is no longer staff there (closing, suspended,
 *    removed). Every watcher's `onRefused` runs, so an open calendar closes within one poll (about 3 s) instead of at
 *    the next tap; the poll backs off like an error until the screen goes away.
 */
export type VersionAnswer = { kind: "ok"; value: string } | { kind: "error" } | { kind: "unavailable" } | { kind: "refused" };
export type Fetch = (key: string) => Promise<VersionAnswer>;

type Entry = {
  subs: Set<() => void>;
  refusedSubs: Set<() => void>;
  decider: ReturnType<typeof liveDecider>;
  timer: ReturnType<typeof setTimeout> | null;
  inFlight: boolean;          // a request is out (possibly abandoned but not yet settled)
  token: number;              // answers carry the token of their request; an older token is ignored
  failures: number;
  stopped: boolean;           // unavailable, or no subscribers
};

export const MAX_BACKOFF_MS = 30_000;
export const DEADLINE_MS = 10_000;

export function createLivePoller(fetch: Fetch, opts: { every?: number; deadlineMs?: number; active?: boolean } = {}) {
  const every = opts.every ?? LIVE_POLL_MS;
  const deadline = opts.deadlineMs ?? DEADLINE_MS;
  let active = opts.active ?? true;
  const entries = new Map<string, Entry>();
  let requests = 0;

  const delay = (e: Entry) => (e.failures === 0 ? every : Math.min(every * 2 ** e.failures, MAX_BACKOFF_MS));
  const schedule = (key: string, e: Entry, ms: number) => {
    if (e.timer) clearTimeout(e.timer);
    e.timer = null;
    if (e.stopped || !active) return;
    e.timer = setTimeout(() => { e.timer = null; ask(key, e); }, ms);
  };
  const ask = (key: string, e: Entry) => {
    if (e.stopped || !active || e.inFlight) return;
    e.inFlight = true;
    const token = ++e.token;
    requests++;
    let settled = false;
    const giveUp = setTimeout(() => {           // deadline: stop waiting, back off; the request may still settle later
      if (settled || e.token !== token) return;
      e.token++;                                 // its late answer is now stale
      e.failures++;
      // inFlight stays true until it settles: no second request while this one is out
    }, deadline);
    const settle = (a: VersionAnswer) => {
      settled = true;
      clearTimeout(giveUp);
      e.inFlight = false;
      if (e.token !== token) { if (!e.timer) schedule(key, e, delay(e)); return; }   // abandoned: resume after back-off
      if (e.stopped) return;
      if (a.kind === "unavailable") { e.stopped = true; return; }
      if (a.kind === "refused") { e.failures++; [...e.refusedSubs].forEach((f) => f()); }
      else if (a.kind === "error") e.failures++;
      else { e.failures = 0; e.decider.answer({ key, kind: "ok", version: a.value }); }
      schedule(key, e, delay(e));
    };
    fetch(key).then(settle, () => settle({ kind: "error" }));
  };

  return {
    /** Watch a key; `onChange` runs once per version change. Returns the unsubscribe. */
    subscribe(key: string, onChange: () => void, onRefused?: () => void): () => void {
      let e = entries.get(key);
      if (!e) {
        const subs = new Set<() => void>();
        e = { subs, refusedSubs: new Set(), decider: liveDecider(() => subs.forEach((f) => f())), timer: null, inFlight: false, token: 0, failures: 0, stopped: false };
        e.decider.track(key);
        entries.set(key, e);
        const fresh = e;
        fresh.subs.add(onChange);
        if (onRefused) fresh.refusedSubs.add(onRefused);
        ask(key, fresh);
      } else {
        e.subs.add(onChange);
        if (onRefused) e.refusedSubs.add(onRefused);
      }
      const mine = e;
      return () => {
        mine.subs.delete(onChange);
        if (onRefused) mine.refusedSubs.delete(onRefused);
        if (mine.subs.size === 0) {
          mine.stopped = true;
          if (mine.timer) clearTimeout(mine.timer);
          mine.timer = null;
          entries.delete(key);
        }
      };
    },
    /** The app came to the front (true) or left it (false). */
    setActive(v: boolean) {
      if (v === active) return;
      active = v;
      for (const [key, e] of entries) {
        if (!v) { if (e.timer) clearTimeout(e.timer); e.timer = null; }
        else if (!e.stopped) ask(key, e);      // one ask at once (skipped if one is still out)
      }
    },
    /** For tests and measurements. */
    stats() { return { requests, keys: entries.size, inFlight: [...entries.values()].filter((e) => e.inFlight).length }; },
  };
}
