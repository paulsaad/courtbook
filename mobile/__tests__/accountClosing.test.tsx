/**
 * M2 (0086): one-step account closing in the app. The logic (lib/accountClosing.ts), the screen
 * (components/DeleteAccount.tsx), the wording kept identical to the website's, and the contract with the migration.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), admin: { signOut: jest.fn() } } } }));
jest.mock("../lib/localSession", () => jest.requireActual("./fixtures/localSession").localSessionMock());
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));

declare const require: (m: string) => any; // eslint-disable-line @typescript-eslint/no-explicit-any
declare const __dirname: string;
const fs = require("fs") as { readFileSync: (p: string, enc: string) => string };
const path = require("path") as { join: (...p: string[]) => string };
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import {
  ACCOUNT_CHANGED, CLOSED_ELSEWHERE, signOutAccount, bearerRpc,
  closeMyAccount, signOutIfClosed, CLOSE_FAILED, CLOSE_UNKNOWN, CLOSED_TEXT, CLOSED_TITLE, CONFIRM_TEXT, CONFIRM_TITLE,
  PROCESSING_PAUSED, REAUTH_TEXT, REAUTH_UNREACHABLE, legacyRequestText, sendReauthCode, verifyAndClose,
  NO_OWN_SESSION, OTHER_ACCOUNT_RESTORED, OTHER_ACCOUNT_SIGNED_OUT, OTHER_ACCOUNT_UNCONFIRMED,
} from "../lib/accountClosing";
import { DeleteAccount } from "../components/DeleteAccount";

const MIGRATION = fs.readFileSync(path.join(__dirname, "../../supabase/migrations/0086_account_deletion_one_confirmation.sql"), "utf8");
const WEB_COPY = fs.readFileSync(path.join(__dirname, "../../src/lib/deletion/copy.ts"), "utf8");
const ok = (data: unknown = null) => ({ data, error: null });
const err = (message: string) => ({ data: null, error: { message } });

describe("wording and contract", () => {
  it("the app's texts are the website's, word for word (the product name aside, during the MatchSlot rebrand)", () => {
    // The website says MatchSlot from #190; the app follows in its own rebrand batch (#191). Until both ship together,
    // only the product name may differ: every other word must still match.
    const brand = (x: string) => x.replace(/\b(?:MatchSlot|CourtBook)\b/g, "<product>");
    const flat = brand(WEB_COPY.replace(/"\s*\+\s*"/g, ""));
    for (const t of [CONFIRM_TITLE, CONFIRM_TEXT, CLOSED_TITLE, CLOSED_TEXT]) expect(flat).toContain(brand(t));
    // Main M5a: CLOSE_UNKNOWN is the website's word for word once dev/117 is in the tree (int needs both together)
    if (WEB_COPY.includes("CLOSE_UNKNOWN")) expect(flat).toContain(CLOSE_UNKNOWN);
  });
  it("never claims the data has been deleted", () => {
    for (const t of [CONFIRM_TEXT, CLOSED_TITLE, CLOSED_TEXT]) expect(t).not.toMatch(/has been deleted|have been deleted|was deleted|erased/i);
    expect(CONFIRM_TEXT).toMatch(/can't undo/);
  });
  it("close_my_account takes p_via and accepts 'app'", () => {
    expect(MIGRATION).toMatch(/create or replace function close_my_account\(p_via text default 'app'\)/);
    expect(MIGRATION).toContain("p_via not in ('app', 'web')");
  });
  it("older apps keep request/cancel (review 23 Nov), while this app's one-step flow never calls request", () => {
    expect(MIGRATION).toContain("grant execute on function request_account_deletion(text) to authenticated");
    expect(MIGRATION).toContain("grant execute on function cancel_account_deletion() to authenticated");
    const screenSrc = fs.readFileSync(path.join(__dirname, "../components/DeleteAccount.tsx"), "utf8");
    const libSrc = fs.readFileSync(path.join(__dirname, "../lib/accountClosing.ts"), "utf8");
    // cancel stays, for an older app's request. 26 Dec (Main dev/117 5bad5d77): the one exception is the relay panel's
    // "Delete my account in 24 hours" (Hide My Email address, sender not registered): the only call, in graceRequest
    expect(libSrc).not.toMatch(/request_account_deletion/);
    expect(screenSrc.match(/request_account_deletion/g)).toHaveLength(1);
    // Paul A2 + Main correction 1: the one request goes out bound to the account (callAs: its own token)
    expect(screenSrc).toMatch(/const graceRequest = \(\) => step\(async \(\) => \{\n\s+let answer: \{ data: unknown; error: \{ message\?: string \} \| null \} \| null;\n\s+try \{ answer = await callAs\(\(t\) => rpc\("request_account_deletion", \{ p_via: "app" \}, t\)\); \}/);
  });
});

/** 28 Dec: a session sequence plus the owner-bound local removal over it (removal reads the session as stored then) */
function storedSeq<A extends { getSession: jest.Mock | ((...x: never[]) => unknown); forgetLocal: unknown }>(a: A, next: () => Promise<{ data: { session: { user: { id: string } } | null } }>): A {
  let gone = false;
  (a as { getSession: unknown }).getSession = jest.fn(async () => (gone ? { data: { session: null }, error: null } : next()));
  (a as { forgetLocal: unknown }).forgetLocal = jest.fn(async (id: string) => {
    const s = (await next()).data.session;
    if (!s) return "absent";
    if (s.user.id !== id) return "other";
    gone = true; return "removed";
  });
  return a;
}

/** this phone's auth: a session, the confirmed revocation (admin.signOut(jwt, "global")), and the local sign-out */
function phoneAuth(logoutError: { name?: string; code?: string; status?: number } | null = null,
  user: () => Promise<{ data: { user: { id: string } | null }; error: unknown }> = async () => ({ data: { user: { id: "me" } }, error: null })) {
  // 28 Dec: this phone's stored session, modelled; the local removal is by owner (forgetLocal), never auth.signOut
  let current: { access_token: string; user: { id: string } } | null = { access_token: "this-phone", user: { id: "me" } };
  return {
    getUser: jest.fn(user),
    getSession: jest.fn(async () => ({ data: { session: current }, error: null })),
    admin: { signOut: jest.fn(async () => ({ error: logoutError })) },
    signOut: jest.fn(async () => ({ error: null })),
    forgetLocal: jest.fn(async (id: string) => (current === null ? "absent" as const : current.user.id === id ? ((current = null), "removed" as const) : "other" as const)),
  };
}

describe("closeMyAccount", () => {
  it("closes as the person (p_via app), then ends every session (confirmed by Auth), then this phone", async () => {
    const rpc = jest.fn(async () => ok({ status: "closing" }));
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: true });
    expect(rpc).toHaveBeenCalledWith("close_my_account", { p_via: "app" }, "this-phone");
    expect(auth.admin.signOut).toHaveBeenCalledWith("this-phone", "global");
    expect(auth.forgetLocal.mock.calls).toEqual([["me"]]); expect(auth.signOut).not.toHaveBeenCalled();
    expect(rpc.mock.invocationCallOrder[0]).toBeLessThan(auth.admin.signOut.mock.invocationCallOrder[0]);
  });
  // follow-up 27 Nov: the old call, signOut({ scope: "global" }), reported success on 401/403/404 without revoking
  for (const e of [{ name: "AuthApiError", status: 401 }, { name: "AuthApiError", status: 403 }, { name: "AuthApiError", status: 500 }, { name: "AuthRetryableFetchError", status: 0 }]) {
    it(`revocation not confirmed (${e.name} ${e.status}): still closed, and this phone is signed out anyway`, async () => {
      const auth = phoneAuth(e);
      await expect(closeMyAccount(async () => ok(), auth)).resolves.toEqual({ ok: true });
      expect(auth.forgetLocal.mock.calls).toEqual([["me"]]); expect(auth.signOut).not.toHaveBeenCalled();
    });
  }
  it("this phone's session already ended on the server: still closed; this phone signed out", async () => {
    const auth = phoneAuth({ name: "AuthSessionMissingError", status: 404 });
    await expect(closeMyAccount(async () => ok(), auth)).resolves.toEqual({ ok: true });
    expect(auth.forgetLocal.mock.calls).toEqual([["me"]]); expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("never the old unconfirmed global call", async () => {
    const auth = phoneAuth();
    await closeMyAccount(async () => ok(), auth);
    expect(auth.signOut).not.toHaveBeenCalledWith({ scope: "global" });
    expect(auth.signOut).not.toHaveBeenCalled(); expect(auth.forgetLocal.mock.calls).toEqual([["me"]]);
  });
  it("staff and admin are refused with the reason; not signed out", async () => {
    const auth = phoneAuth();
    await expect(closeMyAccount(async () => err("staff_role"), auth)).resolves.toEqual({ ok: false, message: expect.stringMatching(/club role changed while we were closing your account, so nothing was changed\. Please try again\./) });
    await expect(closeMyAccount(async () => err("admin_role"), auth)).resolves.toEqual({ ok: false, message: expect.stringMatching(/Admin accounts/) });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(auth.admin.signOut).not.toHaveBeenCalled();
  });
  it("an error after the close committed: the account is closed, so it still signs out", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok({ status: "closing", closed: true })));
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith("this-phone", "global");
    expect(auth.forgetLocal).toHaveBeenCalledWith("me"); expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("an error with nothing closed: 'nothing was changed', still signed in", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok(null)));
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_FAILED });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(auth.admin.signOut).not.toHaveBeenCalled();
  });
  // A7 (Paul / Main review 26 Dec): "nothing was changed" only when a read shows it; otherwise the outcome is unknown
  it("offline: the close and the follow-up read both throw → unknown (never 'nothing was changed'), still signed in", async () => {
    const rpc = jest.fn(async () => { throw new TypeError("Network request failed"); });
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("lost answer and a failed status read (error object) → unknown", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : err("Network request failed")));
    await expect(closeMyAccount(rpc, phoneAuth())).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
  });
  it("eventual confirmation: the close's answer throws, the read then shows it closed → signed out as deleted", async () => {
    const rpc = jest.fn(async (fn: string) => { if (fn === "close_my_account") throw new TypeError("Network request failed"); return ok({ status: "closing", closed: true }); });
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith("this-phone", "global");
  });
  it("CLOSE_UNKNOWN is the website's text (dev/117 01925b5c), never claims deleted or unchanged, says how to find out", () => {
    expect(CLOSE_UNKNOWN).toBe("We couldn't confirm whether your account was closed. Check your connection, then open this page again. If it was closed, you'll be signed out and told so.");
    expect(CLOSE_UNKNOWN).not.toMatch(/nothing was changed|deleted|erased/i);   // D5 guard
  });
  // Main M5b: a sole owner's close after a lost answer reads 'held': the hand-over must still be shown
  it("lost answer, the read shows 'held' → closed with the hand-over (handovers 1), signed out", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok({ status: "held", closed: true })));
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: true, handovers: 1 });
    expect(auth.admin.signOut).toHaveBeenCalledWith("this-phone", "global");
  });
  // Main M5c: my_account_deletion answers null for a signed-out caller too; trust it only while Auth confirms this account
  it("lost answer, null read, Auth no longer knows this account → unknown, not 'nothing was changed'", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok(null)));
    const auth = phoneAuth(null, async () => ({ data: { user: null }, error: { name: "AuthSessionMissingError" } }));
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
  });
  it("lost answer, null read, Auth check offline → unknown", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok(null)));
    const auth = phoneAuth(null, async () => { throw new TypeError("Network request failed"); });
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("lost answer, null read, no Auth check available → unknown", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok(null)));
    const { getUser: _drop, ...auth } = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
  });
  it("lost answer, null read as this account (Auth confirms) → 'nothing was changed'", async () => {
    const rpc = jest.fn(async (fn: string) => (fn === "close_my_account" ? err("Network request failed") : ok(null)));
    const auth = phoneAuth();
    await expect(closeMyAccount(rpc, auth)).resolves.toEqual({ ok: false, message: CLOSE_FAILED });
    expect(auth.getUser).toHaveBeenCalled();
  });
  it("a refusal reads nothing back", async () => {
    const rpc = jest.fn(async (_fn: string, _a: Record<string, unknown>) => err("admin_role"));
    const auth = phoneAuth();
    await closeMyAccount(rpc, auth);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["close_my_account"]);
    expect(auth.getUser).not.toHaveBeenCalled();
  });
});

/** supabase.auth for the email-code path, with the phone's session store modelled ("me" signed in). */
const ME = { access_token: "this-phone", refresh_token: "this-phone-refresh", user: { id: "me" } };
function codeAuth(verify: () => Promise<{ data: { user: { id: string } | null }; error: unknown }>, fail: { restore?: boolean; signOut?: boolean } = {}) {
  let current: { access_token: string; refresh_token: string; user?: { id: string } | null } | null = ME;
  return {
    getUser: async () => ({ data: { user: { email: "p@example.com" } } }),
    signInWithOtp: jest.fn(async () => ({ error: null })),
    verifyOtp: jest.fn(async () => { const r = await verify(); if (!r.error) current = { access_token: "other", refresh_token: "other-refresh", user: r.data.user }; return r; }),
    getSession: jest.fn(async () => ({ data: { session: current } })),
    setSession: jest.fn(async () => { if (fail.restore) return { error: { message: "refresh_token_not_found" } }; current = ME; return { error: null }; }),
    signOut: jest.fn(async () => { if (fail.signOut) return { error: { message: "storage" } }; current = null; return { error: null }; }),
    current: () => current,
  };
}

describe("review 29 Nov: the email code must sign in the same account (verifyAndClose)", () => {
  it("a code that signs in a DIFFERENT account closes nothing and puts the original session back", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "someone-else" } }, error: null }));
    const rpc = jest.fn();
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "123456")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_RESTORED });
    expect(rpc).not.toHaveBeenCalled();
    expect(otp.setSession).toHaveBeenCalledWith({ access_token: "this-phone", refresh_token: "this-phone-refresh" });
    expect(otp.current()).toBe(ME);
  });
  it("restore fails: signed out on this phone, confirmed", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "someone-else" } }, error: null }), { restore: true });
    await expect(verifyAndClose(otp, jest.fn(), phoneAuth(), "p@example.com", "123456")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_SIGNED_OUT });
    expect(otp.current()).toBeNull();
  });
  it("restore and sign-out both fail: nothing closed, and it does not claim the phone is signed out", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "someone-else" } }, error: null }), { restore: true, signOut: true });
    const rpc = jest.fn();
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "123456")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_UNCONFIRMED });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("a code answer without a user is not trusted: nothing closed", async () => {
    const otp = codeAuth(async () => ({ data: { user: null }, error: null }));
    const rpc = jest.fn();
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "123456")).resolves.toEqual({ ok: false, message: OTHER_ACCOUNT_RESTORED });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("with no signed-in account, the code is not even checked and nothing is closed", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "me" } }, error: null }));
    otp.getSession.mockResolvedValue({ data: { session: null } } as never);
    const rpc = jest.fn();
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "123456")).resolves.toEqual({ ok: false, message: NO_OWN_SESSION });
    expect(otp.verifyOtp).not.toHaveBeenCalled();
    expect(rpc).not.toHaveBeenCalled();
  });
});

describe("review 23 Nov", () => {
  it("signed in too long ago: asks for a code; nothing closed, not signed out", async () => {
    const auth = phoneAuth();
    await expect(closeMyAccount(async () => err("reauth_required"), auth)).resolves.toEqual({ ok: false, reauth: true });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("automatic processing not running: says to try later or use the website; nothing closed", async () => {
    await expect(closeMyAccount(async () => err("processing_unavailable"), phoneAuth())).resolves.toEqual({ ok: false, message: PROCESSING_PAUSED });
  });
  it("review 30 Nov: getUser rejecting (network) returns a retry message, sends nothing and never throws", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "me" } }, error: null }));
    (otp as unknown as { getUser: () => Promise<never> }).getUser = async () => { throw new TypeError("Network request failed"); };
    await expect(sendReauthCode(otp)).resolves.toEqual({ message: REAUTH_UNREACHABLE });
    expect(otp.signInWithOtp).not.toHaveBeenCalled();
  });
  it("the code goes to the account's own address and never creates an account; then the same close", async () => {
    const otp = codeAuth(async () => ({ data: { user: { id: "me" } }, error: null }));
    await expect(sendReauthCode(otp)).resolves.toEqual({ email: "p@example.com" });
    expect(otp.signInWithOtp).toHaveBeenCalledWith({ email: "p@example.com", options: { shouldCreateUser: false } });
    const rpc = jest.fn(async () => ({ data: { status: "closing" }, error: null }));
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "12 34 56")).resolves.toEqual({ ok: true });
    expect(otp.verifyOtp).toHaveBeenCalledWith({ email: "p@example.com", token: "123456", type: "email" });
    expect(rpc).toHaveBeenCalledWith("close_my_account", { p_via: "app" }, "this-phone");
  });
  it("a wrong code closes nothing", async () => {
    const otp = codeAuth(async () => ({ data: { user: null }, error: { message: "invalid" } }));
    const rpc = jest.fn();
    await expect(verifyAndClose(otp, rpc, phoneAuth(), "p@example.com", "000000")).resolves.toEqual({ ok: false, message: expect.stringMatching(/code didn't work/) });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("the app's texts for these are the website's", () => {
    const flat = WEB_COPY.replace(/"\s*\+\s*"/g, "");
    expect(flat).toContain(REAUTH_TEXT);
    expect(legacyRequestText("2026-11-23T10:00:00Z")).toMatch(/It will be deleted after 24 November at 12:00 \(Beirut time\) unless you keep it/);
  });
});

describe("signOutIfClosed (cold start, sign-in)", () => {
  it("a closed account is signed out on this device", async () => {
    const signOut = jest.fn(async () => ({ error: null }));
    await expect(signOutIfClosed(async () => ok({ status: "closed", closed: true }), signOut)).resolves.toBe(true);
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("an open account, no record, 0079's shape (no 'closed') or an error: nothing happens", async () => {
    const signOut = jest.fn();
    const forget = jest.fn(async () => {});
    for (const r of [ok(null), ok({ status: "requested", requested_at: "x" }), err("PGRST202")]) {
      await expect(signOutIfClosed(async () => r, signOut, forget)).resolves.toBe(false);
    }
    expect(signOut).not.toHaveBeenCalled();
    expect(forget).not.toHaveBeenCalled();   // WS7: an open (or unreadable) account keeps its unresolved records
  });
  it("WS7: closed elsewhere, or this phone's close answer was lost: signed out, then that account's records removed", async () => {
    const order: string[] = [];
    const signOut = jest.fn(async () => { order.push("signOut"); return { error: null }; });
    const forget = jest.fn(async () => { order.push("forget"); });
    await expect(signOutIfClosed(async () => ok({ status: "closed", closed: true }), signOut, forget)).resolves.toBe(true);
    expect(order).toEqual(["signOut", "forget"]);
  });
  it("gate 5: the person switched accounts while the answer was on its way: nobody is signed out, only the checked account's records go", async () => {
    const signOut = jest.fn(async () => ({ error: null }));
    const forget = jest.fn(async () => {});
    await expect(signOutIfClosed(async () => ok({ status: "closed", closed: true }), signOut, forget, () => false)).resolves.toBe(false);
    expect(signOut).not.toHaveBeenCalled();
    expect(forget).toHaveBeenCalledTimes(1);
  });
  it("WS7: a failing cleanup does not undo the sign-out", async () => {
    const signOut = jest.fn(async () => ({ error: null }));
    await expect(signOutIfClosed(async () => ok({ status: "closed", closed: true }), signOut, async () => { throw new Error("storage"); })).resolves.toBe(true);
    expect(signOut).toHaveBeenCalled();
  });
});

describe("the Delete account card", () => {
  const rpc = supabase.rpc as jest.Mock;
  const signOut = supabase.auth.signOut as jest.Mock;
  const getSession = supabase.auth.getSession as jest.Mock;
  const logout = supabase.auth.admin.signOut as jest.Mock;
  let alert: jest.SpyInstance;
  beforeEach(() => {
    rpc.mockReset(); signOut.mockReset(); getSession.mockReset(); logout.mockReset();
    signOut.mockResolvedValue({ error: null });
    getSession.mockResolvedValue({ data: { session: { access_token: "this-phone", user: { id: "me" } } }, error: null });
    logout.mockResolvedValue({ error: null });
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? ok(null) : ok({ status: "closing" })));
    alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  });
  afterEach(() => alert.mockRestore());

  it("one confirmation with the D5 text: Keep my account / Delete my account", async () => {
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    expect(alert).toHaveBeenCalledTimes(1);
    const [title, body, buttons] = alert.mock.calls[0];
    expect(title).toBe(CONFIRM_TITLE);
    expect(body).toBe(CONFIRM_TEXT);
    expect(buttons.map((b: { text: string; style: string }) => [b.text, b.style])).toEqual([["Keep my account", "cancel"], ["Delete my account", "destructive"]]);
    expect(rpc).not.toHaveBeenCalledWith("close_my_account", expect.anything());
  });
  it("confirming closes, signs out, and shows the closed message", async () => {
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
    expect(rpc).toHaveBeenCalledWith("close_my_account", { p_via: "app" });
    expect(jest.requireActual("./fixtures/builderRpc").bearers).toContain("this-phone");   // sent with this account's own token
    expect(logout).toHaveBeenCalledWith("this-phone", "global");
    expect(jest.requireActual("./fixtures/localSession").localSessionCalls).toContain("me");   // 28 Dec: bound local removal
    expect(signOut).not.toHaveBeenCalled();
  });
  it("a refusal is shown on the card", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? ok(null) : err("staff_role")));
    await render(<DeleteAccount />);
    fireEvent.press(await screen.findByTestId("delete-account-request"));
    void alert.mock.calls[0][2][1].onPress();
    expect(await screen.findByText(/club role changed while we were closing your account/)).toBeTruthy();
    expect(screen.getByRole("alert")).toBeTruthy();
    expect(signOut).not.toHaveBeenCalled();
  });
  it("before 0079 (function missing): nothing is drawn", async () => {
    rpc.mockImplementation(async () => err("Could not find the function"));
    await render(<DeleteAccount />);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_account_deletion", {}));   // now sent with the account's own token (bound)
    await act(async () => {});
    expect(screen.queryByTestId("delete-account")).toBeNull();
  });
});

describe("approved closed wording (Paul, 23 Nov)", () => {
  it("title and first sentence read exactly as approved", () => {
    const { CLOSED_TITLE, CLOSED_TEXT } = require("../lib/accountClosing");
    expect(`${CLOSED_TITLE} ${CLOSED_TEXT}`.startsWith("Your account is closed. We're processing the deletion of your data.")).toBe(true);
  });
});

describe("what is deleted is described in full (M14 data included)", () => {
  it("the app's confirmation names favourite clubs and saved playing areas, as the website does", () => {
    const { CONFIRM_TEXT } = require("../lib/accountClosing");
    expect(CONFIRM_TEXT).toMatch(/favourite clubs, saved playing areas/);
  });
});

// Main M3 (27 Dec, identity; Paul's A2): the recovery after a lost answer is bound to the account that asked
describe("closeMyAccount recovery is bound to the asking account", () => {
  const as = (id: string | null) => async () => ({ data: { session: id ? { access_token: `t-${id}`, user: { id } } : null }, error: null });
  const user = (id: string | null) => async () => ({ data: { user: id ? { id } : null }, error: null });
  const lost = (read: () => Promise<unknown> | unknown) => jest.fn(async (fn: string, _a: Record<string, unknown>) =>
    (fn === "close_my_account" ? err("Network request failed") : (read() as { data: unknown; error: { message?: string } | null })));
  const authAs = (sessions: Array<string | null>, confirmed: string | null = "me") => {
    const a = phoneAuth(null, user(confirmed));
    let i = 0;
    return storedSeq(a, () => as(sessions[Math.min(i++, sessions.length - 1)])() as never);
  };
  it("lost answer, read as the asking account shows closed → closed, signed out", async () => {
    const auth = authAs(["me"]);
    await expect(closeMyAccount(lost(() => ok({ status: "closed", closed: true })), auth, "me")).resolves.toEqual({ ok: true });
  });
  it("failed read → unknown, nobody signed out", async () => {
    const auth = authAs(["me"]);
    await expect(closeMyAccount(lost(() => err("network")), auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("session expired after the request was sent → unknown, the read is not even made", async () => {
    const auth = authAs(["me", null], null);
    const rpc = lost(() => ok(null));
    await expect(closeMyAccount(rpc, auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["close_my_account"]);
  });
  it("account B signed in before the read → unknown; B's closed state never signs B out", async () => {
    const auth = authAs(["me", "B"], "B");   // A when the request is sent, B by the read
    await expect(closeMyAccount(lost(() => ok({ status: "closed", closed: true })), auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("switch to B after the read was sent: the read is A's (A's token), so A is closed; B is never signed out", async () => {
    const auth = authAs(["me", "me", "B"], "B");   // sent as A, read sent with A's token, B by the sign-out
    await expect(closeMyAccount(lost(() => ok({ status: "closed", closed: true })), auth, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(auth.signOut).not.toHaveBeenCalled();
    expect(auth.admin.signOut).not.toHaveBeenCalled();
  });
  it("null read as A but Auth confirms B → unknown, never 'nothing was changed'", async () => {
    const auth = authAs(["me"], "B");
    await expect(closeMyAccount(lost(() => ok(null)), auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
  });
  it("null read as A and Auth confirms A → 'nothing was changed'", async () => {
    const auth = authAs(["me"], "me");
    await expect(closeMyAccount(lost(() => ok(null)), auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_FAILED });
  });
  it("held sole owner (bound read) → closed with the hand-over", async () => {
    const auth = authAs(["me"]);
    await expect(closeMyAccount(lost(() => ok({ status: "held", closed: true })), auth, "me")).resolves.toEqual({ ok: true, handovers: 1 });
  });
  it("revoked session but A's state still readable as A → closed (the read decides, not getUser)", async () => {
    const auth = authAs(["me"], null);
    await expect(closeMyAccount(lost(() => ok({ status: "closed", closed: true })), auth, "me")).resolves.toEqual({ ok: true });
  });
  it("malformed read (a string, or an object without a string status) → unknown", async () => {
    for (const bad of ["closed", 42, { closed: true }, { status: 3 }]) {
      const auth = authAs(["me"]);
      await expect(closeMyAccount(lost(() => ok(bad)), auth, "me")).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
    }
  });
  it("malformed success (no error, no numeric handovers) → closed; a bound 'held' read adds the hand-over; an unknown read is still closed", async () => {
    const mk = (read: unknown) => jest.fn(async (fn: string, _a: Record<string, unknown>) => (fn === "close_my_account" ? ok("weird") : (read as { data: unknown; error: { message?: string } | null })));
    await expect(closeMyAccount(mk(ok({ status: "held", closed: true })), authAs(["me"]), "me")).resolves.toEqual({ ok: true, handovers: 1 });
    await expect(closeMyAccount(mk(err("network")), authAs(["me"]), "me")).resolves.toEqual({ ok: true });
    const b = authAs(["me", "B"], "B");
    // B signed in right after the success: B's state never counts and B is never signed out
    await expect(closeMyAccount(mk(ok({ status: "held", closed: true })), b, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(b.admin.signOut).not.toHaveBeenCalled();
    expect(b.signOut).not.toHaveBeenCalled();
  });
  it("no subject given: the session's account is taken BEFORE the request", async () => {
    const auth = authAs(["me", "me", "B"], "B");   // A at the start and at dispatch, B by the time of the read
    await expect(closeMyAccount(lost(() => ok(null)), auth)).resolves.toEqual({ ok: false, message: CLOSE_UNKNOWN, unknown: true });
  });
});

// Paul A2 (27 Dec night): the whole operation acts only on the account that asked: dispatch and sign-out included
describe("closeMyAccount dispatch and sign-out are bound to the asking account", () => {
  const as = (id: string | null) => ({ data: { session: id ? { access_token: `t-${id}`, user: { id } } : null }, error: null });
  const authSeq = (sessions: Array<string | null>) => {
    const a = phoneAuth();
    let i = 0;
    return storedSeq(a, async () => as(sessions[Math.min(i++, sessions.length - 1)]) as never);
  };
  const okClose = () => jest.fn(async (fn: string, _a: Record<string, unknown>) => (fn === "close_my_account" ? ok({ closed: true, handovers: 0 }) : ok(null)));
  it("B signed in before dispatch → nothing sent, ACCOUNT_CHANGED", async () => {
    const auth = authSeq(["B"]);
    const rpc = okClose();
    await expect(closeMyAccount(rpc, auth, "me")).resolves.toEqual({ ok: false, message: ACCOUNT_CHANGED, changed: true });
    expect(rpc).not.toHaveBeenCalled();
    expect(auth.admin.signOut).not.toHaveBeenCalled();
  });
  it("no session at all → nothing sent, 'sign in again'", async () => {
    const rpc = okClose();
    await expect(closeMyAccount(rpc, authSeq([null]), "me")).resolves.toEqual({ ok: false, message: NO_OWN_SESSION, changed: true });
    expect(rpc).not.toHaveBeenCalled();
  });
  it("success, still A → A's own token revoked and this phone cleared", async () => {
    const auth = authSeq(["me"]);
    await expect(closeMyAccount(okClose(), auth, "me")).resolves.toEqual({ ok: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith("t-me", "global");
    expect(auth.forgetLocal).toHaveBeenCalledWith("me"); expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("B signed in after the success answer → B untouched, 'elsewhere'", async () => {
    const auth = authSeq(["me", "B"]);
    await expect(closeMyAccount(okClose(), auth, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("B signed in between A's revocation and the local clear → B's stored session is not cleared", async () => {
    const auth = authSeq(["me", "me", "B"]);
    await expect(closeMyAccount(okClose(), auth, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(auth.admin.signOut).toHaveBeenCalledWith("t-me", "global");   // A's token only
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("B signed in between recovery (closed as A) and sign-out → B untouched", async () => {
    const rpc = jest.fn(async (fn: string, _a: Record<string, unknown>) => (fn === "close_my_account" ? err("Network request failed") : ok({ status: "closed", closed: true })));
    const auth = authSeq(["me", "me", "B"]);   // dispatch, bound read, then B at sign-out
    await expect(closeMyAccount(rpc, auth, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(auth.admin.signOut).not.toHaveBeenCalled();
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("a sole owner's hand-over is kept when B signed in meanwhile", async () => {
    const rpc = jest.fn(async (fn: string, _a: Record<string, unknown>) => (fn === "close_my_account" ? ok({ closed: true, handovers: 1 }) : ok(null)));
    await expect(closeMyAccount(rpc, authSeq(["me", "B"]), "me")).resolves.toEqual({ ok: true, handovers: 1, elsewhere: true });
  });
  it("signOutAccount never touches another account; no subject → nothing", async () => {
    const auth = authSeq(["B"]);
    await expect(signOutAccount(auth, "me")).resolves.toBe("elsewhere");
    // 28 Dec: no subject says nothing about whose session this is → nothing is touched, and the outcome is neutral
    await expect(signOutAccount(authSeq(["me"]), null)).resolves.toBe("unconfirmed");
    expect(auth.signOut).not.toHaveBeenCalled();
  });
  it("wording (EN) for the two new outcomes; nothing claims a deletion that didn't happen", () => {
    expect(ACCOUNT_CHANGED).toMatch(/nothing was changed/);
    // Main correction 2: nothing of the earlier account's outcome is shown to the account now signed in
    expect(CLOSED_ELSEWHERE).toBe("You're now signed in to a different account on this phone. That account was not changed.");
    expect(CLOSED_ELSEWHERE).not.toMatch(/closed|deleted/i);
  });
});

// Main correction 1 (27 Dec night): the dispatch is BOUND, not just checked
describe("deletion calls carry the asking account's own token", () => {
  it("a switch between the session read and the call: the close still goes out with A's token, never B's", async () => {
    const a = phoneAuth();
    let n = 0;
    a.getSession = jest.fn(async () => (n++ === 0
      ? { data: { session: { access_token: "t-A", user: { id: "me" } } }, error: null }
      : { data: { session: { access_token: "t-B", user: { id: "B" } } }, error: null })) as typeof a.getSession;
    const rpc = jest.fn(async (_fn: string, _a: Record<string, unknown>, _t?: string) => ok({ closed: true, handovers: 0 }));
    await expect(closeMyAccount(rpc, a, "me")).resolves.toEqual({ ok: true, elsewhere: true });
    expect(rpc).toHaveBeenCalledWith("close_my_account", { p_via: "app" }, "t-A");
    expect(rpc.mock.calls.every((c) => c[2] === "t-A")).toBe(true);
    expect(a.admin.signOut).not.toHaveBeenCalled();   // B's session is never revoked
  });
  it("the bound read uses the same snapshot's token", async () => {
    const a = phoneAuth();
    const rpc = jest.fn(async (fn: string, _a: Record<string, unknown>, _t?: string) => (fn === "close_my_account" ? err("Network request failed") : ok({ status: "closed", closed: true })));
    await closeMyAccount(rpc, a, "me");
    expect(rpc.mock.calls.map((c) => [c[0], c[2]])).toEqual([["close_my_account", "this-phone"], ["my_account_deletion", "this-phone"]]);
  });
  it("bearerRpc: no token or a client without setHeader → nothing is sent", async () => {
    const raw = jest.fn(() => Promise.resolve({ data: true, error: null }));   // no setHeader
    await expect(bearerRpc(raw)("close_my_account", {}, "t")).resolves.toEqual({ data: null, error: { message: "account_token_unbound" } });
    await expect(bearerRpc(raw)("close_my_account", {}, undefined)).resolves.toEqual({ data: null, error: { message: "account_token_unavailable" } });
    const headers: string[] = [];
    const builder = { setHeader: (_k: string, v: string) => { headers.push(v); return Promise.resolve({ data: 1, error: null }); }, then: () => { throw new Error("never awaited unbound"); } };
    await expect(bearerRpc(() => builder)("close_my_account", {}, "t-A")).resolves.toEqual({ data: 1, error: null });
    expect(headers).toEqual(["Bearer t-A"]);
  });
});
