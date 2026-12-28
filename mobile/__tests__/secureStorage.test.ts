const mockStore = new Map<string, string>();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k: string) => (mockStore.has(k) ? mockStore.get(k)! : null)),
  setItemAsync: jest.fn(async (k: string, v: string) => {
    if (v.length > 2048) throw new Error("value too large for SecureStore");
    mockStore.set(k, v);
  }),
  deleteItemAsync: jest.fn(async (k: string) => {
    mockStore.delete(k);
  }),
}));

import { ChunkedSecureStore } from "../lib/secureStorage";

beforeEach(() => mockStore.clear());

describe("ChunkedSecureStore", () => {
  it("round-trips a session far larger than SecureStore's limit", async () => {
    const session = JSON.stringify({ access_token: "a".repeat(5000), refresh_token: "r".repeat(300), user: { id: "u" } });
    await ChunkedSecureStore.setItem("sb-auth-token", session);
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBe(session);
  });

  it("removes chunks left over from a longer previous value", async () => {
    await ChunkedSecureStore.setItem("k", "x".repeat(5000));
    await ChunkedSecureStore.setItem("k", "short");
    expect(await ChunkedSecureStore.getItem("k")).toBe("short");
    expect([...mockStore.keys()].sort()).toEqual(["k__0", "k__b0", "k__h", "k__n"]);   // aux-129: generation "b" + marker + earlier-layout copy
  });

  it("reads a torn value as absent, not as a truncated session", async () => {
    await ChunkedSecureStore.setItem("k", "y".repeat(4000));
    mockStore.delete("k__a1");   // aux-129 layout: generation "a"
    expect(await ChunkedSecureStore.getItem("k")).toBeNull();
  });

  it("removeItem clears every chunk", async () => {
    await ChunkedSecureStore.setItem("k", "z".repeat(4000));
    await ChunkedSecureStore.removeItem("k");
    expect(mockStore.size).toBe(0);
    expect(await ChunkedSecureStore.getItem("k")).toBeNull();
  });

  // review 10 Dec (#405): removeItem now also removes chunks left WITHOUT a count. The sign-in session's own paths
  // (getItem / setItem / removeItem through supabase-js) must behave exactly as before.
  it("sign-in, sign-out, sign-in again: the session round-trips, is gone after sign-out, and a new one is whole", async () => {
    const s1 = JSON.stringify({ access_token: "a".repeat(4500), refresh_token: "r1", user: { id: "u1" } });
    await ChunkedSecureStore.setItem("sb-auth-token", s1);
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBe(s1);
    await ChunkedSecureStore.removeItem("sb-auth-token");                       // sign-out
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBeNull();
    expect(mockStore.size).toBe(0);
    const s2 = JSON.stringify({ access_token: "b".repeat(300), refresh_token: "r2", user: { id: "u2" } });
    await ChunkedSecureStore.setItem("sb-auth-token", s2);
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBe(s2);
  });

  it("removeItem leaves other keys alone (another account's records, other settings)", async () => {
    await ChunkedSecureStore.setItem("sb-auth-token", "x".repeat(4000));
    await ChunkedSecureStore.setItem("courtbook.pending-reservation.v1.u1", "y");
    await ChunkedSecureStore.setItem("sb-auth-token-x", "z");                   // a key that starts with the same text
    await ChunkedSecureStore.removeItem("sb-auth-token");
    expect(await ChunkedSecureStore.getItem("courtbook.pending-reservation.v1.u1")).toBe("y");
    expect(await ChunkedSecureStore.getItem("sb-auth-token-x")).toBe("z");
  });

  it("removeItem also clears chunks left without a count (an interrupted write); the next session is not mixed with them", async () => {
    mockStore.set("sb-auth-token__0", "stale-0"); mockStore.set("sb-auth-token__1", "stale-1");   // no __n
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBeNull();      // unchanged: absent for the session
    await ChunkedSecureStore.removeItem("sb-auth-token");
    expect(mockStore.size).toBe(0);
    await ChunkedSecureStore.setItem("sb-auth-token", "fresh");
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBe("fresh");
  });

  it("session recovery after a torn write is unchanged: getItem still reads it as absent (signed out), never a fragment", async () => {
    await ChunkedSecureStore.setItem("sb-auth-token", "q".repeat(4000));
    mockStore.delete("sb-auth-token__a0");
    expect(await ChunkedSecureStore.getItem("sb-auth-token")).toBeNull();
    await ChunkedSecureStore.removeItem("sb-auth-token");
    expect(mockStore.size).toBe(0);
  });

  it("getItemChecked: absent → null; whole → value; count without a chunk, chunk without a count, bad count → DamagedValue", async () => {
    expect(await ChunkedSecureStore.getItemChecked("k")).toBeNull();
    await ChunkedSecureStore.setItem("k", "w".repeat(4000));
    expect(await ChunkedSecureStore.getItemChecked("k")).toBe("w".repeat(4000));
    mockStore.delete("k__a2");
    await expect(ChunkedSecureStore.getItemChecked("k")).rejects.toMatchObject({ name: "DamagedValue" });
    mockStore.clear(); mockStore.set("k__0", "x");
    await expect(ChunkedSecureStore.getItemChecked("k")).rejects.toMatchObject({ name: "DamagedValue" });
    mockStore.set("k__n", "abc");
    await expect(ChunkedSecureStore.getItemChecked("k")).rejects.toMatchObject({ name: "DamagedValue" });
  });
});
