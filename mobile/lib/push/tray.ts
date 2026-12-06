/**
 * Delivered notifications in the phone's tray and the app icon badge (plan §3.5, R1).
 *
 *  - Clearing never depends on the count changing (should-fix 3): each delivered notification is compared with what is
 *    known to be read, by key and VERSION: a notice push at rev r is removed only when that notice was read at a rev
 *    ≥ r; a chat push at seq s only when the conversation was read through ≥ s. A newer delivery stays.
 *  - The badge is applied only when its generation `g` is newer than the last applied (an older, late sync never
 *    overwrites a newer number). A sync's `clear` list is applied ALWAYS, version-checked, even when its `g` is stale.
 *  - Sign-out or switch: every delivered notification removed and the badge set to 0.
 */
import { nativePush, type Presented } from "./native";
import { parsePush, type ClearItem } from "./payload";

export type TrayDeps = {
  presented: () => Promise<Presented[]>;
  dismiss: (id: string) => Promise<void>;
  dismissAll: () => Promise<void>;
  setBadge: (n: number) => Promise<boolean>;
};
const live: TrayDeps = { presented: nativePush.presented, dismiss: nativePush.dismiss, dismissAll: nativePush.dismissAll, setBadge: nativePush.setBadge };

let lastG = -1;
let deps: TrayDeps = live;
export function __setTrayDeps(d: TrayDeps | null) { deps = d ?? live; lastG = -1; }

/** Apply a badge only if its generation is newer than the last one applied. */
export async function applyBadge(badge: number, g: number): Promise<boolean> {
  if (!(g > lastG)) return false;
  lastG = g;
  await deps.setBadge(badge);
  return true;
}

/** Remove delivered notifications that these read facts cover (R1: never a newer version). */
export async function clearRead(items: ClearItem[]): Promise<number> {
  if (items.length === 0) return 0;
  const notices = new Map<string, number>(), chats = new Map<string, number>();
  for (const i of items) {
    if ("n" in i) notices.set(i.n, Math.max(notices.get(i.n) ?? -1, i.r));
    else chats.set(i.c, Math.max(chats.get(i.c) ?? -1, i.s));
  }
  let removed = 0;
  for (const shown of await deps.presented()) {
    const p = parsePush(shown.data);
    if (!p || p.t === "r") continue;
    const covered = p.t === "n" ? (notices.get(p.id) ?? -1) >= p.r : (chats.get(p.m) ?? -1) >= p.s;
    if (covered) { await deps.dismiss(shown.identifier); removed++; }
  }
  return removed;
}

/** Delivered notifications that belong to another account than this one (a late push after a switch): removed. */
export async function clearOtherAccounts(me: string | null): Promise<void> {
  for (const shown of await deps.presented()) {
    const p = parsePush(shown.data);
    if (!p || p.p !== me) await deps.dismiss(shown.identifier);
  }
}

/** Sign-out or account switch: the tray emptied and the badge 0; the next account starts with a fresh generation. */
export async function resetTray(): Promise<void> {
  lastG = -1;
  await deps.dismissAll();
  await deps.setBadge(0);
}
