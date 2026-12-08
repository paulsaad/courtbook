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
