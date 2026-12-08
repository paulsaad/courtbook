/**
 * Delivered notifications in the phone's tray and the app icon badge (plan §3.5, R1).
 *
 *  - Clearing never depends on the count changing (should-fix 3): each delivered notification is compared with what is
 *    known to be read, by key and VERSION: a notice push at rev r is removed only when that notice was read at a rev
 *    ≥ r; a chat push at seq s only when the conversation was read through ≥ s. A newer delivery stays.
 *  - The badge is applied only when its generation `g` is newer than the last one WRITTEN for this account; a sync's
 *    `clear` list is applied always (version-checked), even when its `g` is stale.
 *
 * Overnight review of 6 Dec (ChatGPT §5), corrected here:
 *  - Native writes (badge, dismiss) run one at a time in the order they were accepted (a queue), so a slower write for
 *    generation 10 can never land after generation 11's. Each write waits for the previous one to SETTLE (up to
 *    WRITE_CAP_MS, after which the queue moves on and the case is recorded).
 *  - A generation is recorded as applied only when its write succeeded. A write that fails, returns false or times out
 *    leaves that same generation (or a newer one) free to be applied again.
 *  - The state belongs to one account (`setAccount`): the generation counter starts afresh for each account, a badge
 *    or sync for another account is ignored, a clear only removes the current account's notifications, and a reset for
 *    one account cannot run after the next account's badge (same queue, in order).
 *  - The last written generation is remembered per account across restarts (best effort), so an old sync delivered
 *    after a restart cannot overwrite a newer number; if it cannot be read, the next heartbeat re-bases the badge.
 */
import { nativePush, type Presented } from "./native";
import { parsePush, type ClearItem } from "./payload";

export const WRITE_CAP_MS = 10_000;

export type TrayDeps = {
  presented: () => Promise<Presented[]>;
  dismiss: (id: string) => Promise<void>;
  dismissAll: () => Promise<void>;
  setBadge: (n: number) => Promise<boolean>;
  /** remembered last written generation per account (optional) */
  loadG?: (account: string) => Promise<number | null>;
  saveG?: (account: string, g: number) => Promise<void>;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (t: unknown) => void;
};
const live: TrayDeps = { presented: nativePush.presented, dismiss: nativePush.dismiss, dismissAll: nativePush.dismissAll, setBadge: nativePush.setBadge };

type State = { account: string | null; written: number; accepted: number; loaded: boolean };
let deps: TrayDeps = live;
let state: State = { account: null, written: -1, accepted: -1, loaded: true };
let queue: Promise<unknown> = Promise.resolve();
export const trayConditions = { writeTimedOut: 0, writeFailed: 0 };

export function __setTrayDeps(d: TrayDeps | null) {
  deps = d ?? live;
  state = { account: null, written: -1, accepted: -1, loaded: true };
  queue = Promise.resolve();
  trayConditions.writeTimedOut = 0; trayConditions.writeFailed = 0;
}

/** Runs native work in order; each waits for the previous to settle, at most WRITE_CAP_MS. */
function serial<T>(op: () => Promise<T>): Promise<T> {
  const capped = (p: Promise<unknown>) => new Promise<void>((resolve) => {
    let done = false;
    const t = deps.setTimer?.(() => { if (!done) { done = true; trayConditions.writeTimedOut++; resolve(); } }, WRITE_CAP_MS)
      ?? setTimeout(() => { if (!done) { done = true; trayConditions.writeTimedOut++; resolve(); } }, WRITE_CAP_MS);
    void p.then(() => undefined, () => undefined).then(() => { if (!done) { done = true; (deps.clearTimer ?? ((x: unknown) => clearTimeout(x as ReturnType<typeof setTimeout>)))(t); resolve(); } });
  });
  const prev = queue;
  const run = capped(prev).then(op);
  queue = run.catch(() => undefined);
  return run;
}

/** The account the tray and badge belong to now (null: signed out). A change starts the generations afresh. */
export function setAccount(account: string | null): void {
  if (account === state.account) return;
  state = { account, written: -1, accepted: -1, loaded: !account || !deps.loadG };
  if (account && deps.loadG) {
    const mine = state;
    void deps.loadG(account).then((g) => {
      if (state !== mine) return;
      if (g !== null && g > mine.written) { mine.written = g; mine.accepted = Math.max(mine.accepted, g); }
      mine.loaded = true;
    }, () => { if (state === mine) mine.loaded = true; });
  }
}
export function trayAccount(): string | null { return state.account; }
/** For diagnostics and tests: the tray's own record (no notification content). */
export function traySnapshot(): { account: string | null; written: number; accepted: number } {
  return { account: state.account, written: state.written, accepted: state.accepted };
}

/**
 * Apply a badge for `account` only if its generation is newer than the last one written for that account (or equal
 * to one accepted whose write did not succeed). Returns whether it was written.
 */
export async function applyBadge(badge: number, g: number, account: string | null = state.account): Promise<boolean> {
  if (!account || account !== state.account) return false;            // another account's (or nobody's) badge
  const mine = state;
  if (!(g > mine.written) || g < mine.accepted) return false;          // older than what is written or already queued
  mine.accepted = g;
  return serial(async () => {
    if (state !== mine || g < mine.accepted || !(g > mine.written)) return false;   // overtaken while queued
    let ok = false;
    try { ok = await deps.setBadge(badge); } catch { ok = false; }
    if (!ok) { trayConditions.writeFailed++; return false; }
    if (state === mine && g > mine.written) {
      mine.written = g;
      if (deps.saveG) void deps.saveG(account, g).catch(() => {});
    }
    return true;
  });
}

/** The badge from the in-app counts (app in front): written in the same queue, without moving the generation. */
export async function setBadgeFromCounts(count: number, account: string | null): Promise<boolean> {
  if (!account || account !== state.account) return false;
  const mine = state;
  return serial(async () => {
    if (state !== mine) return false;
    try { return await deps.setBadge(count); } catch { return false; }
  });
}

/** Remove the current account's delivered notifications that these read facts cover (R1: never a newer version). */
export async function clearRead(items: ClearItem[], account: string | null = state.account): Promise<number> {
  if (items.length === 0 || !account || account !== state.account) return 0;
  const notices = new Map<string, number>(), chats = new Map<string, number>();
  for (const i of items) {
    if ("n" in i) notices.set(i.n, Math.max(notices.get(i.n) ?? -1, i.r));
    else chats.set(i.c, Math.max(chats.get(i.c) ?? -1, i.s));
  }
  const mine = state;
  return serial(async () => {
    if (state !== mine) return 0;
    let removed = 0;
    for (const shown of await deps.presented()) {
      const p = parsePush(shown.data);
      if (!p || p.t === "r" || p.p !== account) continue;               // only this account's notifications
      const covered = p.t === "n" ? (notices.get(p.id) ?? -1) >= p.r : (chats.get(p.m) ?? -1) >= p.s;
      if (covered) { await deps.dismiss(shown.identifier); removed++; }
    }
    return removed;
  });
}

/** Delivered notifications that belong to another account than the current one (a late push after a switch): removed. */
export async function clearOtherAccounts(): Promise<void> {
  const mine = state;
  await serial(async () => {
    if (state !== mine) return;
    for (const shown of await deps.presented()) {
      const p = parsePush(shown.data);
      if (!p || p.p !== mine.account) await deps.dismiss(shown.identifier);
    }
  });
}

/**
 * Sign-out or account switch: the tray emptied and the badge 0, in the queue, then the state belongs to `next`. Work
 * queued for `next` afterwards (its badge) always runs after this reset.
 */
export async function resetTray(next: string | null = null): Promise<void> {
  setAccount(null);
  const p = serial(async () => {
    try { await deps.dismissAll(); } catch { /* best effort */ }
    try { await deps.setBadge(0); } catch { /* best effort */ }
  });
  setAccount(next);
  await p;
}
