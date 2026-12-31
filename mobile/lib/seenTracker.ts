/**
 * Read rules, Option A (Paul, 6 Dec; 0.8.0 plan §2.2–2.3). A notice is marked read ONLY when the content it is about has
 * been on screen: at least half visible, for SEEN_MS, with the screen focused, the app in front and the same account.
 * Opening a screen marks nothing by itself.
 *
 *  - R1, version safety: a timer belongs to the (id, rev) on screen when it started. A notice refreshed meanwhile (a
 *    newer rev) restarts from zero for the new version; only exact (id, rev) pairs are sent; a newer version that arrives
 *    during the call stays unread (the server answers `stale`, and lib/activity.ts's cache update is exact).
 *  - R2, foreground only: timers run only while the screen is active (focused AND the app in front) and the account is
 *    the one the screen was opened for. Background, inactive, blur, scrolling away, an account switch or unmount cancel
 *    them at once; a later return starts from zero. Nothing is marked from a cached list after a return: the content
 *    must be shown again.
 *  - R3, bounded: one send at a time per screen (single-flight); a failed send is retried after 2, 8 and 30 s while the
 *    screen stays active, then stops until the next trigger (another notice seen, or the screen shown again).
 *  - A notice whose kind has no content on this screen (region null) is never marked here.
 *
 * Pure (timers, clock and the send are injected), so every rule is unit-tested without React.
 */
export const SEEN_MS = 1_000;
export const SEEN_FRACTION = 0.5;
export const SEND_RETRY_MS = [2_000, 8_000, 30_000] as const;

export type ScreenNotice = { id: string; rev: number; region: string | null };
export type SendResult = "ok" | "failed";
export type SeenDeps = {
  setTimer: (fn: () => void, ms: number) => unknown;
  clearTimer: (t: unknown) => void;
  /** sends exactly these (id, rev); "ok" only when the server answered */
  send: (items: { id: string; rev: number }[]) => Promise<SendResult>;
  /** the signed-in account now */
  account: () => string | null;
  /** called when the set of "new" notices (unread when their content first appeared, this visit) changes */
  onNew?: (ids: ReadonlySet<string>) => void;
};

const key = (n: { id: string; rev: number }) => `${n.id}@${n.rev}`;

export class SeenTracker {
  private notices = new Map<string, ScreenNotice>();        // by id: the version currently on screen
  private visible = new Map<string, number>();              // region → visible fraction
  private active = false;
  private disposed = false;
  private timers = new Map<string, unknown>();              // key(id@rev) → timer
  private queue = new Map<string, { id: string; rev: number }>();
  private sent = new Set<string>();                         // id@rev sent and answered ok (never sent again)
  private inFlight = false;
  private failures = 0;
  private retry: unknown = null;
  private fresh = new Set<string>();                        // ids unread when their content first appeared this visit

  constructor(private readonly owner: string, private readonly d: SeenDeps) {}

  /** The screen's unread notices, each with the region that shows its content (null: none on this screen). */
  setNotices(list: ScreenNotice[]): void {
    if (this.disposed) return;
    const next = new Map(list.map((n) => [n.id, n]));
    for (const [id, old] of this.notices) {
      const now = next.get(id);
      // gone (read elsewhere) or refreshed (a newer rev): the old version's timer and queue entry are dropped
      if (!now || now.rev !== old.rev || now.region !== old.region) {
        this.cancel(key(old));
        this.queue.delete(key(old));
      }
    }
    this.notices = next;
    this.evaluate();
  }

  /** A region's visible fraction (0..1) inside the screen's viewport. */
  setRegion(region: string, fraction: number): void {
    if (this.disposed) return;
    this.visible.set(region, fraction);
    this.evaluate();
  }

  /** Screen focused AND app in front. */
  setActive(active: boolean): void {
    if (this.disposed) return;
    this.active = active;
    if (!active) {
      for (const k of [...this.timers.keys()]) this.cancel(k);   // R2: cancelled at once, restart from zero later
      if (this.retry !== null) { this.d.clearTimer(this.retry); this.retry = null; }
      this.visible.clear();                                       // R2: the content must be shown again after a return
      return;
    }
    this.failures = 0;
    this.evaluate();
    this.flush();
  }

  /** Ids unread when their content first appeared on this visit ("New" label, emerald edge). */
  newIds(): ReadonlySet<string> { return this.fresh; }

  dispose(): void {
    this.disposed = true;
    for (const k of [...this.timers.keys()]) this.cancel(k);
    if (this.retry !== null) { this.d.clearTimer(this.retry); this.retry = null; }
    this.queue.clear();
  }

  private ok(): boolean {
    return !this.disposed && this.active && this.d.account() === this.owner;
  }

  private shown(n: ScreenNotice): boolean {
    return n.region !== null && (this.visible.get(n.region) ?? 0) >= SEEN_FRACTION;
  }

  private cancel(k: string): void {
    const t = this.timers.get(k);
    if (t !== undefined) { this.d.clearTimer(t); this.timers.delete(k); }
  }

  private evaluate(): void {
    if (this.disposed) return;
    if (this.d.account() !== this.owner) {                       // another account: nothing runs for this screen
      for (const k of [...this.timers.keys()]) this.cancel(k);
      this.queue.clear();
      return;
    }
    let changed = false;
    for (const n of this.notices.values()) {
      const k = key(n);
      if (this.sent.has(k) || this.queue.has(k)) continue;
      const on = this.active && this.shown(n);
      if (on && !this.fresh.has(n.id)) { this.fresh.add(n.id); changed = true; }
      if (on && !this.timers.has(k)) {
        this.timers.set(k, this.d.setTimer(() => this.elapsed(n), SEEN_MS));
      } else if (!on) this.cancel(k);
    }
    if (changed) this.d.onNew?.(this.fresh);
  }

  private elapsed(n: ScreenNotice): void {
    const k = key(n);
    this.timers.delete(k);
    const current = this.notices.get(n.id);
    // still this exact version, still shown, still active, still the same account
    if (!this.ok() || !current || current.rev !== n.rev || !this.shown(current)) return;
    this.queue.set(k, { id: n.id, rev: n.rev });
    if (this.retry === null && !this.inFlight) this.failures = 0;   // a new notice seen is a new trigger (R3)
    this.flush();
  }

  private flush(): void {
    if (this.inFlight || this.queue.size === 0 || !this.ok() || this.retry !== null) return;
    const batch = [...this.queue.values()];
    this.inFlight = true;
    void this.d.send(batch).then((r) => r, () => "failed" as const).then((r) => {
      this.inFlight = false;
      if (this.disposed) return;
      if (r === "ok") {
        for (const i of batch) { this.sent.add(key(i)); this.queue.delete(key(i)); }
        this.failures = 0;
      } else if (this.failures < SEND_RETRY_MS.length && this.ok()) {
        const wait = SEND_RETRY_MS[this.failures++];
        this.retry = this.d.setTimer(() => { this.retry = null; this.flush(); }, wait);
        return;
      }
      // after the third failure: stop; the queue waits for the next trigger (another notice, or the screen again)
      if (r === "ok") this.flush();
    });
  }
}
