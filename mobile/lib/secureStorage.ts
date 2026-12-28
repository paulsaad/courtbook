import * as SecureStore from "expo-secure-store";

/**
 * SecureStore refuses to store values much over 2 KB, and a Supabase session
 * (access token + refresh token + user object) is routinely larger than that.
 * Storing it whole appears to work and then fails to come back after the app is
 * killed — which is exactly the thing the sign-in test is meant to prove.
 * So the value is split into numbered chunks, with a header recording the count.
 */
const CHUNK = 1800;

const stripKey = (key: string) => key.replace(/[^A-Za-z0-9._-]/g, "_");

async function readCount(io: IO, key: string): Promise<number> {
  const head = await io.get(`${key}__n`);
  const n = head === null ? NaN : Number(head);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

async function clearChunks(io: IO, key: string, upTo: number) {
  for (let i = 0; i < upTo; i++) await io.del(`${key}__${i}`);
  await io.del(`${key}__n`);
}

/** A stored value that is present but incomplete (a chunk or its count is missing or invalid). */
export class DamagedValue extends Error {
  constructor(public key: string, public why: string) { super(`stored value damaged: ${why}`); this.name = "DamagedValue"; }
}

/** The operation didn't finish in time; it was stopped and makes no further change. */
export class StorageTimeout extends Error {
  constructor(public key: string) { super("secure storage did not answer in time"); this.name = "StorageTimeout"; }
}

/**
 * 28 Dec (Paul, hardening after C2; aux-129 review finding 1 and his follow-up):
 * - every operation on one key runs after the previous one on that key has been released, so a read-then-remove
 *   (removeIfOwner) cannot interleave with another account's sign-in writing the same key;
 * - every operation has a time limit, counted from when it is asked for (waiting included), so a storage call that
 *   never answers can't hang sign-in: the caller gets StorageTimeout;
 * - a timed-out operation is CUT OFF: each native call goes through its handle, which refuses any further call once
 *   the time is up, so it can never write or delete later (e.g. over a session another account stored meanwhile);
 * - the key is released only when nothing of the timed-out operation can still change it: at once if no write or delete
 *   was in flight, otherwise when that one native call settles. A write or delete already handed to the platform can't
 *   be recalled; holding the key until it settles keeps it from landing after a later operation. If it never settles,
 *   later operations on that key time out without starting (they change nothing), and the app is not hung.
 */
export let STORAGE_TIMEOUT_MS = 8000;
/** tests only */
export function __setStorageTimeout(ms: number) { STORAGE_TIMEOUT_MS = ms; }

type IO = {
  get(k: string): Promise<string | null>;
  set(k: string, v: string): Promise<void>;
  del(k: string): Promise<void>;
};
const tails = new Map<string, Promise<void>>();

function serial<T>(rawKey: string, op: (io: IO) => Promise<T>): Promise<T> {
  const key = stripKey(rawKey);
  const before = tails.get(key) ?? Promise.resolve();
  let cutOff = false;
  let started = false;
  let inFlight: Promise<unknown> | null = null;   // the write or delete the platform currently holds, if any
  let release!: () => void;
  const released = new Promise<void>((r) => { release = r; });
  tails.set(key, released);
  void released.then(() => { if (tails.get(key) === released) tails.delete(key); });

  const guard = () => { if (cutOff) throw new StorageTimeout(rawKey); };
  const mutate = async (call: () => Promise<void>) => {
    guard();
    const p = call();
    inFlight = p;
    try { await p; } finally { if (inFlight === p) inFlight = null; }
    guard();
  };
  const io: IO = {
    get: async (k) => { guard(); const v = await SecureStore.getItemAsync(k); guard(); return v; },
    set: (k, v) => mutate(() => SecureStore.setItemAsync(k, v)),
    del: (k) => mutate(() => SecureStore.deleteItemAsync(k)),
  };

  return new Promise<T>((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      cutOff = true;
      reject(new StorageTimeout(rawKey));
      if (!started) void before.then(release, release);   // never ran: changes nothing; keeps its place in order
      else if (inFlight) void inFlight.then(release, release);   // hold the key until the native call settles
      else release();
    }, STORAGE_TIMEOUT_MS);
    void before.then(() => {
      if (cutOff) return;   // timed out while waiting: released above
      started = true;
      op(io).then(
        (v) => { if (!settled) { settled = true; clearTimeout(timer); resolve(v); release(); } },
        (e) => { if (!settled) { settled = true; clearTimeout(timer); reject(e); release(); } },
      );
    });
  });
}

export type OwnerRemoval = "removed" | "absent" | "other" | "failed";

const store = {
  async getItem(io: IO, rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const n = await readCount(io, key);
    if (n === 0) return null;
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const part = await io.get(`${key}__${i}`);
      // A missing chunk means the stored value is torn; treat it as absent
      // rather than returning a truncated string that will not parse.
      if (part === null) return null;
      parts.push(part);
    }
    return parts.join("");
  },

  /**
   * For recovery records that must never be mistaken for "nothing stored" (a booking that may already exist): the same
   * format as getItem, read strictly. null ONLY when neither the count nor the first chunk exists; a count without all
   * its chunks, or chunks without a valid count, throws DamagedValue; a storage exception propagates. getItem (the
   * sign-in session) is unchanged.
   */
  async getItemChecked(io: IO, rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const head = await io.get(`${key}__n`);
    const first = await io.get(`${key}__0`);
    if (head == null) {                                                  // null on a device (undefined where the module is stubbed)
      if (first != null) throw new DamagedValue(rawKey, "chunks without a count");
      return null;
    }
    const n = Number(head);
    if (n === 0 && first == null) return null;                       // an empty value, as getItem reads it
    if (!Number.isInteger(n) || n < 1) throw new DamagedValue(rawKey, "invalid count");
    if (first == null) throw new DamagedValue(rawKey, "chunk 1 missing");
    const parts = [first];
    for (let i = 1; i < n; i++) {
      const part = await io.get(`${key}__${i}`);
      if (part == null) throw new DamagedValue(rawKey, `chunk ${i + 1} of ${n} missing`);
      parts.push(part);
    }
    return parts.join("");
  },

  async setItem(io: IO, rawKey: string, value: string): Promise<void> {
    const key = stripKey(rawKey);
    const previous = await readCount(io, key);
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    // Write the chunks first, then the count: a crash midway leaves the old
    // count pointing at chunks that still exist, not at chunks that do not.
    for (let i = 0; i < parts.length; i++) await io.set(`${key}__${i}`, parts[i]);
    await io.set(`${key}__n`, String(parts.length));
    for (let i = parts.length; i < previous; i++) await io.del(`${key}__${i}`);
  },

  async removeItem(io: IO, rawKey: string): Promise<void> {
    const key = stripKey(rawKey);
    const n = await readCount(io, key);
    await clearChunks(io, key, n);
    // chunks left without a count (an interrupted write or removal) go too, so a removed value reads as absent
    for (let i = n; (await io.get(`${key}__${i}`)) != null; i++) await io.del(`${key}__${i}`);
  },
};

export const ChunkedSecureStore = {
  getItem: (rawKey: string) => serial(rawKey, (io) => store.getItem(io, rawKey)),
  getItemChecked: (rawKey: string) => serial(rawKey, (io) => store.getItemChecked(io, rawKey)),
  setItem: (rawKey: string, value: string) => serial(rawKey, (io) => store.setItem(io, rawKey, value)),
  removeItem: (rawKey: string) => serial(rawKey, (io) => store.removeItem(io, rawKey)),
  /**
   * 28 Dec: remove the stored sign-in session only while it belongs to `owner` (its user.id), as one step on the key.
   * Another account's session ("other"), or one whose owner can't be read ("failed": damaged, unparseable, a storage
   * error or a timeout), is never removed.
   */
  removeIfOwner: (rawKey: string, owner: string): Promise<OwnerRemoval> =>
    serial(rawKey, (io) => removeIfOwnerIn({ getItem: (k) => store.getItem(io, k), removeItem: (k) => store.removeItem(io, k) }, rawKey, owner))
      .catch(() => "failed" as const),
};

/** The owner check itself, on any session storage (also used with the client library's own storage in tests). */
export async function removeIfOwnerIn(s: { getItem(k: string): Promise<string | null>; removeItem(k: string): Promise<void> }, key: string, owner: string): Promise<OwnerRemoval> {
  try {
    const raw = await s.getItem(key);
    if (raw === null || raw === undefined) return "absent";
    let id: unknown;
    try { id = (JSON.parse(raw) as { user?: { id?: unknown } } | null)?.user?.id; } catch { return "failed"; }
    if (typeof id !== "string" || !id) return "failed";
    if (id !== owner) return "other";
    await s.removeItem(key);
    const left = await s.getItem(key);
    return left === null || left === undefined ? "removed" : "failed";
  } catch { return "failed"; }
}
