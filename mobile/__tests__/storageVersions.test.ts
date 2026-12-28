/**
 * 28 Dec (Paul, aux-129): the new storage format across UPGRADES and ROLLBACKS, against the storage code actually
 * released in C2 (fixtures/secureStorageReleased.ts = int 96d82b8c, verbatim) running on the same keystore.
 *  - an earlier version reads what this version wrote (the earlier-layout copy);
 *  - what an earlier version writes or removes after a rollback is never hidden behind a stale value here: the key
 *    reads as unknown (session absent; recovery records DAMAGED → payment gate closed), never "nothing stored";
 *  - removeIfOwner treats damaged or stale storage as unknown ("failed"), never absent, and removes nothing.
 */
const mockKeystore = new Map<string, string>();
/** native writes/deletes left before the app "stops" (null: unlimited); counts every write/delete in mockUsed */
let mockBudget: number | null = null;
let mockUsed = 0;
const mockStop = () => { mockUsed++; if (mockBudget !== null) { if (mockBudget <= 0) return true; mockBudget--; } return false; };
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => mockKeystore.get(k) ?? null,
  setItemAsync: async (k: string, v: string) => { if (mockStop()) throw new Error("app stopped"); mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { if (mockStop()) throw new Error("app stopped"); mockKeystore.delete(k); },
}));
import { ChunkedSecureStore as Now, DamagedValue } from "../lib/secureStorage";
import { ChunkedSecureStore as Released } from "./fixtures/secureStorageReleased";
import { UnverifiedBookings, unverifiedKey } from "../lib/unverifiedBookings";

const KEY = "sb-test-auth-token";
const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const session = (id: string, tag = "") => JSON.stringify({ access_token: `t-${id}${tag}`, user: { id }, pad: "p".repeat(4200) });   // 3 chunks
const exp = { clubId: "club", courtId: "court-1", start: "2026-12-11T14:00:00.000Z", end: "2026-12-11T15:00:00.000Z", quote: { price_usd: 40, fee_usd: 2 } };
const U = "u1";
const id = (i: number) => `bk-${i}-${"x".repeat(160)}`;
const strict = (s: { getItemChecked(k: string): Promise<string | null> }, k: string) => s.getItemChecked(k).then((v) => v, (e: unknown) => e);

beforeEach(() => mockKeystore.clear());

describe("upgrade: values the released version wrote", () => {
  it("read here unchanged (session and a strict record), and the first write here keeps them readable by the released version", async () => {
    await Released.setItem(KEY, session(A));
    await expect(Now.getItem(KEY)).resolves.toBe(session(A));
    await expect(Now.getItemChecked(KEY)).resolves.toBe(session(A));
    await Now.setItem(KEY, session(A, "r"));
    await expect(Released.getItem(KEY)).resolves.toBe(session(A, "r"));
    await expect(Released.getItemChecked(KEY)).resolves.toBe(session(A, "r"));
  });
});

describe("rollback: the released version runs on what this version stored", () => {
  it("it reads the current session and recovery record (the copy)", async () => {
    await Now.setItem(KEY, session(B));
    await expect(Released.getItem(KEY)).resolves.toBe(session(B));
    const now = new UnverifiedBookings(Now); for (let i = 1; i <= 12; i++) await now.mark(U, id(i), exp as never);
    const old = new UnverifiedBookings(Released as never);
    await expect(old.get(U, id(12))).resolves.not.toBeNull();
  });

  it("it signs in ANOTHER account; back on this version the stale session is not used: unknown, and the owner-bound removal of the old account removes nothing", async () => {
    await Now.setItem(KEY, session(A));
    await Released.setItem(KEY, session(B));                     // after a rollback, B signs in
    await expect(Now.getItem(KEY)).resolves.toBeNull();          // NOT A's stale session
    expect(await strict(Now, KEY)).toBeInstanceOf(DamagedValue);
    const before = [...mockKeystore.entries()].sort();
    await expect(Now.removeIfOwner(KEY, A)).resolves.toBe("failed");   // unknown, not "absent"
    expect([...mockKeystore.entries()].sort()).toEqual(before);
    await expect(Released.getItem(KEY)).resolves.toBe(session(B));     // B's sign-in untouched for the released version
    await Now.setItem(KEY, session(B, "2"));                     // the next sign-in here makes it consistent again
    await expect(Now.getItem(KEY)).resolves.toBe(session(B, "2"));
  });

  it("it signs out (removes the key); back on this version nothing comes back", async () => {
    await Now.setItem(KEY, session(A));
    await Released.removeItem(KEY);
    await expect(Now.getItem(KEY)).resolves.toBeNull();
    await expect(Now.removeIfOwner(KEY, A)).resolves.toBe("failed");   // the leftover generation: unknown, kept
    await Now.removeItem(KEY);
    expect([...mockKeystore.keys()].filter((k) => k.startsWith(KEY))).toEqual([]);
  });

  it("booking recovery: a mark added by the released version is never lost behind the stale record — the record is DAMAGED here (payment gate closed), not 'nothing stored'", async () => {
    const now = new UnverifiedBookings(Now); for (let i = 1; i <= 12; i++) await now.mark(U, id(i), exp as never);
    const old = new UnverifiedBookings(Released as never);
    await old.mark(U, id(13), exp as never);                       // after a rollback
    const r = await strict(Now, unverifiedKey(U));
    expect(r).toBeInstanceOf(DamagedValue);
    await expect(now.get(U, id(13))).rejects.toThrow();            // the payment screen reads 'unreadable': closed
    await expect(now.mark(U, id(14), exp as never)).rejects.toThrow();   // and the record is never written over
    await expect(old.get(U, id(13))).resolves.not.toBeNull();       // the released version still has every mark
  });

  it("booking recovery: the released version clears the record; back here it is DAMAGED (reviewed), never silently empty or the old marks", async () => {
    const now = new UnverifiedBookings(Now); for (let i = 1; i <= 3; i++) await now.mark(U, id(i), exp as never);
    await Released.removeItem(unverifiedKey(U));
    expect(await strict(Now, unverifiedKey(U))).toBeInstanceOf(DamagedValue);
  });
});

describe("removeIfOwner: damaged storage is unknown, never absent", () => {
  const corrupt: [string, () => void][] = [
    ["a chunk of the committed generation is missing", () => { const h = JSON.parse(mockKeystore.get(`${KEY}__h`)!); mockKeystore.delete(`${KEY}__${h.s}1`); }],
    ["a chunk was altered", () => { const h = JSON.parse(mockKeystore.get(`${KEY}__h`)!); const k = `${KEY}__${h.s}1`; mockKeystore.set(k, mockKeystore.get(k)!.replace("p", "q")); }],
    ["the marker is unparseable", () => { mockKeystore.set(`${KEY}__h`, "{"); }],
    ["the copy differs", () => { mockKeystore.set(`${KEY}__0`, mockKeystore.get(`${KEY}__0`)!.replace("p", "q")); }],
    ["a generation without its marker", () => { mockKeystore.delete(`${KEY}__h`); mockKeystore.delete(`${KEY}__n`); }],
  ];
  it.each(corrupt)("%s → 'failed', nothing removed", async (_w, damage) => {
    await Now.setItem(KEY, session(A));
    damage();
    const before = [...mockKeystore.entries()].sort();
    await expect(Now.removeIfOwner(KEY, A)).resolves.toBe("failed");
    expect([...mockKeystore.entries()].sort()).toEqual(before);
  });
  it("control: an intact session of A is removed; nothing stored at all is 'absent'", async () => {
    await expect(Now.removeIfOwner(KEY, A)).resolves.toBe("absent");
    await Now.setItem(KEY, session(A));
    await expect(Now.removeIfOwner(KEY, A)).resolves.toBe("removed");
    expect([...mockKeystore.keys()].filter((k) => k.startsWith(KEY))).toEqual([]);
  });
});

/**
 * 28 Dec (Paul): a write here that STOPS while it updates the earlier-layout copy, followed by a DOWNGRADE (the released
 * code reads the keystore). At every stop point the released reader must give the old value, the new value, or
 * absent/damaged — never old and new chunks combined — and a booking recovery record must never read as
 * "nothing stored" (lost): it reads whole, or DAMAGED (its payment gate stays closed and it is reviewed).
 */
describe("a write here stopped at any step, then a downgrade to the released code", () => {
  async function everyStop(setup: () => Promise<void>, call: () => Promise<unknown>, check: () => Promise<void>) {
    mockKeystore.clear(); mockBudget = null; await setup();
    const before = mockUsed; await call(); const total = mockUsed - before;
    expect(total).toBeGreaterThan(3);
    for (let k = 0; k <= total; k++) {
      mockKeystore.clear(); mockBudget = null; await setup();
      mockBudget = k; await call().catch(() => undefined); mockBudget = null;
      await check();
    }
  }
  const sized = (tag: string, chunks: number) => JSON.stringify({ access_token: `t-${tag}`, user: { id: A }, pad: tag.repeat(Math.floor((chunks - 0.5) * 1800)) });

  it.each([[3, 3], [4, 2], [2, 4]])("sessions %i → %i chunks: the released reader never returns a mix", async (o, n) => {
    const old = sized("o", o), next = sized("n", n);
    await everyStop(() => Now.setItem(KEY, old), () => Now.setItem(KEY, next), async () => {
      expect([old, next, null]).toContain(await Released.getItem(KEY));
      const s = await strict(Released, KEY);
      if (s instanceof Error) expect(s.name).toBe("DamagedValue"); else expect([old, next]).toContain(s);
    });
  });

  it("booking recovery record 12 → 13 marks: the released code reads 12 or 13 marks, or DAMAGED — never mixed, never lost", async () => {
    const setup = async () => { const now = new UnverifiedBookings(Now); for (let i = 1; i <= 12; i++) await now.mark(U, id(i), exp as never); };
    await everyStop(setup, () => new UnverifiedBookings(Now).mark(U, id(13), exp as never), async () => {
      const s = await strict(Released, unverifiedKey(U));
      expect(s).not.toBeNull();                                   // never "nothing stored"
      const old = new UnverifiedBookings(Released as never);
      if (s instanceof Error) {
        expect(s.name).toBe("DamagedValue");
        await expect(old.get(U, id(1))).rejects.toThrow();       // the released payment gate reads 'unreadable': closed
        return;
      }
      const marks = (JSON.parse(s as string) as { marks: { bookingId: string }[] }).marks.map((m) => m.bookingId);
      expect([12, 13]).toContain(marks.length);
      expect(marks.slice(0, 12)).toEqual(Array.from({ length: 12 }, (_, i) => id(i + 1)));
      await expect(old.get(U, id(1))).resolves.not.toBeNull();
    });
  });

  it("a recovery record REMOVAL stopped at any step: the released code reads it whole or DAMAGED until nothing of it is left", async () => {
    const setup = async () => { const now = new UnverifiedBookings(Now); for (let i = 1; i <= 12; i++) await now.mark(U, id(i), exp as never); };
    await everyStop(setup, () => Now.removeItem(unverifiedKey(U)), async () => {
      const s = await strict(Released, unverifiedKey(U));
      if (s === null) expect([...mockKeystore.keys()].filter((k) => k.startsWith(unverifiedKey(U)) && /__\d+$/.test(k))).toEqual([]);
      else if (s instanceof Error) expect(s.name).toBe("DamagedValue");
      else expect((JSON.parse(s as string) as { marks: unknown[] }).marks).toHaveLength(12);
    });
  });

  it("a first recovery record stopped at any step: the released code reads it whole, DAMAGED, or nothing only if nothing of it was stored", async () => {
    await everyStop(async () => {}, async () => { const now = new UnverifiedBookings(Now); for (let i = 1; i <= 12; i++) await now.mark(U, id(i), exp as never); }, async () => {
      const s = await strict(Released, unverifiedKey(U));
      if (s === null) expect(typeof (await strict(Now, unverifiedKey(U)))).not.toBe("string");   // then nothing was committed here either
      else if (s instanceof Error) expect(s.name).toBe("DamagedValue");
      else expect(() => JSON.parse(s as string)).not.toThrow();
    });
  });
});
