/**
 * The website's "seen" engine (0.8.0 plan §2.2–§2.4, rules R1–R3). Framework-free, so every rule is unit-tested with fake
 * timers; `Seen.tsx` connects it to IntersectionObserver, page visibility, focus and the browser session.
 *
 *  - A notice is queued for marking only after its content has been in a visible zone, with the page active, for SEEN_MS
 *    without interruption. The timer is bound to the exact (id, rev): a refreshed version starts from zero (R1, R2).
 *  - Hiding, blur, scrolling away, a refreshed version and stop() cancel the timer at once (R2).
 *  - Marks are batched and single-flight. Before every send the browser's account is re-checked; another account (or
 *    none) stops the tracker for good and sends nothing (R2).
 *  - A failed send is retried at 2, 8 and 30 s while the page stays active, then parked until the next trigger: the
 *    content shown again, or the page becoming active again. Never a loop (R3).
 *  - Only the exact versions that were shown are sent (mark_notices_read_v). A version the server reports as stale stays
 *    unread there, and is not retried (R1).
 */
import { keyOf, RETRY_MS, SEEN_MS, type ReadVia, type SeenItem } from "./readRules";

export type SendResult = { ok: true; stale: string[] } | { ok: false };
export type TrackerDeps = {
  userId: string;
  readVia: ReadVia;
  send: (items: SeenItem[], via: ReadVia) => Promise<SendResult>;
  /** the browser session's account now (never cached): checked before every send */
  currentUser: () => Promise<string | null>;
  /** the versions the server marked (not the stale ones) */
  onMarked?: (items: SeenItem[]) => void;
  timers?: { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void };
  now?: () => number;
};

const MAX_BATCH = 200;   // mark_notices_read_v's limit

export class SeenTracker {
  private zones = new Map<string, { items: SeenItem[]; visible: boolean }>();
  private timers = new Map<string, { h: unknown; due: number }>();   // key -> its SEEN_MS timer
  private done = new Set<string>();              // marked, stale or unknown: never sent again
  private queue = new Map<string, SeenItem>();
  private parked = new Set<string>();            // gave up after the retries: waits for the next trigger
  private inflight = false;
  private attempt = 0;
  private retryTimer: unknown = null;
  private active = false;
  private stopped = false;
  private readonly t: NonNullable<TrackerDeps["timers"]>;
  private readonly now: () => number;

  constructor(private readonly deps: TrackerDeps) {
    this.t = deps.timers ?? { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
    this.now = deps.now ?? (() => Date.now());
  }

  /** The items whose content this zone shows (replaces the previous list). */
  setZone(zone: string, items: SeenItem[]): void {
    if (this.stopped) return;
    const z = this.zones.get(zone);
    this.zones.set(zone, { items: [...items], visible: z?.visible ?? false });
    this.evaluate();
  }

  removeZone(zone: string): void {
    if (this.stopped) return;
    this.zones.delete(zone);
    this.evaluate();
  }

  /** At least VISIBLE_RATIO of the zone on screen (from the IntersectionObserver). */
  setVisible(zone: string, visible: boolean): void {
    if (this.stopped) return;
    const z = this.zones.get(zone) ?? { items: [], visible: false };
    if (visible && !z.visible) for (const i of z.items) this.parked.delete(keyOf(i));   // shown again: a new trigger
    this.zones.set(zone, { ...z, visible });
    this.evaluate();
  }

  /** document.visibilityState === "visible" and the window focused. */
  setActive(active: boolean): void {
    if (this.stopped) return;
    if (active && !this.active) this.parked.clear();   // the page active again: a new trigger
    this.active = active;
    if (!active) this.parkQueue();                     // no retries while hidden or blurred
    this.evaluate();
  }

  /** Sign-out, account change, navigation, unmount: nothing more is timed or sent. */
  stop(): void {
    this.stopped = true;
    for (const { h } of this.timers.values()) this.t.clear(h);
    this.timers.clear();
    if (this.retryTimer) this.t.clear(this.retryTimer);
    this.retryTimer = null;
    this.queue.clear();
  }

  /** For tests and diagnostics: the keys being timed. */
  timing(): string[] { return [...this.timers.keys()].sort(); }

  private shownNow(): Map<string, SeenItem> {
    const shown = new Map<string, SeenItem>();
    if (!this.active) return shown;
    for (const z of this.zones.values()) if (z.visible) for (const i of z.items) shown.set(keyOf(i), i);
    return shown;
  }

  private evaluate(): void {
    const shown = this.shownNow();
    for (const [k, { h }] of this.timers) if (!shown.has(k)) { this.t.clear(h); this.timers.delete(k); }   // R2: cancel at once
    for (const [k] of shown) {
      if (this.timers.has(k) || this.done.has(k) || this.queue.has(k) || this.parked.has(k)) continue;
      this.timers.set(k, { due: this.now() + SEEN_MS, h: this.t.set(() => this.due(), SEEN_MS) });
    }
  }

  /** A timer ended: every shown notice whose full second has passed is queued (so notices shown together are marked in
   *  one call), then sent. */
  private due(): void {
    if (this.stopped) return;
    const shown = this.shownNow(), now = this.now();
    for (const [k, { h, due }] of this.timers) {
      if (due > now) continue;
      this.t.clear(h);
      this.timers.delete(k);
      const item = shown.get(k);
      if (item) this.queue.set(k, item);
    }
    void this.flush();
  }

  private parkQueue(): void {
    if (this.retryTimer) { this.t.clear(this.retryTimer); this.retryTimer = null; }
    if (this.inflight) return;   // the answer decides; a failure then parks
    for (const k of this.queue.keys()) this.parked.add(k);
    this.queue.clear();
    this.attempt = 0;
  }

  private async flush(): Promise<void> {
    if (this.inflight || this.stopped || this.retryTimer || this.queue.size === 0) return;
    this.inflight = true;
    const batch = [...this.queue.values()].slice(0, MAX_BATCH);
    let who: string | null = null;
    try { who = await this.deps.currentUser(); } catch { who = null; }
    if (this.stopped) { this.inflight = false; return; }
    if (who !== this.deps.userId) { this.inflight = false; this.stop(); return; }   // another account: never mark
    let res: SendResult;
    try { res = await this.deps.send(batch, this.deps.readVia); } catch { res = { ok: false }; }
    this.inflight = false;
    if (this.stopped) return;
    if (res.ok) {
      const stale = new Set(res.stale);
      for (const i of batch) { this.queue.delete(keyOf(i)); this.done.add(keyOf(i)); }
      this.attempt = 0;
      const marked = batch.filter((i) => !stale.has(i.id));
      if (marked.length) this.deps.onMarked?.(marked);
      void this.flush();
      return;
    }
    this.attempt += 1;
    if (this.attempt > RETRY_MS.length || !this.active) { this.parkQueue(); return; }
    this.retryTimer = this.t.set(() => {
      this.retryTimer = null;
      if (!this.active) { this.parkQueue(); return; }
      void this.flush();
    }, RETRY_MS[this.attempt - 1]);
  }
}
