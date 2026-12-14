/**
 * Storage for the desk's financial recovery records (unconfirmed payments), on top of the phone's secure store.
 *
 * ChunkedSecureStore (lib/secureStorage.ts, used by the sign-in session) reads a missing chunk as "nothing stored". For
 * a payment that may already be recorded, "nothing stored" would let a second payment start, so this store never
 * confuses damage with absence:
 *
 *  - Two slots per key (a, b). A write goes to the slot NOT holding the newest generation: first its header is
 *    deleted, then its chunks are written, then its header (generation, chunk count, length, checksum), then the
 *    key's TOP marker (the newest generation committed) — last. A write interrupted before the top marker leaves the
 *    previous generation readable.
 *  - A read takes the slot with the highest generation, and only if that generation is not OLDER than the top marker.
 *    If the newest committed header has disappeared (review 10 Dec: deleted, not just damaged), the remaining slot is
 *    older than the top marker → "unreadable", never the older value. A damaged newest slot (a chunk missing, length or
 *    checksum wrong, a header that does not parse) → "unreadable" too.
 *  - Headers without a top marker → "unreadable" (the marker was removed, or the very first write was interrupted
 *    after its header: fail closed either way).
 *  - "Empty" only when no header and no top marker exist at all. A whole wipe of the key (all slots and the marker) is
 *    indistinguishable from a phone that never stored anything — the same as reinstalling the app; stated, not hidden.
 *  - Any storage exception while reading is "unreadable"; while writing it is thrown to the caller, which must then
 *    not send (payments.ts).
 *
 * The checksum (cyrb53) detects accidental damage; it is not a security measure (the values live in the platform's
 * secure store already).
 */
export type RawKV = { get(k: string): Promise<string | null>; set(k: string, v: string): Promise<void>; del(k: string): Promise<void> };
export type DurableRead = { kind: "ok"; value: string | null } | { kind: "unreadable"; reason: string };

const CHUNK = 1500;
type Header = { g: number; n: number; len: number; sum: string };

export function checksum(s: string, seed = 0): string {
  let h1 = 0xdeadbeef ^ seed, h2 = 0x41c6ce57 ^ seed;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

const safeKey = (k: string) => k.replace(/[^A-Za-z0-9._-]/g, "_");
const head = (key: string, slot: "a" | "b") => `${safeKey(key)}.${slot}.h`;
const topKey = (key: string) => `${safeKey(key)}.top`;
const part = (key: string, slot: "a" | "b", i: number) => `${safeKey(key)}.${slot}.${i}`;

function parseHeader(raw: string): Header | null {
  try {
    const h = JSON.parse(raw) as Header;
    return Number.isInteger(h.g) && h.g > 0 && Number.isInteger(h.n) && h.n >= 0 && Number.isInteger(h.len) && h.len >= 0 && typeof h.sum === "string" ? h : null;
  } catch { return null; }
}

/** Both headers as stored: absent (null), damaged ("bad"), or parsed. Throws on a storage exception. */
async function headers(kv: RawKV, key: string) {
  const out: Record<"a" | "b", Header | null | "bad"> = { a: null, b: null };
  for (const slot of ["a", "b"] as const) {
    const raw = await kv.get(head(key, slot));
    out[slot] = raw === null ? null : parseHeader(raw) ?? "bad";
  }
  return out;
}

export async function durableRead(kv: RawKV, key: string): Promise<DurableRead> {
  try {
    const h = await headers(kv, key);
    const topRaw = await kv.get(topKey(key));
    if (h.a === "bad" || h.b === "bad") return { kind: "unreadable", reason: "a record header is damaged" };
    if (!h.a && !h.b) return topRaw === null ? { kind: "ok", value: null } : { kind: "unreadable", reason: "the newest record is missing" };
    const top = topRaw === null ? NaN : Number(topRaw);
    if (!Number.isInteger(top) || top < 1) return { kind: "unreadable", reason: "the record's generation marker is missing" };
    const slot: "a" | "b" = !h.b || (h.a && h.a.g > h.b.g) ? "a" : "b";
    const hd = h[slot] as Header;
    if (hd.g < top) return { kind: "unreadable", reason: "the newest record is missing" };
    let v = "";
    for (let i = 0; i < hd.n; i++) {
      const p = await kv.get(part(key, slot, i));
      if (p === null) return { kind: "unreadable", reason: `the newest record is incomplete (part ${i + 1} of ${hd.n} missing)` };
      v += p;
    }
    if (v.length !== hd.len || checksum(v) !== hd.sum) return { kind: "unreadable", reason: "the newest record does not match its checksum" };
    return { kind: "ok", value: v === "\u0000" ? null : v };
  } catch (e) {
    return { kind: "unreadable", reason: `the phone's secure storage failed (${String((e as Error)?.message ?? e).slice(0, 80)})` };
  }
}

/**
 * Store `value` (null = cleared) as the next generation. Throws if storage fails; the previous complete value then
 * stays readable, or the store reads "unreadable" — never a silently older or empty state.
 */
export async function durableWrite(kv: RawKV, key: string, value: string | null): Promise<void> {
  const h = await headers(kv, key);
  if (h.a === "bad" && h.b === "bad") throw new Error("both record slots are damaged");
  const gen = (x: Header | null | "bad") => (x && x !== "bad" ? x.g : 0);
  const topRaw = await kv.get(topKey(key));
  const newest = Math.max(gen(h.a), gen(h.b), topRaw !== null && Number.isInteger(Number(topRaw)) ? Number(topRaw) : 0);
  // write over the slot that is not the newest complete one (a damaged slot is overwritten first)
  const slot: "a" | "b" = h.a === "bad" ? "a" : h.b === "bad" ? "b" : gen(h.a) >= gen(h.b) && h.a ? "b" : "a";
  const v = value ?? "\u0000";                         // a cleared state is a written generation too (never "absent")
  const parts: string[] = [];
  for (let i = 0; i < v.length; i += CHUNK) parts.push(v.slice(i, i + CHUNK));
  await kv.del(head(key, slot));                       // 1. this slot stops claiming anything
  for (let i = 0; i < parts.length; i++) await kv.set(part(key, slot, i), parts[i]);   // 2. its parts
  await kv.set(head(key, slot), JSON.stringify({ g: newest + 1, n: parts.length, len: v.length, sum: checksum(v) }));  // 3. header
  await kv.set(topKey(key), String(newest + 1));       // 4. the newest committed generation, last
}
