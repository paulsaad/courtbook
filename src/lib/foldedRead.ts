/**
 * Unread counts on the website (0.8.0 plan §2.3 R3, §2.4 item 4): every trigger (return to the page, `online`, Realtime
 * SUBSCRIBED or a change, a local mark, the 30 s poll) asks for a read; triggers are FOLDED: at most one read in flight,
 * and a trigger during a read gives exactly one follow-up read, never a queue. A failed read keeps the last valid counts
 * (the caller does not overwrite them) and is retried once after 5 s, by a single timer that is replaced, never stacked,
 * and only while the page is visible; after that the normal poll applies.
 */
export const COUNT_RETRY_MS = 5000;

type Timers = { set: (f: () => void, ms: number) => unknown; clear: (h: unknown) => void };

export function foldedReader(read: () => Promise<boolean>, opts: { visible?: () => boolean; retryMs?: number; timers?: Timers } = {}) {
  const t: Timers = opts.timers ?? { set: (f, ms) => setTimeout(f, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };
  const visible = opts.visible ?? (() => typeof document === "undefined" || document.visibilityState === "visible");
  let inflight = false, again = false, stopped = false, retry: unknown = null, retrying = false;
  const clearRetry = () => { if (retry) { t.clear(retry); retry = null; } };
  async function run(): Promise<void> {
    const wasRetry = retrying;
    retrying = false;
    inflight = true;
    let ok = false;
    try { ok = await read(); } catch { ok = false; }
    inflight = false;
    if (stopped) return;
    if (again) { again = false; void run(); return; }   // one follow-up for every trigger that came during the read
    if (!ok && !wasRetry) {   // one retry; if that fails too, the normal poll takes over
      clearRetry();
      retry = t.set(() => { retry = null; if (visible()) { retrying = true; trigger(); } }, opts.retryMs ?? COUNT_RETRY_MS);
    }
  }
  function trigger(): void {
    if (stopped) return;
    if (inflight) { again = true; return; }
    clearRetry();
    void run();
  }
  return { trigger, stop: () => { stopped = true; clearRetry(); } };
}
