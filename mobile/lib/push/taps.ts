import { parsePush, pushTarget, type PushTarget } from "./payload";

/**
 * Notification taps (plan §3.3; overnight review §6). A tap only NAVIGATES: it never reserves, confirms, cancels, pays,
 * accepts, declines, deletes or marks anything read.
 *
 * One response is handled once: the same response can reach the app both through the response listener and through
 * the cold-start API, and the cold-start API keeps returning the last response at every later launch unless it is
 * cleared. Each response is identified by its notification and action; a handled one is ignored, and the stored last
 * response is cleared after handling, so an old tap can never redirect the person again at the next launch.
 */
export type TapResponse = { notification: { request: { identifier: string; content: { data: unknown } }; date?: number }; actionIdentifier?: string };
const handled = new Set<string>();
const MAX_REMEMBERED = 200;
export function __resetTaps() { handled.clear(); }

export const tapKey = (r: TapResponse) => `${r.notification.request.identifier}|${r.actionIdentifier ?? "default"}|${r.notification.date ?? 0}`;

/** Returns where it navigated, or null when this response was already handled. */
export function handleTap(r: TapResponse, me: string | null, navigate: (t: PushTarget) => void, clearLast: () => void): PushTarget | null {
  const key = tapKey(r);
  if (handled.has(key)) { clearLast(); return null; }
  handled.add(key);
  if (handled.size > MAX_REMEMBERED) handled.delete(handled.values().next().value as string);
  const target = pushTarget(parsePush(r.notification.request.content.data), me);
  navigate(target);
  clearLast();
  return target;
}
