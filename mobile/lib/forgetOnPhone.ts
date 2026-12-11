import * as SecureStore from "expo-secure-store";
import { ChunkedSecureStore } from "./secureStorage";
import { storageKey as reservationKey } from "./pendingReservation";
import { paymentStorageKey } from "./payController";
import { unverifiedKey } from "./unverifiedBookings";

/**
 * WS13 (8 Dec): an account closed from this phone leaves nothing of its own on it. Its per-account records — the
 * pending reservation, the remembered payments, the unverified-booking marks and the welcome flag — are removed once the
 * server has confirmed the closing (the server stays authoritative for anything still in flight: recovery reads it again
 * if the person keeps the account). The phone's own items (push installation, the Near me choice) are not the
 * account's and stay. Best effort: a failure leaves the record, which only that account can ever read.
 */
export type Removers = { chunked: (k: string) => Promise<void>; plain: (k: string) => Promise<void> };
const real: Removers = { chunked: (k) => ChunkedSecureStore.removeItem(k), plain: (k) => SecureStore.deleteItemAsync(k) };

export function accountKeys(userId: string) {
  return {
    chunked: [reservationKey(userId), paymentStorageKey(userId), unverifiedKey(userId)],
    plain: [`welcome-done-${userId.replace(/[^A-Za-z0-9._-]/g, "")}`],
  };
}

/** Removes the account's records; resolves true only if EVERY removal succeeded (a failure leaves a cleanup marker for retry). */
export async function forgetAccountOnPhone(userId: string, r: Removers = real): Promise<boolean> {
  const k = accountKeys(userId);
  let all = true;
  for (const key of k.chunked) { try { await r.chunked(key); } catch { all = false; } }
  for (const key of k.plain) { try { await r.plain(key); } catch { all = false; } }
  return all;
}

/**
 * Final release gate 5 (8 Dec evening): durable cleanup when the app dies between the server committing a close and the
 * phone hearing about it. A per-account marker { userId, at } is written BEFORE the close is sent and removed when the
 * outcome is known. At every start and sign-in, settleClosing() finishes the job:
 *   - the marked account is the signed-in one: ask the server. Closed → its records are removed; open → the marker is
 *     dropped and the records are KEPT (an unresolved reservation of a live account is never deleted); unreadable → wait.
 *   - the marked account is not signed in (its session was revoked by the close, or another account is in): the server
 *     cannot be asked for it. After STALE_MS its records are removed. They are short-lived recovery aids (a reservation
 *     being confirmed, a payment being checked, unverified marks, the welcome flag) and the server stays authoritative
 *     for all of them, so an open account that signs in later loses nothing it cannot read again.
 */
// Review 8 Dec (findings 1, 2): ONE MARKER PER ACCOUNT (`courtbook.closing.v1.<id>`), found through an index of account
// ids (`courtbook.closing-index.v1`), so consecutive deletions on one phone never overwrite each other; a marker is
// cleared only after the account's records were ALL removed, otherwise it stays for the next start.
export const CLOSING_PREFIX = "courtbook.closing.v1.";
export const CLOSING_INDEX = "courtbook.closing-index.v1";
export const STALE_MS = 24 * 3600_000;
export type Marker = { userId: string; at: number };
export type MarkerStore = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; del: (k: string) => Promise<void> };
const realMarker: MarkerStore = { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), del: (k) => SecureStore.deleteItemAsync(k) };
const safeId = (id: string) => id.replace(/[^A-Za-z0-9._-]/g, "");
export const closingKey = (userId: string) => `${CLOSING_PREFIX}${safeId(userId)}`;

async function readIndex(s: MarkerStore): Promise<string[]> {
  try { const v = JSON.parse((await s.get(CLOSING_INDEX)) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; }
  catch { return []; }
}
async function writeIndex(s: MarkerStore, ids: string[]): Promise<void> {
  if (ids.length) await s.set(CLOSING_INDEX, JSON.stringify(ids)); else await s.del(CLOSING_INDEX);
}

// Review 8 Dec night: the index is a read-modify-write of one key, so every index update runs in ONE queue: two updates
// (two deletions, a deletion and a cleanup) can never interleave and drop each other's entry. The app is one process,
// so an in-process queue is the whole of the concurrency.
let indexQueue: Promise<unknown> = Promise.resolve();
function serial<T>(task: () => Promise<T>): Promise<T> {
  const run = indexQueue.then(task, task);
  indexQueue = run.then(() => undefined, () => undefined);
  return run;
}

export async function markClosing(userId: string, now = Date.now(), s: MarkerStore = realMarker): Promise<void> {
  try {
    await s.set(closingKey(userId), JSON.stringify({ userId, at: now } satisfies Marker));
    await serial(async () => { const ids = await readIndex(s); if (!ids.includes(userId)) await writeIndex(s, [...ids, userId]); });
  } catch { /* best effort */ }
}
export async function clearClosing(userId: string, s: MarkerStore = realMarker): Promise<void> {
  try {
    await s.del(closingKey(userId));
    await serial(async () => { const ids = await readIndex(s); if (ids.includes(userId)) await writeIndex(s, ids.filter((x) => x !== userId)); });
  } catch { /* best effort */ }
}
export async function readClosing(userId: string, s: MarkerStore = realMarker): Promise<Marker | null> {
  try {
    const v = JSON.parse((await s.get(closingKey(userId))) ?? "null") as Partial<Marker> | null;
    return v && v.userId === userId && typeof v.at === "number" ? { userId, at: v.at } : null;
  } catch { return null; }
}
/** Every pending marker on the phone (index), plus the signed-in account's own key even if the index was lost. */
export async function pendingClosings(current: string | null, s: MarkerStore = realMarker): Promise<Marker[]> {
  const ids = new Set(await readIndex(s));
  if (current) ids.add(current);
  const out: Marker[] = [];
  for (const id of ids) { const m = await readClosing(id, s); if (m) out.push(m); }
  return out;
}

type Settled = "forgotten" | "kept" | "waiting" | "retry";
/**
 * Settles every pending marker. The signed-in account: asked with ITS OWN token (`statusOf`): closed → records removed,
 * open → marker dropped and records KEPT, unreadable → wait. Any other account: never asked with someone else's token;
 * its records are removed after STALE_MS. A marker is cleared only when the removal fully succeeded ("retry" otherwise).
 */
export async function settleClosing(current: string | null, statusOf: () => Promise<"closed" | "open" | "unknown">,
  d: { now?: number; store?: MarkerStore; forget?: (id: string) => Promise<boolean> } = {}): Promise<Record<string, Settled>> {
  const store = d.store ?? realMarker, forget = d.forget ?? ((id: string) => forgetAccountOnPhone(id));
  const out: Record<string, Settled> = {};
  for (const m of await pendingClosings(current, store)) {
    let remove = false;
    if (m.userId === current) {
      const st = await statusOf();
      if (st === "open") { await clearClosing(m.userId, store); out[m.userId] = "kept"; continue; }
      remove = st === "closed";
    } else remove = (d.now ?? Date.now()) - m.at > STALE_MS;
    if (!remove) { out[m.userId] = "waiting"; continue; }
    let ok = false;
    try { ok = await forget(m.userId); } catch { ok = false; }
    if (ok) { await clearClosing(m.userId, store); out[m.userId] = "forgotten"; } else out[m.userId] = "retry";
  }
  return out;
}
