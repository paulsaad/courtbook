/**
 * 28 Dec (Paul + Main, #517): the sign-out after an account deletion (lib/accountClosing.ts signOutAccount) reads the
 * session three ways (user / none / unknown). An unreadable session never authorizes a local sign-out, with no session
 * there is nothing to sign out, and the outcome is read again and reported as it is. Each case asserts whether the
 * revocation (admin.signOut) and the local sign-out (signOut) were called.
 */
jest.mock("../lib/supabase", () => ({ supabase: {} }));
import { readFileSync } from "fs";
import { join } from "path";
import {
  closedAlert, CLOSED_ELSEWHERE, CLOSED_KEPT_TEXT, CLOSED_TEXT, CLOSED_TITLE, closeMyAccount, HANDOVER_TEXT, OTHER_ACCOUNT_TITLE,
  phoneOf, readSession, SESSION_UNKNOWN, SESSION_UNKNOWN_TITLE, signOutAccount, type CloseAuth,
} from "../lib/accountClosing";

const A = "aaaaaaaa-0000-4000-8000-00000000000a", B = "bbbbbbbb-0000-4000-8000-00000000000b";
type Answer = { data: { session: unknown }; error: unknown };
const as = (id: string | null): Answer => ({ data: { session: id ? { access_token: `t-${id}`, user: { id } } : null }, error: null });
const errorAnswer: Answer = { data: { session: null }, error: { name: "AuthRetryableFetchError", message: "Network request failed" } };
const THROW = new Error("keychain unavailable");

/** the reads in order (the last repeats); the local sign-out empties the session unless `signOut` says otherwise */
function phone(reads: Array<Answer | Error>, signOut: "ok" | "error" | "throw" = "ok") {
  let i = 0, gone = false;
  const a = {
    getSession: jest.fn(async () => { if (gone) return as(null); const r = reads[Math.min(i++, reads.length - 1)]; if (r instanceof Error) throw r; return r; }),
    admin: { signOut: jest.fn(async () => ({ error: null })) },
    signOut: jest.fn(async () => {
      if (signOut === "throw") throw new Error("storage");
      if (signOut === "error") return { error: { message: "storage" } };
      gone = true; return { error: null };
    }),
  };
  return a as typeof a & CloseAuth;
}

describe("Main's cases (#517)", () => {
  it("first read throws → unknown; no revocation, no local sign-out", async () => {
    const auth = phone([THROW]);
    await expect(signOutAccount(auth, A)).resolves.toBe("unknown");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("first read returns { error } → unknown; no revocation, no local sign-out", async () => {
    const auth = phone([errorAnswer]);
    await expect(signOutAccount(auth, A)).resolves.toBe("unknown");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("second read throws after a successful revoke → unknown; revoked, no local sign-out", async () => {
    const auth = phone([as(A), THROW]);
    await expect(signOutAccount(auth, A)).resolves.toBe("unknown");
    expect(auth.admin.signOut.mock.calls).toEqual([[`t-${A}`, "global"]]);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("second read is another account → elsewhere; A revoked, B not signed out", async () => {
    const auth = phone([as(A), as(B)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("elsewhere");
    expect(auth.admin.signOut.mock.calls).toEqual([[`t-${A}`, "global"]]);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("both reads are subject → revoked and signed out; done", async () => {
    const auth = phone([as(A), as(A)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("done");
    expect(auth.admin.signOut.mock.calls).toEqual([[`t-${A}`, "global"]]);
    expect(auth.signOut.mock.calls).toEqual([[{ scope: "local" }]]);
    // the last read is directly before the local sign-out
    expect(auth.getSession.mock.invocationCallOrder[1]).toBeLessThan(auth.signOut.mock.invocationCallOrder[0]);
    expect(auth.admin.signOut.mock.invocationCallOrder[0]).toBeLessThan(auth.getSession.mock.invocationCallOrder[1]);
  });
  it("no session → done; nothing to sign out, so neither is called (Paul, 28 Dec)", async () => {
    const auth = phone([as(null)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("done");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("first read is subject, second is unknown ({ error }) → revoked, no local sign-out; unknown", async () => {
    const auth = phone([as(A), errorAnswer]);
    await expect(signOutAccount(auth, A)).resolves.toBe("unknown");
    expect(auth.admin.signOut).toHaveBeenCalledTimes(1);
    expect(auth.signOut).not.toHaveBeenCalled();
  });
});

describe("further cases", () => {
  it("first read is another account → elsewhere; nothing revoked or signed out", async () => {
    const auth = phone([as(B)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("elsewhere");
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("subject's session became none between revoke and sign-out → done, no local sign-out", async () => {
    const auth = phone([as(A), as(null)]);
    await expect(signOutAccount(auth, A)).resolves.toBe("done");
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it.each([
    ["a session with no account id", { data: { session: { access_token: "t" } }, error: null }],
    ["an error together with a session", { data: { session: { access_token: "t", user: { id: A } } }, error: { message: "x" } }],
  ])("%s is unknown, never none or a user", async (_w, answer) => {
    await expect(readSession(phone([answer as Answer]))).resolves.toEqual({ kind: "unknown" });
  });
  it("no subject → unknown, the session isn't even read", async () => {
    const auth = phone([as(A)]);
    await expect(signOutAccount(auth, null)).resolves.toBe("unknown");
    expect(auth.getSession).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it.each(["error", "throw"] as const)("the local sign-out fails (%s) and the phone still holds A → kept, never 'done'", async (how) => {
    const auth = phone([as(A), as(A), as(A)], how);
    await expect(signOutAccount(auth, A)).resolves.toBe("kept");
    expect(auth.signOut).toHaveBeenCalledTimes(1);
  });
  it("the read after the local sign-out fails → unknown", async () => {
    const auth = phone([as(A), as(A), THROW], "error");
    await expect(signOutAccount(auth, A)).resolves.toBe("unknown");
  });
});

describe("what the screen says", () => {
  it("unknown → the shared neutral text (word for word), nothing of either account; no hand-over note", () => {
    expect(SESSION_UNKNOWN).toBe("We couldn't check which account is signed in here, so nobody was signed out and nothing else was changed. Open this page again.");
    expect(closedAlert("unknown", [HANDOVER_TEXT])).toEqual({ title: SESSION_UNKNOWN_TITLE, body: SESSION_UNKNOWN });
    expect(SESSION_UNKNOWN_TITLE).not.toMatch(/closed|deleted/i);
  });
  it("elsewhere → CLOSED_ELSEWHERE under a neutral title (not 'Your account is closed.'), no hand-over note", () => {
    expect(closedAlert("elsewhere", [HANDOVER_TEXT])).toEqual({ title: OTHER_ACCOUNT_TITLE, body: CLOSED_ELSEWHERE });
  });
  it("kept → the closed account is told this phone couldn't be signed out; done → the approved text", () => {
    expect(closedAlert("kept", [HANDOVER_TEXT])).toEqual({ title: CLOSED_TITLE, body: `${CLOSED_KEPT_TEXT}\n\n${HANDOVER_TEXT}` });
    expect(CLOSED_KEPT_TEXT).not.toMatch(/You've been signed out/);
    expect(closedAlert("done", [null])).toEqual({ title: CLOSED_TITLE, body: CLOSED_TEXT });
  });
  it("closeMyAccount carries the outcome to the screen (unknown after a committed close)", async () => {
    const auth = phone([as(A), THROW]);   // the dispatch read, then the sign-out's first read fails
    const rpc = jest.fn(async () => ({ data: { closed: true, handovers: 1 }, error: null }));
    const r = await closeMyAccount(rpc, auth, A);
    expect(r).toEqual({ ok: true, handovers: 1, phone: "unknown" });
    expect(phoneOf(r as { phone: "unknown" })).toBe("unknown");
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("Arabic exists for every new text", () => {
    const ar = JSON.parse(readFileSync(join(__dirname, "../lib/i18n/ar.json"), "utf8")) as Record<string, string>;
    for (const t of [SESSION_UNKNOWN, SESSION_UNKNOWN_TITLE, OTHER_ACCOUNT_TITLE, CLOSED_KEPT_TEXT]) expect(ar[t]).toMatch(/[\u0600-\u06FF]/);
  });
});

describe("the deletion screen", () => {
  const screen = readFileSync(join(__dirname, "../components/DeleteAccount.tsx"), "utf8");
  it("sameAccount(): an unreadable session (sessionUser → null) never counts as the same account", async () => {
    expect(screen).toMatch(/const sameAccount = async \(\) => !!who && \(await sessionUser\(supabase\.auth\)\) === who;/);
    const { sessionUser } = jest.requireActual("../lib/accountClosing") as typeof import("../lib/accountClosing");
    const who = A;
    const sameAccount = async (auth: CloseAuth) => !!who && (await sessionUser(auth)) === who;   // the screen's expression
    await expect(sameAccount(phone([THROW]))).resolves.toBe(false);
    await expect(sameAccount(phone([errorAnswer]))).resolves.toBe(false);
    await expect(sameAccount(phone([as(null)]))).resolves.toBe(false);
    await expect(sameAccount(phone([as(A)]))).resolves.toBe(true);
  });
  it("every sign-out after a deletion goes through signOutAccount (no unchecked local sign-out left on the screen)", () => {
    expect(screen).not.toMatch(/supabase\.auth\.signOut\(/);
  });
});
