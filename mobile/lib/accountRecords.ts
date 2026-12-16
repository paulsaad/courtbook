import * as Application from "expo-application";
import * as SecureStore from "expo-secure-store";
import { ChunkedSecureStore } from "./secureStorage";
import { BACKEND_REF, legacyRecordsAreOurs } from "./backendIdentity";
import { accountKeys, closingIndexKey, closingMarkerKey, legacyAccountKeys } from "./accountKeys";

/**
 * Per-database bookkeeping of the accounts that kept records on this phone (closed test, 16 Dec), so that a change of
 * database can remove another database's records without guessing account ids, and records written before keys
 * carried the database are moved under the qualified key ONLY when they are this database's own.
 */
export const DESK_INDEX = "matchslot.desk.index";   // = lib/desk/context.tsx INDEX
export const accountsIndexKey = (ref: string) => `matchslot.accounts.v1.${ref}`;
export type RecordStore = {
  getChunked(k: string): Promise<string | null>; setChunked(k: string, v: string): Promise<void>; removeChunked(k: string): Promise<void>;
  getPlain(k: string): Promise<string | null>; setPlain(k: string, v: string): Promise<void>; removePlain(k: string): Promise<void>;
};
export const realRecords: RecordStore = {
  getChunked: (k) => ChunkedSecureStore.getItem(k), setChunked: (k, v) => ChunkedSecureStore.setItem(k, v), removeChunked: (k) => ChunkedSecureStore.removeItem(k),
  getPlain: (k) => SecureStore.getItemAsync(k), setPlain: (k, v) => SecureStore.setItemAsync(k, v), removePlain: (k) => SecureStore.deleteItemAsync(k),
};

export async function readAccounts(ref: string, s: RecordStore = realRecords): Promise<string[]> {
  try { const v = JSON.parse((await s.getPlain(accountsIndexKey(ref))) ?? "[]"); return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []; }
  catch { return []; }
}

/**
 * At every sign-in and start with a session: remember the account under THIS database, then move its pre-qualification
 * records under the qualified keys if (and only if) they are this database's. Copy first, then delete the old key, and
 * never overwrite a qualified record: an interruption at any point is completed by the next run.
 */
export async function settleAccountRecords(userId: string, d: { s?: RecordStore; ref?: string; ours?: boolean } = {}): Promise<"moved" | "kept" | "ignored"> {
  const s = d.s ?? realRecords, ref = d.ref ?? BACKEND_REF;
  const ours = d.ours ?? legacyRecordsAreOurs(Application.applicationId, ref);
  const list = await readAccounts(ref, s);
  if (!list.includes(userId)) await s.setPlain(accountsIndexKey(ref), JSON.stringify([...list, userId]));
  if (!ours) return "ignored";                       // e.g. the closed test: old keys would be the live app's; never read
  const now = accountKeys(userId, ref), old = legacyAccountKeys(userId);
  let moved = false;
  for (let i = 0; i < old.chunked.length; i++) {
    const v = await s.getChunked(old.chunked[i]);
    if (v === null) continue;
    if ((await s.getChunked(now.chunked[i])) === null) await s.setChunked(now.chunked[i], v);
    await s.removeChunked(old.chunked[i]); moved = true;
  }
  for (let i = 0; i < old.plain.length; i++) {
    const v = await s.getPlain(old.plain[i]);
    if (v === null) continue;
    if ((await s.getPlain(now.plain[i])) === null) await s.setPlain(now.plain[i], v);
    await s.removePlain(old.plain[i]); moved = true;
  }
  // closing markers written before the change (lib/forgetOnPhone.ts): moved with their index, same copy-then-delete order
  try {
    const oldIdx: unknown = JSON.parse((await s.getPlain(LEGACY_CLOSING_INDEX)) ?? "null");
    if (Array.isArray(oldIdx)) {
      const ids = oldIdx.filter((x): x is string => typeof x === "string");
      const curRaw: unknown = JSON.parse((await s.getPlain(closingIndexKey(ref))) ?? "[]");
      const cur = new Set(Array.isArray(curRaw) ? curRaw.filter((x): x is string => typeof x === "string") : []);
      for (const id of ids) {
        const m = await s.getPlain(`${LEGACY_CLOSING_PREFIX}${id.replace(/[^A-Za-z0-9._-]/g, "")}`);
        if (m !== null && (await s.getPlain(closingMarkerKey(id, ref))) === null) await s.setPlain(closingMarkerKey(id, ref), m);
        if (m !== null) cur.add(id);
      }
      await s.setPlain(closingIndexKey(ref), JSON.stringify([...cur]));
      for (const id of ids) await s.removePlain(`${LEGACY_CLOSING_PREFIX}${id.replace(/[^A-Za-z0-9._-]/g, "")}`);
      await s.removePlain(LEGACY_CLOSING_INDEX); moved = true;
    }
  } catch { /* retried at the next sign-in */ }
  return moved ? "moved" : "kept";
}
const LEGACY_CLOSING_PREFIX = "courtbook.closing.v1.", LEGACY_CLOSING_INDEX = "courtbook.closing-index.v1";

/** Removes every record this phone keeps for another database's accounts; true only if all of it went. */
export async function forgetDatabase(ref: string, s: RecordStore = realRecords): Promise<boolean> {
  let all = true;
  for (const id of await readAccounts(ref, s)) {
    const k = accountKeys(id, ref);
    for (const key of k.chunked) { try { await s.removeChunked(key); } catch { all = false; } }
    for (const key of k.plain) { try { await s.removePlain(key); } catch { all = false; } }
    for (const key of [closingMarkerKey(id, ref)]) { try { await s.removePlain(key); } catch { all = false; } }
  }
  // unconfirmed desk walk-ins (lib/desk/context.tsx keeps their keys in one index; their scope carries the database)
  try {
    const idx: unknown = JSON.parse((await s.getChunked(DESK_INDEX)) ?? "[]");
    const keys = Array.isArray(idx) ? idx.filter((k): k is string => typeof k === "string") : [];
    const gone = keys.filter((k) => k.includes(`${ref}.`));
    for (const k of gone) await s.removeChunked(k);
    if (gone.length) await s.setChunked(DESK_INDEX, JSON.stringify(keys.filter((k) => !gone.includes(k))));
  } catch { all = false; }
  if (all) { try { await s.removePlain(closingIndexKey(ref)); await s.removePlain(accountsIndexKey(ref)); } catch { all = false; } }
  return all;
}
