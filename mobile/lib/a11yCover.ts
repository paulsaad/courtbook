import { useEffect, useSyncExternalStore } from "react";

/**
 * WS9 (13 Dec): a full-screen cover drawn over the app (age gate, welcome step) must hide the app behind it from screen
 * readers. `accessibilityViewIsModal` does that on iOS only; on Android TalkBack could still focus, and activate, the
 * screens underneath. A cover registers while it is shown; the root layout hides the screens while any cover is up.
 */
let count = 0;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };

/** Call in a cover component while the cover is rendered. */
export function useCoverShown(): void {
  useEffect(() => { count++; emit(); return () => { count--; emit(); }; }, []);
}

/** Whether any cover is up (the screens behind it are then hidden from screen readers). */
export function useCovered(): boolean {
  return useSyncExternalStore(subscribe, () => count > 0, () => false);
}
