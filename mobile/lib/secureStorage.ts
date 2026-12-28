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

/**
 * 28 Dec (Paul, aux-129): generations with one commit marker, so a reader can never combine old and new chunks.
 * Layout for a key K:
 *   K__h            the head (commit marker): {"v":1,"s":"a"|"b","n":<chunks>,"l":<length>,"f":<fnv1a-32 hex>}
 *   K__a0, K__a1…   generation slot "a";   K__b0, K__b1…   generation slot "b"
 * A write goes to the slot the head does NOT name, then writes the head (one native write: the commit), then clears the
 * other slot and any leftovers. Until the head is written, readers see the old value whole; after it, the new value
 * whole. The committed slot's chunks are never written again while the head names them. Readers check the chunk count,
 * the length and the checksum, so a damaged generation is never returned as a value.
 * Earlier layout (K__n + K__0…), now kept as a COPY of the committed value (28 Dec, Paul: rollbacks and upgrades):
 *  - read only while no marker exists (upgrade from an earlier version);
 *  - every write also rewrites the copy after its commit, so an earlier version of the app run after a rollback reads
 *    the current value (with that version's own reader);
 *  - a reader here checks that the copy still equals the committed value. If an earlier version changed or removed
 *    the key meanwhile, or a write stopped before finishing the copy, the value is UNKNOWN: a session reads as absent,
 *    a strict read (booking recovery records) throws DamagedValue — never the possibly stale committed value;
 *  - a removal deletes the copy's count first and the marker next, so an interrupted removal never brings a value back.
 */
/** The storage format this code writes. Format 2 (generations + marker + earlier-layout copy) ships only at the runtime
 *  release/requirements.json storageFormat.minRuntime names, or later (config/releaseRuntime.js refuses otherwise). */
export const STORAGE_FORMAT = 2;
const headKey = (key: string) => `${key}__h`;
const slotKey = (key: string, slot: "a" | "b", i: number) => `${key}__${slot}${i}`;
type Head = { v: 1; s: "a" | "b"; n: number; l: number; f: string };
function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) { h ^= text.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, "0");
}
function parseHead(raw: string): Head | null {
  try {
    const h = JSON.parse(raw) as Partial<Head>;
    if (h && h.v === 1 && (h.s === "a" || h.s === "b") && Number.isInteger(h.n) && (h.n as number) >= 1
      && Number.isInteger(h.l) && (h.l as number) >= 0 && typeof h.f === "string" && /^[0-9a-f]{8}$/.test(h.f)) return h as Head;
  } catch { /* falls through */ }
  return null;
}
/** the committed value, or why it can't be read */
async function readHeadValue(io: IO, key: string, head: Head): Promise<string | { damaged: string }> {
  const parts: string[] = [];
  for (let i = 0; i < head.n; i++) {
    const part = await io.get(slotKey(key, head.s, i));
    if (part == null) return { damaged: `chunk ${i + 1} of ${head.n} missing` };
    parts.push(part);
  }
  const v = parts.join("");
  if (v.length !== head.l || fnv1a(v) !== head.f) return { damaged: "chunks don't match the commit marker" };
  // the copy in the earlier layout must be this same value; if it isn't, an earlier version of the app (after a
  // rollback) changed the key since this commit, or a write stopped before finishing the copy. Either way the
  // committed value may be stale: not returned (unknown), never preferred over what the earlier version stored.
  const n = await readCount(io, key);
  const copy: string[] = [];
  for (let i = 0; i < n; i++) { const c = await io.get(`${key}__${i}`); if (c == null) break; copy.push(c); }
  const m = copy.join("");
  if (n === 0 || copy.length !== n || m.length !== head.l || fnv1a(m) !== head.f) return { damaged: "the earlier-layout copy differs from the commit marker" };
  return v;
}
/** the copy in the earlier layout (K__n + K__0…), which earlier versions of the app read after a rollback */
/**
 * 28 Dec (Paul: interrupted copy + downgrade). The released reader joins K__0…K__(n-1) for the count K__n, so the copy
 * is rewritten as ITS OWN commit: the count is removed first (from then on the released code reads the key as damaged
 * — chunks without a count — or, for a session, absent; never a mix of old and new chunks), the chunks are written,
 * and the count goes last. Chunk 0 is never deleted while a value exists, so a released strict reader never takes an
 * existing booking recovery record for "nothing stored". Chunks beyond the new count are cleared after the commit.
 */
async function writeCopy(io: IO, key: string, parts: string[]) {
  if ((await io.get(`${key}__n`)) != null) await io.del(`${key}__n`);
  for (let i = 0; i < parts.length; i++) await io.set(`${key}__${i}`, parts[i]);
  await io.set(`${key}__n`, String(parts.length));
}
/**
 * Chunks are always written from 0 upwards and cleared from the top down, so whatever an interrupted write or clearing
 * leaves behind is a run starting at `from` with no gap, which the next clearing finds by reading forward.
 */
async function clearFrom(io: IO, at: (i: number) => string, from: number) {
  let end = from;
  while ((await io.get(at(end))) != null) end++;
  for (let i = end - 1; i >= from; i--) await io.del(at(i));
}
/** when the number of chunks is known (a marker or a count names it), clear them all even if one is already missing */
async function clearKnown(io: IO, at: (i: number) => string, n: number) {
  await clearFrom(io, at, n);                        // anything beyond, top down
  for (let i = n - 1; i >= 0; i--) await io.del(at(i));
}
async function clearLegacy(io: IO, key: string) {
  const raw = await io.get(`${key}__n`);
  const n = raw == null ? NaN : Number(raw);
  if (raw != null) await io.del(`${key}__n`);       // the count first: the earlier layout reads as absent from here on
  if (Number.isInteger(n) && n > 0) await clearKnown(io, (i) => `${key}__${i}`, n);
  else await clearFrom(io, (i) => `${key}__${i}`, 0);
}

const store = {
  async getItem(io: IO, rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const rawHead = await io.get(headKey(key));
    if (rawHead != null) {
      const head = parseHead(rawHead);
      if (!head) return null;                                       // a damaged marker: the session reads as absent
      const v = await readHeadValue(io, key, head);
      return typeof v === "string" ? v : null;
    }
    // the earlier layout (before the first write in this format)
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
   * For recovery records that must never be mistaken for "nothing stored" (a booking that may already exist): read
   * strictly. null ONLY when nothing is stored (no marker and no earlier-layout count or first chunk); a damaged marker,
   * a missing chunk, or chunks that don't match the marker throw DamagedValue; a storage exception propagates.
   */
  async getItemChecked(io: IO, rawKey: string): Promise<string | null> {
    const key = stripKey(rawKey);
    const rawHead = await io.get(headKey(key));
    if (rawHead != null) {
      const head = parseHead(rawHead);
      if (!head) throw new DamagedValue(rawKey, "invalid commit marker");
      const v = await readHeadValue(io, key, head);
      if (typeof v !== "string") throw new DamagedValue(rawKey, v.damaged);
      return v;
    }
    // no marker but a generation's chunks: an uncommitted write or an interrupted removal. Not "nothing stored".
    if ((await io.get(slotKey(key, "a", 0))) != null || (await io.get(slotKey(key, "b", 0))) != null) {
      throw new DamagedValue(rawKey, "chunks without a commit marker");
    }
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
    const rawHead = await io.get(headKey(key));
    const current = rawHead != null ? parseHead(rawHead) : null;
    const slot: "a" | "b" = current?.s === "a" ? "b" : "a";            // never the committed slot
    const other: "a" | "b" = slot === "a" ? "b" : "a";
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += CHUNK) parts.push(value.slice(i, i + CHUNK));
    if (parts.length === 0) parts.push("");
    // 1. the earlier-layout copy, with its own commit (its count, last): what the released code reads after a rollback.
    //    From its first step until this version's marker below, readers here see the key as unknown (the copy no
    //    longer matches the marker): never the previous value, never a mix.
    await writeCopy(io, key, parts);
    // 2. the new generation, in the slot the marker does not name
    for (let i = 0; i < parts.length; i++) await io.set(slotKey(key, slot, i), parts[i]);
    await clearFrom(io, (i) => slotKey(key, slot, i), parts.length);    // leftovers of an earlier interrupted write
    // 3. the commit: one native write
    await io.set(headKey(key), JSON.stringify({ v: 1, s: slot, n: parts.length, l: value.length, f: fnv1a(value) } satisfies Head));
    // 4. after it: the copy's chunks beyond the new count, and the previous generation
    await clearFrom(io, (i) => `${key}__${i}`, parts.length);
    if (current && current.s === other) await clearKnown(io, (i) => slotKey(key, other, i), current.n);
    else await clearFrom(io, (i) => slotKey(key, other, i), 0);
  },

  async removeItem(io: IO, rawKey: string): Promise<void> {
    const key = stripKey(rawKey);
    const rawHead = await io.get(headKey(key));
    const current = rawHead != null ? parseHead(rawHead) : null;
    // the copy's count first: from here an earlier version reads the key as absent, and this one as unknown until the
    // marker goes; so an interrupted removal never brings a value back, in either version
    if ((await io.get(`${key}__n`)) != null) await io.del(`${key}__n`);
    if (rawHead != null) await io.del(headKey(key));   // the removal's commit
    await clearLegacy(io, key);
    for (const slot of ["a", "b"] as const) {
      if (current && current.s === slot) await clearKnown(io, (i) => slotKey(key, slot, i), current.n);
      else await clearFrom(io, (i) => slotKey(key, slot, i), 0);
    }
  },
};

/** tests only: where the committed value of a key lives (to damage it on purpose) */
export async function __layoutOf(rawKey: string, get: (k: string) => Promise<string | null> | string | null): Promise<{ head: string; chunks: string[] } | null> {
  const key = stripKey(rawKey);
  const raw = await get(headKey(key));
  const head = raw != null ? parseHead(raw) : null;
  if (!head) return null;
  return { head: headKey(key), chunks: Array.from({ length: head.n }, (_, i) => slotKey(key, head.s, i)) };
}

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
    // strict reads: damaged or stale storage is UNKNOWN ("failed"), never "absent"
    serial(rawKey, (io) => removeIfOwnerIn({ getItem: (k) => store.getItemChecked(io, k), removeItem: (k) => store.removeItem(io, k) }, rawKey, owner))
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
