/**
 * The count reads (lib/activity.ts) tell the Realtime watcher (lib/activityRealtime.ts) whether they reached the server.
 * Separate module, so neither imports the other's internals. One watcher at a time (one signed-in account): a newer
 * listener replaces an older one, and an old watcher's unsubscribe never removes a newer listener.
 */
type Listener = (ok: boolean) => void;
let current: Listener | null = null;

export function setCountReadListener(fn: Listener): () => void {
  current = fn;
  return () => { if (current === fn) current = null; };
}

export function reportCountRead(ok: boolean): void {
  try { current?.(ok); } catch { /* never let the watcher break a count read */ }
}
