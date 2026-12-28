/**
 * 28 Dec (Paul, aux-129 hardening): a storage operation that doesn't answer in time is stopped, the key is released
 * without hanging sign-in, and the stopped operation can NEVER change the key later — in particular it can't remove or
 * overwrite a session that another account stored meanwhile.
 */
type Call = { op: "get" | "set" | "delete"; k: string; v?: string };
const mockKeystore = new Map<string, string>();
const mockCalls: Call[] = [];
/** a call matching `hold` waits until released by the test */
let mockHold: ((c: Call) => boolean) | null = null;
const mockHeld: Array<{ c: Call; go: () => void }> = [];
async function mockRun<T>(c: Call, apply: () => T): Promise<T> {
  mockCalls.push(c);
  if (mockHold?.(c)) await new Promise<void>((go) => mockHeld.push({ c, go }));
  return apply();
}
jest.mock("expo-secure-store", () => ({
  getItemAsync: (k: string) => mockRun({ op: "get", k }, () => mockKeystore.get(k) ?? null),
  setItemAsync: (k: string, v: string) => mockRun({ op: "set", k, v }, () => { mockKeystore.set(k, v); }),
  deleteItemAsync: (k: string) => mockRun({ op: "delete", k }, () => { mockKeystore.delete(k); }),
}));
import { ChunkedSecureStore, StorageTimeout, __setStorageTimeout } from "../lib/secureStorage";

const KEY = "sb-test-auth-token";
const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const session = (id: string) => JSON.stringify({ access_token: `t-${id}`, refresh_token: `r-${id}`, user: { id } });
const owner = async () => { const v = await ChunkedSecureStore.getItem(KEY); return v ? (JSON.parse(v) as { user: { id: string } }).user.id : null; };
const tick = () => new Promise((r) => setTimeout(r, 0));
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));
const releaseAll = () => { while (mockHeld.length) mockHeld.shift()!.go(); };

beforeEach(async () => {
  mockHold = null; releaseAll(); await wait(5);
  mockKeystore.clear(); mockCalls.length = 0;
  __setStorageTimeout(40);
});
afterAll(() => __setStorageTimeout(8000));

it("a stuck READ: the removal times out ('failed'), B's sign-in proceeds, and the late answer removes nothing", async () => {
  await ChunkedSecureStore.setItem(KEY, session(A));
  mockHold = (c) => c.op === "get" && /__[ab]0$/.test(c.k);   // A's removal reads the marker, then hangs on chunk 0
  const removal = ChunkedSecureStore.removeIfOwner(KEY, A);
  await wait(60);
  await expect(removal).resolves.toBe("failed");
  mockHold = null;
  await ChunkedSecureStore.setItem(KEY, session(B));          // the key was released at once (no write was in flight)
  const deletesBefore = mockCalls.filter((c) => c.op === "delete").length;
  releaseAll(); await wait(20);                                // the old read answers now, with B's or A's chunk
  expect(mockCalls.filter((c) => c.op === "delete").length).toBe(deletesBefore);   // the stopped removal deleted nothing
  await expect(owner()).resolves.toBe(B);
});

it("a stuck DELETE in flight: B's write waits until it settles, and the stopped removal makes no further change", async () => {
  await ChunkedSecureStore.setItem(KEY, session(A));
  mockHold = (c) => c.op === "delete" && c.k === `${KEY}__h`;   // A's removal: the delete of the commit marker hangs
  const removal = ChunkedSecureStore.removeIfOwner(KEY, A);
  await wait(60);
  await expect(removal).resolves.toBe("failed");                // timed out
  mockHold = null;
  const write = ChunkedSecureStore.setItem(KEY, session(B));
  await wait(10);
  expect(mockCalls.some((c) => c.op === "set" && c.v?.includes(B))).toBe(false);   // B hasn't started: the key is held
  const n = mockCalls.length;
  releaseAll();                                                  // the platform finishes A's one delete
  await write;
  // after the held delete, nothing more from A's removal: the next native call is B's write reading the marker
  expect(mockCalls[n]).toEqual({ op: "get", k: `${KEY}__h` });
  await expect(owner()).resolves.toBe(B);
});

it("a delete that never settles: later operations time out WITHOUT issuing any call (nothing hangs, nothing changes)", async () => {
  await ChunkedSecureStore.setItem(KEY, session(A));
  mockHold = (c) => c.op === "delete";
  await expect(ChunkedSecureStore.removeIfOwner(KEY, A)).resolves.toBe("failed");
  mockHold = null;
  const n = mockCalls.length;
  await expect(ChunkedSecureStore.setItem(KEY, session(B))).rejects.toBeInstanceOf(StorageTimeout);
  await expect(ChunkedSecureStore.getItem(KEY)).rejects.toBeInstanceOf(StorageTimeout);
  expect(mockCalls.slice(n)).toEqual([]);                      // they never started
  releaseAll(); await wait(5);
  await ChunkedSecureStore.setItem(KEY, session(B));            // once it settles, the key works again
  await expect(owner()).resolves.toBe(B);
});

it("a timed-out WRITE of A (e.g. a token refresh) can't land over B's session afterwards", async () => {
  await ChunkedSecureStore.setItem(KEY, session(A));
  mockHold = (c) => c.op === "set" && /__[ab]0$/.test(c.k) && !!c.v?.includes(A);
  const refresh = ChunkedSecureStore.setItem(KEY, session(A).replace("t-", "t2-"));
  await wait(60);
  await expect(refresh).rejects.toBeInstanceOf(StorageTimeout);
  mockHold = null;
  const write = ChunkedSecureStore.setItem(KEY, session(B));
  await wait(10);
  releaseAll();                                                  // A's held chunk write lands now, BEFORE B's write starts
  await write;
  await expect(owner()).resolves.toBe(B);
  expect(mockCalls.filter((c) => c.op === "set" && c.k === `${KEY}__h`).length).toBe(2);   // A's commit never ran (initial + B)
});

it("an operation that timed out while waiting its turn never runs", async () => {
  await ChunkedSecureStore.setItem(KEY, session(A));
  const setup = mockCalls.length;
  mockHold = (c) => c.op === "get";
  const first = ChunkedSecureStore.getItem(KEY);                // holds the key (reads are released at once on timeout)
  const second = ChunkedSecureStore.removeIfOwner(KEY, A);       // waits behind it
  await wait(60);
  await expect(first).rejects.toBeInstanceOf(StorageTimeout);
  await expect(second).resolves.toBe("failed");
  mockHold = null; releaseAll(); await wait(10);
  expect(mockCalls.slice(setup).some((c) => c.op !== "get")).toBe(false);   // neither operation changed anything
  await expect(owner()).resolves.toBe(A);                         // A's session was left as it was
});

it("normal operations are unchanged and finish well within the limit", async () => {
  __setStorageTimeout(8000);
  await ChunkedSecureStore.setItem(KEY, session(A));
  await expect(owner()).resolves.toBe(A);
  await expect(ChunkedSecureStore.removeIfOwner(KEY, B)).resolves.toBe("other");
  await expect(ChunkedSecureStore.removeIfOwner(KEY, A)).resolves.toBe("removed");
  await expect(ChunkedSecureStore.getItem(KEY)).resolves.toBeNull();
  await tick();
});
