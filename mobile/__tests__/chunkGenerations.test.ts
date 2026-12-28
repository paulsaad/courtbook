/**
 * 28 Dec (Paul, aux-129): a value longer than one chunk is written as a new generation and made visible by ONE commit
 * marker, so a write interrupted at any point leaves the old value or the new value whole — never old and new chunks
 * combined. Covered: sessions (switching accounts), booking recovery records (strict reads), the earlier layout, and
 * removals. "Interrupted" = the app stops after k native writes/deletes (nothing after it runs), then starts again.
 */
const mockKeystore = new Map<string, string>();
let mockBudget: number | null = null;   // native writes/deletes left before the app "stops"; null = unlimited
let mockMutations = 0;
const mockMutate = (apply: () => void) => {
  mockMutations++;
  if (mockBudget !== null) { if (mockBudget <= 0) return Promise.reject(new Error("app stopped")); mockBudget--; }
  apply(); return Promise.resolve();
};
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: (k: string, v: string) => mockMutate(() => { mockKeystore.set(k, v); }),
  deleteItemAsync: (k: string) => mockMutate(() => { mockKeystore.delete(k); }),
}));
import { ChunkedSecureStore, DamagedValue } from "../lib/secureStorage";
import { UnverifiedBookings, unverifiedKey } from "../lib/unverifiedBookings";

const KEY = "sb-test-auth-token";
const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
/** a session JSON of about `chunks` chunks (1800 characters each) */
const session = (id: string, chunks: number, tag = "") =>
  JSON.stringify({ access_token: `t-${id}${tag}`, user: { id }, pad: (id.slice(0, 1) + tag).repeat(Math.max(1, Math.floor((chunks - 0.5) * 1800 / Math.max(1, (id.slice(0, 1) + tag).length)))) });

beforeEach(() => { mockKeystore.clear(); mockBudget = null; mockMutations = 0; });

/** the number of native writes/deletes an uninterrupted call makes, from the given starting state */
async function mutationsOf(setup: () => Promise<void>, call: () => Promise<unknown>) {
  mockKeystore.clear(); mockBudget = null; await setup();
  const before = mockMutations; await call(); return mockMutations - before;
}
/** run `call` stopped after k native writes/deletes, for every k; `check` sees the state after a restart */
async function everyStop(setup: () => Promise<void>, call: () => Promise<unknown>, check: (k: number) => Promise<void>) {
  const total = await mutationsOf(setup, call);
  expect(total).toBeGreaterThan(2);
  for (let k = 0; k <= total; k++) {
    mockKeystore.clear(); mockBudget = null; await setup();
    mockBudget = k;
    await call().catch(() => undefined);
    mockBudget = null;   // the app starts again
    await check(k);
  }
}

describe("sessions: an interrupted write leaves the old or the new session whole", () => {
  it.each([[3, 3], [4, 2], [2, 4]])("old %i chunks → new %i chunks, stopped at every step", async (oldN, newN) => {
    const old = session(A, oldN), next = session(A, newN, "r");   // a token refresh of A
    expect(Math.ceil(old.length / 1800)).toBe(oldN);
    expect(Math.ceil(next.length / 1800)).toBe(newN);
    const seen = new Set<string>();
    await everyStop(() => ChunkedSecureStore.setItem(KEY, old), () => ChunkedSecureStore.setItem(KEY, next), async () => {
      const v = await ChunkedSecureStore.getItem(KEY);
      expect([old, next, null]).toContain(v);                   // null = unknown (the copy wasn't finished): signed out
      const strict = await ChunkedSecureStore.getItemChecked(KEY).then((x) => x, (e) => e);
      if (v === null) expect(strict).toBeInstanceOf(DamagedValue); else expect(strict).toBe(v);
      seen.add(v === old ? "old" : v === next ? "new" : "unknown");
      // and the next uninterrupted write still works from here
      await ChunkedSecureStore.setItem(KEY, next);
      await expect(ChunkedSecureStore.getItem(KEY)).resolves.toBe(next);
    });
    expect([...seen].sort()).toEqual(["new", "old", "unknown"]);   // before the commit, while the copy is written, after
  });

  it("account switch: B's sign-in stopped at every step → A or B whole; the owner-bound removal of A never removes B", async () => {
    const a = session(A, 3), b = session(B, 3);
    await everyStop(() => ChunkedSecureStore.setItem(KEY, a), () => ChunkedSecureStore.setItem(KEY, b), async () => {
      const v = await ChunkedSecureStore.getItem(KEY);
      expect([a, b, null]).toContain(v);
      const keysBefore = [...mockKeystore.entries()].sort();
      const r = await ChunkedSecureStore.removeIfOwner(KEY, A);
      if (v === a) { expect(r).toBe("removed"); await expect(ChunkedSecureStore.getItem(KEY)).resolves.toBeNull(); }
      else if (v === b) { expect(r).toBe("other"); await expect(ChunkedSecureStore.getItem(KEY)).resolves.toBe(b); }
      else { expect(r).toBe("failed"); expect([...mockKeystore.entries()].sort()).toEqual(keysBefore); }   // unknown: nothing removed
    });
  });

  it("an interrupted removal never brings the session back: A whole, or absent", async () => {
    const a = session(A, 3);
    await everyStop(() => ChunkedSecureStore.setItem(KEY, a), () => ChunkedSecureStore.removeItem(KEY), async () => {
      expect([a, null]).toContain(await ChunkedSecureStore.getItem(KEY));
      // and an earlier version of the app (after a rollback) never sees it back either once removal began
      const n = mockKeystore.get(`${KEY}__n`);
      if (await ChunkedSecureStore.getItem(KEY) === null) expect(n).toBeUndefined();
    });
  });

  it("a first sign-in stopped before its commit reads as no session (never a partial one)", async () => {
    const b = session(B, 3);
    await everyStop(async () => {}, () => ChunkedSecureStore.setItem(KEY, b), async () => {
      expect([b, null]).toContain(await ChunkedSecureStore.getItem(KEY));
    });
  });
});

describe("nothing is left behind", () => {
  const keysOf = (k: string) => [...mockKeystore.keys()].filter((x) => x.startsWith(`${k}__`)).sort();
  it.each([[3, 3], [4, 2], [2, 4]])("after a %i→%i-chunk write or a removal stopped at any step, the next write leaves only the marker and its generation", async (oldN, newN) => {
    const old = session(A, oldN), next = session(B, newN), last = session(A, 2, "z");
    for (const call of [() => ChunkedSecureStore.setItem(KEY, next), () => ChunkedSecureStore.removeItem(KEY)]) {
      await everyStop(() => ChunkedSecureStore.setItem(KEY, old), call, async () => {
        await ChunkedSecureStore.setItem(KEY, last);
        const head = JSON.parse(mockKeystore.get(`${KEY}__h`)!) as { s: string; n: number };
        expect(keysOf(KEY)).toEqual([`${KEY}__h`, `${KEY}__n`, ...Array.from({ length: head.n }, (_, i) => `${KEY}__${head.s}${i}`),
          ...Array.from({ length: head.n }, (_, i) => `${KEY}__${i}`)].sort());
        await ChunkedSecureStore.removeItem(KEY);
        expect(keysOf(KEY)).toEqual([]);
      });
    }
  });
  it("a committed generation missing a chunk (damaged) is still removed completely", async () => {
    await ChunkedSecureStore.setItem(KEY, session(A, 3));
    const head = JSON.parse(mockKeystore.get(`${KEY}__h`)!) as { s: string };
    mockKeystore.delete(`${KEY}__${head.s}0`);
    await ChunkedSecureStore.removeItem(KEY);
    expect(keysOf(KEY)).toEqual([]);
  });
});

describe("the earlier layout (K__n + K__0…)", () => {
  const writeLegacy = (key: string, value: string) => {
    const parts: string[] = [];
    for (let i = 0; i < value.length; i += 1800) parts.push(value.slice(i, i + 1800));
    parts.forEach((p, i) => mockKeystore.set(`${key}__${i}`, p));
    mockKeystore.set(`${key}__n`, String(parts.length));
  };
  it("control: with the earlier layout, a write stopped after one chunk combines old and new chunks", () => {
    const old = session(A, 3), next = session(B, 3);
    writeLegacy(KEY, old);
    mockKeystore.set(`${KEY}__0`, next.slice(0, 1800));   // the earlier writer's first step, then the app stopped
    const mixed = [0, 1, 2].map((i) => mockKeystore.get(`${KEY}__${i}`)).join("");
    expect(mixed).not.toBe(old);
    expect(mixed).not.toBe(next);                          // what the earlier reader would have returned
  });
  it("an earlier-layout value still reads, and a write from it stopped at every step leaves it or the new one whole", async () => {
    const old = session(A, 3), next = session(B, 3);
    await everyStop(async () => writeLegacy(KEY, old), () => ChunkedSecureStore.setItem(KEY, next), async () => {
      const v = await ChunkedSecureStore.getItem(KEY);
      expect([old, next, null]).toContain(v);
      // the new value may read before this version's marker exists: the copy committed it (its own count, last)
      if (v === next && !mockKeystore.has(`${KEY}__h`)) expect(mockKeystore.get(`${KEY}__n`)).toBe(String(Math.ceil(next.length / 1800)));
    });
    // uninterrupted: the earlier layout now holds a copy of the new value (for earlier versions after a rollback)
    mockKeystore.clear(); writeLegacy(KEY, old);
    await ChunkedSecureStore.setItem(KEY, next);
    const n = Number(mockKeystore.get(`${KEY}__n`));
    expect(Array.from({ length: n }, (_, i) => mockKeystore.get(`${KEY}__${i}`)).join("")).toBe(next);
  });
  it("removing an earlier-layout value, stopped at every step, never reads back as the value once it started going", async () => {
    const old = session(A, 3);
    await everyStop(async () => writeLegacy(KEY, old), () => ChunkedSecureStore.removeItem(KEY), async (k) => {
      const v = await ChunkedSecureStore.getItem(KEY);
      expect(k === 0 ? old : null).toBe(v);                 // the count goes first: from the first step it is absent
    });
  });
});

describe("booking recovery records (strict reads)", () => {
  const exp = { clubId: "club", courtId: "court-1", start: "2026-12-11T14:00:00.000Z", end: "2026-12-11T15:00:00.000Z", quote: { price_usd: 40, fee_usd: 2 } };
  const U = "u1";
  const id = (i: number) => `bk-${i}-${"x".repeat(160)}`;   // long ids: the record spans several chunks
  async function marked(n: number) { const u = new UnverifiedBookings(ChunkedSecureStore); for (let i = 1; i <= n; i++) await u.mark(U, id(i), exp as never); }

  it("a mark stopped at every step: the record reads with or without the new mark — never mixed, never 'nothing stored'", async () => {
    await everyStop(() => marked(12), () => new UnverifiedBookings(ChunkedSecureStore).mark(U, id(13), exp as never), async () => {
      const raw = await ChunkedSecureStore.getItemChecked(unverifiedKey(U)).then((x) => x, (e) => e);
      expect(raw).not.toBeNull();                                 // never "nothing stored"
      const u = new UnverifiedBookings(ChunkedSecureStore);
      if (raw instanceof Error) {                                  // unknown: DAMAGED, so the payment gate stays closed
        expect(raw).toBeInstanceOf(DamagedValue);
        await expect(u.get(U, id(1))).rejects.toThrow();
        return;
      }
      expect(raw.length).toBeGreaterThan(1800 * 2);
      const marks = (JSON.parse(raw) as { marks: { bookingId: string }[] }).marks.map((m) => m.bookingId);
      expect([12, 13]).toContain(marks.length);
      expect(marks.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, i) => id(i + 1)));
      await expect(u.get(U, id(1))).resolves.not.toBeNull();
    });
  });

  it("a committed record with a missing or altered chunk is DAMAGED (thrown), never returned and never 'nothing stored'", async () => {
    await marked(12);
    const head = JSON.parse(mockKeystore.get(`${unverifiedKey(U)}__h`)!) as { s: string };
    const k1 = `${unverifiedKey(U)}__${head.s}1`;
    const saved = mockKeystore.get(k1)!;
    mockKeystore.set(k1, saved.replace("x", "y"));             // same length, different content
    await expect(ChunkedSecureStore.getItemChecked(unverifiedKey(U))).rejects.toBeInstanceOf(DamagedValue);
    await expect(ChunkedSecureStore.getItem(unverifiedKey(U))).resolves.toBeNull();
    mockKeystore.delete(k1);
    await expect(ChunkedSecureStore.getItemChecked(unverifiedKey(U))).rejects.toBeInstanceOf(DamagedValue);
    mockKeystore.set(k1, saved);
    await expect(ChunkedSecureStore.getItemChecked(unverifiedKey(U))).resolves.not.toBeNull();
  });

  it("a first record stopped before its commit is not silently 'nothing stored' to the strict reader", async () => {
    await everyStop(async () => {}, () => marked(12), async () => {
      const r = await ChunkedSecureStore.getItemChecked(unverifiedKey(U)).then((v) => v, (e) => e);
      // whole (some marks committed), damaged (a generation without its marker), or truly nothing written yet
      if (r === null) expect([...mockKeystore.keys()].filter((k) => k.startsWith(unverifiedKey(U)))).toEqual([]);
      else if (r instanceof Error) expect(r).toBeInstanceOf(DamagedValue);
      else expect(() => JSON.parse(r as string)).not.toThrow();
    });
  });
});
