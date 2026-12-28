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

async function readCount(key: string): Promise<number> {
  const head = await SecureStore.getItemAsync(`${key}__n`);
  const n = head === null ? NaN : Number(head);
  return Number.isInteger(n) && n >= 0 ? n : 0;
}

async function clearChunks(key: string, upTo: number) {
  for (let i = 0; i < upTo; i++) await SecureStore.deleteItemAsync(`${key}__${i}`);
  await SecureStore.deleteItemAsync(`${key}__n`);
}

/** A stored value that is present but incomplete (a chunk or its count is missing or invalid). */
export class DamagedValue extends Error {
  constructor(public key: string, public why: string) { super(`stored value damaged: ${why}`); this.name = "DamagedValue"; }
}

/**
 * 28 Dec (Paul, before C2): every operation on one key runs after the previous one on that key has finished, so a
 * read-then-remove (removeIfOwner) cannot interleave with another account's sign-in writing the same key.
 */
const queues = new Map<string, Promise<unknown>>();
function serial<T>(rawKey: string, op: () => Promise<T>): Promise<T> {
  const key = stripKey(rawKey);
  const run = (queues.get(key) ?? Promise.resolve()).then(op, op);
  const tail = run.then(() => undefined, () => undefined);
  queues.set(key, tail);
  void tail.then(() => { if (queues.get(key) === tail) queues.delete(key); });
  return run;
}

export type OwnerRemoval = "removed" | "absent" | "other" | "failed";

const store = {
  async getItem(rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const n = await readCount(key);
    if (n === 0) return null;
    const parts: string[] = [];
    for (let i = 0; i < n; i++) {
      const part = await SecureStore.getItemAsync(`${key}__${i}`);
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
  async getItemChecked(rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const head = await SecureStore.getItemAsync(`${key}__n`);
    const first = await SecureStore.getItemAsync(`${key}__0`);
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
      const part = await SecureStore.getItemAsync(`${key}__${i}`);
      if (part == null) throw new DamagedValue(rawKey, `chunk ${i + 1} of ${n} missing`);
      parts.push(part);
    }
    return parts.join("");
  },

  async setItem(rawKey: string, value: string): Promise<void> {
    const key = stripKey(rawKey);
    const previous = await readCount(key);
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    // Write the chunks first, then the count: a crash midway leaves the old
    // count pointing at chunks that still exist, not at chunks that do not.
    for (let i = 0; i < parts.length; i++) await SecureStore.setItemAsync(`${key}__${i}`, parts[i]);
    await SecureStore.setItemAsync(`${key}__n`, String(parts.length));
    for (let i = parts.length; i < previous; i++) await SecureStore.deleteItemAsync(`${key}__${i}`);
  },

  async removeItem(rawKey: string): Promise<void> {
    const key = stripKey(rawKey);
    const n = await readCount(key);
    await clearChunks(key, n);
    // chunks left without a count (an interrupted write or removal) go too, so a removed value reads as absent
    for (let i = n; (await SecureStore.getItemAsync(`${key}__${i}`)) != null; i++) await SecureStore.deleteItemAsync(`${key}__${i}`);
  },
};

export const ChunkedSecureStore = {
  getItem: (rawKey: string) => serial(rawKey, () => store.getItem(rawKey)),
  getItemChecked: (rawKey: string) => serial(rawKey, () => store.getItemChecked(rawKey)),
  setItem: (rawKey: string, value: string) => serial(rawKey, () => store.setItem(rawKey, value)),
  removeItem: (rawKey: string) => serial(rawKey, () => store.removeItem(rawKey)),
  /**
   * 28 Dec: remove the stored sign-in session only while it belongs to `owner` (its user.id), as one step on the key.
   * Another account's session ("other"), or one whose owner can't be read ("failed": damaged, unparseable, a storage
   * error), is never removed.
   */
  removeIfOwner: (rawKey: string, owner: string): Promise<OwnerRemoval> => serial(rawKey, () => removeIfOwnerIn(store, rawKey, owner)),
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
