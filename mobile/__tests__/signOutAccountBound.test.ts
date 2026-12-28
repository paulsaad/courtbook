/**
 * 28 Dec (Paul, before C2): the sign-out after an account deletion (lib/accountClosing.ts signOutAccount) never clears
 * a session it can't attribute to the deleted account, and the message says what this phone shows now.
 *   1. the session read throws or answers with an error          → nothing revoked or cleared; "unconfirmed"
 *   2. account B signs in while A's deletion is processed          → B untouched; "elsewhere"
 *   3. the switch happens immediately before the local removal     → the removal is by owner, one step on the key
 *   4. the local removal fails                                     → reported ("kept" / "unconfirmed"), never "done"
 */
const mockKeystore = new Map<string, string>();
let mockDelay: (op: string, k: string) => Promise<void> = async () => {};
jest.mock("expo-secure-store", () => ({
  getItemAsync: async (k: string) => { await mockDelay("get", k); return mockKeystore.get(k) ?? null; },
  setItemAsync: async (k: string, v: string) => { await mockDelay("set", k); mockKeystore.set(k, v); },
  deleteItemAsync: async (k: string) => { await mockDelay("delete", k); mockKeystore.delete(k); },
}));
jest.mock("../lib/supabase", () => ({ supabase: { auth: { storageKey: "sb-test-auth-token" } } }));
import { readFileSync } from "fs";
import { join } from "path";
import {
  closedAlert, CLOSED_ELSEWHERE, CLOSED_KEPT_TEXT, CLOSED_TEXT, CLOSED_TITLE, closeMyAccount, HANDOVER_TEXT, OTHER_ACCOUNT_TITLE,
  PHONE_UNCONFIRMED, PHONE_UNCONFIRMED_TITLE, phoneOf, readSession, signOutAccount, type CloseAuth,
} from "../lib/accountClosing";
import { ChunkedSecureStore, removeIfOwnerIn } from "../lib/secureStorage";
import { forgetLocalSession, onLocalSessionRemoved } from "../lib/localSession";

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
const ses = (id: string) => ({ access_token: `t-${id}`, user: { id } });
type Answer = { data: { session: unknown }; error: unknown };

/** auth over a list of answers (each read takes the next; the last repeats), with a removal that obeys `removal` */
function phone(reads: Array<Answer | Error>, removal: (id: string) => Promise<"removed" | "absent" | "other" | "failed"> = async () => "removed") {
  let i = 0;
  const getSession = jest.fn(async () => { const r = reads[Math.min(i++, reads.length - 1)]; if (r instanceof Error) throw r; return r; });
  return {
    getSession,
    admin: { signOut: jest.fn(async () => ({ error: null })) },
    signOut: jest.fn(async () => ({ error: null })),
    forgetLocal: jest.fn(removal),
  } as unknown as CloseAuth & { getSession: jest.Mock; admin: { signOut: jest.Mock }; signOut: jest.Mock; forgetLocal: jest.Mock };
}
const as = (id: string | null): Answer => ({ data: { session: id ? ses(id) : null }, error: null });
const failedRead: Answer = { data: { session: null }, error: { name: "AuthRetryableFetchError", message: "Network request failed" } };

describe("1. an unreadable session authorizes nothing", () => {
  it.each([
    ["the read throws", [new Error("keychain unavailable")]],
    ["the read answers with an error (session null)", [failedRead]],
    ["the read answers with an error AND a session", [{ data: { session: ses(A) }, error: { message: "refresh failed" } }]],
    ["a session with no account id", [{ data: { session: { access_token: "t" } }, error: null }]],
  ])("%s → unconfirmed; nothing revoked, nothing cleared", async (_w, reads) => {
    const auth = phone(reads as Array<Answer | Error>);
    await expect(signOutAccount(auth, A)).resolves.toBe("unconfirmed");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.forgetLocal).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("readSession separates none / user / unknown", async () => {
    await expect(readSession(phone([as(null)]))).resolves.toEqual({ kind: "none" });
    await expect(readSession(phone([as(A)]))).resolves.toEqual({ kind: "user", id: A, token: `t-${A}` });
    await expect(readSession(phone([new Error("x")]))).resolves.toEqual({ kind: "unknown" });
    await expect(readSession(phone([failedRead]))).resolves.toEqual({ kind: "unknown" });
  });
  it("the read after the removal fails → unconfirmed, not done", async () => {
    const auth = phone([as(A), new Error("keychain unavailable")]);
    await expect(signOutAccount(auth, A)).resolves.toBe("unconfirmed");
    expect(auth.forgetLocal).toHaveBeenCalledWith(A);
  });
  it("through closeMyAccount: the close is reported with the neutral phone outcome", async () => {
    // dispatch read (A), then the sign-out's first read throws
    const auth = phone([as(A), new Error("keychain unavailable")]);
    const rpc = jest.fn(async () => ({ data: { closed: true, handovers: 1 }, error: null }));
    const r = await closeMyAccount(rpc, auth, A);
    expect(r).toEqual({ ok: true, handovers: 1, phone: "unconfirmed" });
    expect(auth.forgetLocal).not.toHaveBeenCalled();
    expect(closedAlert(phoneOf(r as { phone: "unconfirmed" }), [HANDOVER_TEXT])).toEqual({ title: PHONE_UNCONFIRMED_TITLE, body: PHONE_UNCONFIRMED });
  });
});

describe("2. B signs in while A's deletion is processed", () => {
  it("B already signed in at the sign-out → elsewhere; nothing of B touched", async () => {
    const auth = phone([as(B)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("elsewhere");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.forgetLocal).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("B signs in during A's revocation → the removal finds B ('other') → elsewhere; only A's token revoked", async () => {
    const auth = phone([as(A), as(B)], async () => "other");
    await expect(signOutAccount(auth, A)).resolves.toBe("elsewhere");
    expect(auth.admin.signOut.mock.calls).toEqual([[`t-${A}`, "global"]]);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("B signs in right after A's removal → elsewhere (B is the one looking; A's outcome isn't shown)", async () => {
    const auth = phone([as(A), as(B)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("elsewhere");
    expect(closedAlert("elsewhere", [HANDOVER_TEXT])).toEqual({ title: OTHER_ACCOUNT_TITLE, body: CLOSED_ELSEWHERE });
  });
  it("no subject → nothing touched, neutral", async () => {
    const auth = phone([as(A)]);
    await expect(signOutAccount(auth, null)).resolves.toBe("unconfirmed");
    expect(auth.getSession).not.toHaveBeenCalled();
  });
});

describe("3. a switch immediately before the local removal (the stored session, one step on its key)", () => {
  const KEY = "sb-test-auth-token";
  const stored = (id: string) => JSON.stringify({ ...ses(id), refresh_token: `r-${id}`, expires_at: 9999999999 });
  beforeEach(() => { mockKeystore.clear(); mockDelay = async () => {}; });
  const ownerNow = async () => { const v = await ChunkedSecureStore.getItem(KEY); return v ? (JSON.parse(v) as { user: { id: string } }).user.id : null; };

  it("B's sign-in write started just before the removal: B's session stays", async () => {
    await ChunkedSecureStore.setItem(KEY, stored(A));
    mockDelay = (op) => new Promise((r) => setTimeout(r, op === "set" ? 15 : 1));   // B's write is slow
    const write = ChunkedSecureStore.setItem(KEY, stored(B));
    const removal = ChunkedSecureStore.removeIfOwner(KEY, A);
    await Promise.all([write, removal]);
    await expect(removal).resolves.toBe("other");
    await expect(ownerNow()).resolves.toBe(B);
  });
  it("the removal started just before B's sign-in write: A's removed, then B's session is stored", async () => {
    await ChunkedSecureStore.setItem(KEY, stored(A));
    mockDelay = (op) => new Promise((r) => setTimeout(r, op === "delete" ? 15 : 1));   // the removal is slow
    const removal = ChunkedSecureStore.removeIfOwner(KEY, A);
    const write = ChunkedSecureStore.setItem(KEY, stored(B));
    await Promise.all([write, removal]);
    await expect(removal).resolves.toBe("removed");
    await expect(ownerNow()).resolves.toBe(B);
  });
  it("control: without the per-key order, the same timing loses B's session", async () => {
    // the unserialized read-then-remove (what the removal would be without serial()): it reads A, B is then written, and
    // the late removal deletes B's chunks
    await ChunkedSecureStore.setItem(KEY, stored(A));
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const SecureStore = require("expo-secure-store") as typeof import("expo-secure-store");
    const before = await SecureStore.getItemAsync(`${KEY}__a0`);            // A's committed generation (aux-129 layout)
    await ChunkedSecureStore.setItem(KEY, stored(B));                       // B signs in between the read and the removal
    if (before && JSON.parse(before).user.id === A) { await SecureStore.deleteItemAsync(`${KEY}__n`); await SecureStore.deleteItemAsync(`${KEY}__h`); }   // the late removal's first steps
    await expect(ownerNow()).resolves.toBeNull();                           // B is gone: the race the order prevents
  });
  it("an unreadable stored value is never removed (damaged / no owner)", async () => {
    const mem = new Map<string, string>([["k", "{not json"]]);
    const s = { getItem: async (k: string) => mem.get(k) ?? null, removeItem: async (k: string) => { mem.delete(k); } };
    await expect(removeIfOwnerIn(s, "k", A)).resolves.toBe("failed");
    mem.set("k", JSON.stringify({ access_token: "t" }));
    await expect(removeIfOwnerIn(s, "k", A)).resolves.toBe("failed");
    expect(mem.has("k")).toBe(true);
    mem.set("k", stored(B));
    await expect(removeIfOwnerIn(s, "k", A)).resolves.toBe("other");
    expect(mem.has("k")).toBe(true);
    mem.delete("k");
    await expect(removeIfOwnerIn(s, "k", A)).resolves.toBe("absent");
  });
  it("forgetLocalSession on the device key: removes only A's, and tells the session screen", async () => {
    await ChunkedSecureStore.setItem(KEY, stored(B));
    const seen = jest.fn();
    const off = onLocalSessionRemoved(seen);
    await expect(forgetLocalSession(A)).resolves.toBe("other");
    expect(seen).not.toHaveBeenCalled();
    await ChunkedSecureStore.setItem(KEY, stored(A));
    await expect(forgetLocalSession(A)).resolves.toBe("removed");
    expect(seen).toHaveBeenCalledTimes(1);
    off();
    await expect(ownerNow()).resolves.toBeNull();
  });
});

describe("4. the local removal fails", () => {
  it.each([
    ["answers 'failed'", async () => "failed" as const],
    ["throws", async () => { throw new Error("keychain locked"); }],
  ])("the removal %s and the phone still holds A → kept (A is the one looking)", async (_w, removal) => {
    const auth = phone([as(A)], removal as never);
    await expect(signOutAccount(auth, A)).resolves.toBe("kept");
    expect(auth.signOut).not.toHaveBeenCalled();
    const m = closedAlert("kept", [HANDOVER_TEXT]);
    expect(m.title).toBe(CLOSED_TITLE);
    expect(m.body).toBe(`${CLOSED_KEPT_TEXT}\n\n${HANDOVER_TEXT}`);
    expect(m.body).not.toMatch(/You've been signed out/);
  });
  it("no bound removal available → nothing cleared (fail closed), kept", async () => {
    const auth = phone([as(A)]);
    delete (auth as { forgetLocal?: unknown }).forgetLocal;
    await expect(signOutAccount(auth, A)).resolves.toBe("kept");
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("the removal fails and the session is then unreadable → unconfirmed", async () => {
    const auth = phone([as(A), failedRead], async () => "failed");
    await expect(signOutAccount(auth, A)).resolves.toBe("unconfirmed");
  });
  it("only a confirmed empty phone is 'done' (plain closed message)", async () => {
    const auth = phone([as(A), as(null)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("done");
    expect(closedAlert("done", [null])).toEqual({ title: CLOSED_TITLE, body: CLOSED_TEXT });
  });
});

describe("source pins", () => {
  const src = readFileSync(join(__dirname, "../lib/accountClosing.ts"), "utf8");
  const body = src.slice(src.indexOf("export async function signOutAccount"), src.indexOf("type OwnerRemovalResult"));
  it("signOutAccount never calls the client library's unbound sign-out", () => {
    expect(body.length).toBeGreaterThan(200);
    expect(body).not.toMatch(/auth\.signOut\(/);
  });
  it("the deletion screen's sign-outs all go through signOutAccount (no unbound supabase.auth.signOut)", () => {
    const screen = readFileSync(join(__dirname, "../components/DeleteAccount.tsx"), "utf8");
    expect(screen).not.toMatch(/supabase\.auth\.signOut\(/);
  });
});
