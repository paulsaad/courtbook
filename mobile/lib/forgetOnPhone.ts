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

export async function forgetAccountOnPhone(userId: string, r: Removers = real): Promise<void> {
  const k = accountKeys(userId);
  for (const key of k.chunked) { try { await r.chunked(key); } catch { /* best effort */ } }
  for (const key of k.plain) { try { await r.plain(key); } catch { /* best effort */ } }
}

/**
 * Final release gate 5 (8 Dec evening): durable cleanup when the app dies between the server committing a close and the
 * phone hearing about it. A phone-level marker { userId, at } is written BEFORE the close is sent and removed when the
 * outcome is known. At every start and sign-in, settleClosing() finishes the job:
 *   - the marked account is the signed-in one: ask the server. Closed → its records are removed; open → the marker is
 *     dropped and the records are KEPT (an unresolved reservation of a live account is never deleted); unreadable → wait.
 *   - the marked account is not signed in (its session was revoked by the close, or another account is in): the server
 *     cannot be asked for it. After STALE_MS its records are removed. They are short-lived recovery aids (a reservation
 *     being confirmed, a payment being checked, unverified marks, the welcome flag) and the server stays authoritative
 *     for all of them, so an open account that signs in later loses nothing it cannot read again.
 */
export const CLOSING_KEY = "courtbook.closing.v1";
export const STALE_MS = 24 * 3600_000;
export type Marker = { userId: string; at: number };
export type MarkerStore = { get: (k: string) => Promise<string | null>; set: (k: string, v: string) => Promise<void>; del: (k: string) => Promise<void> };
const realMarker: MarkerStore = { get: (k) => SecureStore.getItemAsync(k), set: (k, v) => SecureStore.setItemAsync(k, v), del: (k) => SecureStore.deleteItemAsync(k) };

export async function markClosing(userId: string, now = Date.now(), s: MarkerStore = realMarker): Promise<void> {
  try { await s.set(CLOSING_KEY, JSON.stringify({ userId, at: now } satisfies Marker)); } catch { /* best effort */ }
}
export async function clearClosing(s: MarkerStore = realMarker): Promise<void> {
  try { await s.del(CLOSING_KEY); } catch { /* best effort */ }
}
export async function readClosing(s: MarkerStore = realMarker): Promise<Marker | null> {
  try {
    const v = JSON.parse((await s.get(CLOSING_KEY)) ?? "null") as Partial<Marker> | null;
    return v && typeof v.userId === "string" && typeof v.at === "number" ? { userId: v.userId, at: v.at } : null;
  } catch { return null; }
}
/** `statusOf` asks the server about the SIGNED-IN account only (its own token); never called for another account. */
export async function settleClosing(current: string | null, statusOf: () => Promise<"closed" | "open" | "unknown">,
  d: { now?: number; store?: MarkerStore; forget?: (id: string) => Promise<void> } = {}): Promise<"none" | "forgotten" | "kept" | "waiting"> {
  const store = d.store ?? realMarker, forget = d.forget ?? ((id: string) => forgetAccountOnPhone(id));
  const m = await readClosing(store);
  if (!m) return "none";
  if (current === m.userId) {
    const s = await statusOf();
    if (s === "closed") { await forget(m.userId); await clearClosing(store); return "forgotten"; }
    if (s === "open") { await clearClosing(store); return "kept"; }
    return "waiting";
  }
  if ((d.now ?? Date.now()) - m.at > STALE_MS) { await forget(m.userId); await clearClosing(store); return "forgotten"; }
  return "waiting";
}
