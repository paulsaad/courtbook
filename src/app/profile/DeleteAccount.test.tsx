// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import { PENDING_CHECKING, PENDING_UNREAD, ACCOUNT_CHANGED, ACCOUNT_CHANGED_AFTER, SESSION_UNKNOWN, SIGNOUT_FAILED, NO_OWN_SESSION, GRACE_CONFIRM_BUTTON, APPLE_STOP_USING, CLOSE_UNKNOWN, CONFIRM_TEXT, CONFIRM_EFFECTS, CLOSED_TEXT, CLOSED_TITLE } from "@/lib/deletion/copy";

let state: unknown = null;
let stateError: unknown = null;
// a local sign-out clears this browser's stored session, as supabase-js does (28 Dec: the page checks that it did)
const signOut = vi.fn(async () => { sessionId = null; return { error: null as unknown }; });
const signInWithOtp = vi.fn(async () => ({ error: null }));
const verifyOtp = vi.fn(async () => ({ error: null as unknown }));
let identities: { provider: string }[] = [];
const getUser = vi.fn(async () => ({ data: { user: { id: "acct-a", email: "player@example.com", identities } } }));
let sessionId: string | null = "acct-a";   // M3: the account this browser's session holds right now
const getSession = vi.fn(async () => ({ data: { session: sessionId ? { user: { id: sessionId }, access_token: `tok-${sessionId}` } : null } }));
// rpc(fn, args, bearer): bearer = the Authorization header a call carried (M2), null for an unbound call
const rpc = vi.fn(async (fn: string, _args?: unknown, _bearer?: string | null) => (fn === "my_account_deletion" ? { data: state, error: stateError } : { data: null, error: null }));
const rpcCall = (fn: string, args?: unknown) => ({
  then: (res: (v: unknown) => unknown, rej?: (e: unknown) => unknown) => rpc(fn, args, null).then(res, rej),
  setHeader: (_k: string, v: string) => rpc(fn, args, v),
});
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: rpcCall, auth: { signOut, signInWithOtp, verifyOtp, getUser, getSession } }) }));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
const DeleteAccount = (await import("./DeleteAccount")).default;
const AccountClosed = (await import("../account-closed/page")).default;

const assign = vi.fn();
let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  state = null; stateError = null; identities = []; sessionId = "acct-a"; getUser.mockReset(); getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "player@example.com", identities } } })); signOut.mockClear(); rpc.mockClear(); assign.mockClear(); signInWithOtp.mockClear(); verifyOtp.mockClear();
  Object.defineProperty(window, "location", { value: { assign }, writable: true });
  fetchMock = vi.fn(async () => new Response(JSON.stringify({ closed: true }), { status: 200 }));
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

async function openConfirm() {
  render(<DeleteAccount />);
  fireEvent.click(await screen.findByText("Delete my account…"));
}

describe("website Delete my account (0086)", () => {
  it("one confirmation with the D5 text, two choices, no 'cancel later' promise", async () => {
    await openConfirm();
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(screen.getByText("Delete your MatchSlot account?")).toBeTruthy();
    expect(screen.getByText(CONFIRM_TEXT)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete my account" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Keep my account" })).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/cancel the request|can cancel|until we process/i);
  });
  // 29 Dec, Paul's deletion test: he pressed "Keep my account" in this window and the account stayed scheduled
  it("while the 24 hours run, the only 'Keep my account' is the one that cancels: the window and its steps say 'Go back'", async () => {
    state = { status: "requested", requested_at: "2026-12-29T13:50:00Z", closed: false };
    render(<DeleteAccount />);
    fireEvent.click(await screen.findByText("Delete my account now…"));
    expect(screen.queryByText("Keep my account")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Go back" }));
    expect(rpc.mock.calls.filter((c) => c[0] === "cancel_account_deletion")).toHaveLength(0);
    expect(fetchMock).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));   // back on the page: this one cancels
    await waitFor(() => expect(rpc.mock.calls.filter((c) => c[0] === "cancel_account_deletion")).toHaveLength(1));
    // every button that only closes a step uses the same rule, the code and relay steps included
    const src = readFileSync("src/app/profile/DeleteAccount.tsx", "utf8");
    expect(src.match(/<button[^\n]*>Keep my account<\/button>/g)).toHaveLength(1);
    expect(src).toMatch(/onClick=\{keep\}[^\n]*>Keep my account</);
  });
  it("Keep my account goes back and calls nothing", async () => {
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    expect(screen.getByText("Delete my account…")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });
  it("confirming: one POST to the close route with {confirm:true} and the page's account (M3); then local sign-out and the closed page", async () => {
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe("/api/account/close");
    expect(JSON.parse(init.body as string)).toEqual({ confirm: true, subject: "acct-a" });
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["my_account_deletion"]);   // never calls a deletion RPC itself
  });
  it("the button is disabled while working (no double submit)", async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => { finish = r; }));
    await openConfirm();
    const b = screen.getByRole("button", { name: "Delete my account" });
    fireEvent.click(b);
    await waitFor(() => expect((screen.getByRole("button", { name: "Closing your account…" }) as HTMLButtonElement).disabled).toBe(true));
    fireEvent.click(screen.getByRole("button", { name: "Closing your account…" }));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    finish(new Response(JSON.stringify({ closed: true }), { status: 200 }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
  });
  it("a club role that changed during the close (staff_role): asked to try again, nothing else happens", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "staff_role" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/club role changed while we were closing your account, so nothing was changed\. Please try again\./);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("a server error after the close committed: the account is closed, so it still signs out and leaves", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 500 }));
    await openConfirm();
    state = { status: "closing", requested_at: "2026-11-23T00:00:00Z", closed: true };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
  });
  it("a network failure with nothing closed: says nothing changed, stays", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/nothing was changed/);
    expect(assign).not.toHaveBeenCalled();
  });
  it("M5: a lost answer and an unreadable state: says it couldn't confirm, never 'nothing was changed', stays", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    stateError = { message: "network" };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CLOSE_UNKNOWN);
    expect(document.body.textContent).not.toMatch(/nothing was changed/);
    expect(assign).not.toHaveBeenCalled();
  });
  it("M5: a 5xx and a state read with no confirmed session (revoked or signed out): unknown, not 'nothing changed'", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 504 }));
    await openConfirm();
    getUser.mockResolvedValueOnce({ data: { user: null }, error: { message: "session_not_found" } } as never);
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CLOSE_UNKNOWN);
    expect(assign).not.toHaveBeenCalled();
  });
  it("M5: a lost answer after a sole owner's close (held): leaves with the hand-over notice", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    state = { status: "held", closed: true };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed?handover=1"));
  });
  it("M5: a 200 with an unreadable body still shows a pending hand-over", async () => {
    fetchMock.mockResolvedValue(new Response("not json", { status: 200 }));
    await openConfirm();
    state = { status: "held", closed: true };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed?handover=1"));
  });
  it("M5: a refusal (staff_role, 409) is a confirmed 'nothing changed' and reads nothing back", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "admin_role" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Admin accounts/);
    expect(rpc.mock.calls.map((c) => c[0])).toEqual(["my_account_deletion"]);   // only the page's own first read
  });
  // M3 (27 Dec): the recovery concerns the account that asked, never whoever is signed in by the time it runs
  it("M3/M2: lost answer, then another account (B) is signed in when reading: neutral 'different account'; B not signed out; nothing of A or B shown", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    rpc.mockClear();
    sessionId = "acct-b";
    getUser.mockResolvedValue({ data: { user: { id: "acct-b", email: "b@example.com", identities } } } as never);
    state = { status: "closed", closed: true };   // B's own state must never be read as A's outcome
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED_AFTER);
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("my_account_deletion");   // never read under B's session
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("M3/M2: the session switches to B while the state is being read: neutral 'different account', no sign-out", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    state = null;
    rpc.mockImplementation(async (fn: string) => { if (fn === "my_account_deletion") { sessionId = "acct-b"; return { data: state, error: null }; } return { data: null, error: null }; });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED_AFTER);
    expect(signOut).not.toHaveBeenCalled();
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: state, error: stateError } : { data: null, error: null }));
  });
  it("M3: the session expired (no session left) after a lost answer: unknown, never 'nothing was changed'", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 502 }));
    await openConfirm();
    sessionId = null;
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CLOSE_UNKNOWN);
  });
  it("M3: a null read while Auth confirms ANOTHER account: unknown", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    state = null;
    getUser.mockResolvedValue({ data: { user: { id: "acct-b", email: "b@example.com", identities } } } as never);
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CLOSE_UNKNOWN);
  });
  it("M3: a malformed state answer: unknown", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    state = "closed" as never;
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(CLOSE_UNKNOWN);
  });
  it("M3: same account confirmed and not closed: 'nothing was changed' (the only case that says so)", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    state = null;
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/nothing was changed/);
  });
  it("M3: committed close, sessions revoked (Auth no longer confirms anyone), state still readable with A's token: closed", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 504 }));
    await openConfirm();
    getUser.mockResolvedValue({ data: { user: null }, error: { message: "session_not_found" } } as never);
    state = { status: "closing", closed: true };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
  });
  it("M3: the server says another account is signed in now (account_changed): nothing closed, says so", async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: "account_changed" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED);
    expect(assign).not.toHaveBeenCalled();
  });
  // M2 (27-28 Dec): the dispatch, the reads and the sign-out are bound to the page's account (its own token)
  it("M2: the immediate close succeeds, but another account is signed in by the answer: not signed out, not sent to the closed page", async () => {
    fetchMock.mockImplementation(async () => { sessionId = "acct-b"; return new Response(JSON.stringify({ closed: true }), { status: 200 }); });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED_AFTER);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("M2: the immediate close names the page's account even after a switch before the click (the route then refuses it)", async () => {
    await openConfirm();
    sessionId = "acct-b";
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(JSON.parse((fetchMock.mock.calls[0][1] as RequestInit).body as string).subject).toBe("acct-a");
  });
  it("M2: recovery reads carry A's token; a switch between the read and the sign-out: no sign-out, neutral text", async () => {
    fetchMock.mockRejectedValue(new TypeError("offline"));
    await openConfirm();
    rpc.mockClear();
    state = { status: "closing", closed: true };
    const orig = rpc.getMockImplementation();
    rpc.mockImplementation(async (fn: string, a?: unknown, bearer?: string | null) => { if (fn === "my_account_deletion") { queueMicrotask(() => { sessionId = "acct-b"; }); } return orig!(fn, a, bearer); });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED_AFTER);
    expect(rpc.mock.calls.filter((c) => c[0] === "my_account_deletion").every((c) => c[2] === "Bearer tok-acct-a")).toBe(true);
    expect(signOut).not.toHaveBeenCalled();
    rpc.mockImplementation(orig!);
  });
  it("M2: 24-hour request with another account signed in before the click: nothing sent, says so", async () => {
    getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "x7k2@privaterelay.appleid.com", identities: [{ provider: "apple" }] } } }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
    const ask = await screen.findByRole("alertdialog");
    sessionId = "acct-b";
    fireEvent.click(within(ask).getByRole("button", { name: GRACE_CONFIRM_BUTTON }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED);
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("request_account_deletion");
  });
  it("M2: 24-hour request with no session left: nothing sent, asks to sign in again", async () => {
    getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "x7k2@privaterelay.appleid.com", identities: [{ provider: "apple" }] } } }));
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
    const ask = await screen.findByRole("alertdialog");
    sessionId = null;
    fireEvent.click(within(ask).getByRole("button", { name: GRACE_CONFIRM_BUTTON }));
    expect((await screen.findByRole("alert")).textContent).toBe(NO_OWN_SESSION);
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("request_account_deletion");
  });
  it("M2: Keep my account with another account signed in: nothing sent; a lost cancel answer is read back as A", async () => {
    state = { status: "requested", requested_at: new Date().toISOString() };
    render(<DeleteAccount />);
    const keepBtn = await screen.findByRole("button", { name: "Keep my account" });
    sessionId = "acct-b";
    fireEvent.click(keepBtn);
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED);
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("cancel_account_deletion");
    sessionId = "acct-a";
    const orig = rpc.getMockImplementation();
    rpc.mockImplementation(async (fn: string, a?: unknown, bearer?: string | null) => { if (fn === "cancel_account_deletion") { state = null; throw new TypeError("offline"); } return orig!(fn, a, bearer); });
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Keep my account" })).toBeNull());
    expect(rpc.mock.calls.filter((c) => c[0] === "cancel_account_deletion")[0][2]).toBe("Bearer tok-acct-a");
    rpc.mockImplementation(orig!);
  });
  it("still signed in to an already-closed account: signs out and goes to the closed page, shows no button", async () => {
    state = { status: "closed", requested_at: "2026-11-23T00:00:00Z", closed: true };
    render(<DeleteAccount />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
    expect(screen.queryByText("Delete my account…")).toBeNull();
  });
  it("before 0086 (the function is missing): shows nothing", async () => {
    stateError = { message: "Could not find the function", code: "PGRST202" };
    const { container } = render(<DeleteAccount />);
    await waitFor(() => expect(rpc).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
});

describe("28 Dec (Paul): an unreadable session is never 'no session'", () => {
  const failing = () => getSession.mockImplementationOnce(async () => { throw new Error("storage unavailable"); });
  afterEach(() => { getSession.mockReset(); getSession.mockImplementation(async () => ({ data: { session: sessionId ? { user: { id: sessionId }, access_token: `tok-${sessionId}` } : null } })); });
  it("opening the page with an unreadable session: nothing is read, nobody signed out, the section stays hidden", async () => {
    getSession.mockImplementation(async () => { throw new Error("storage unavailable"); });
    state = { status: "closed", closed: true };
    render(<DeleteAccount />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
    expect(screen.queryByText("Delete my account…")).toBeNull();
  });
  it("a session answer with an error counts as unknown too: opening reads nothing", async () => {
    getSession.mockImplementation(async () => ({ data: { session: null }, error: { message: "x" } }) as never);
    state = { status: "closed", closed: true };
    render(<DeleteAccount />);
    await new Promise((r) => setTimeout(r, 30));
    expect(rpc).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
  });
  it("an already-closed account found on opening, then the session can't be read before the sign-out: nobody signed out", async () => {
    state = { status: "closed", closed: true };
    // opening: page account read, bound read (before and after): ok; the sign-out's own read fails
    let calls = 0;
    getSession.mockImplementation(async () => { calls += 1; if (calls >= 4) throw new Error("storage unavailable"); return { data: { session: { user: { id: "acct-a" }, access_token: "tok-acct-a" } } }; });
    render(<DeleteAccount />);
    await waitFor(() => expect(calls).toBeGreaterThanOrEqual(4));
    await new Promise((r) => setTimeout(r, 20));
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("the immediate close succeeds, then the session can't be read: not signed out, not sent to the closed page, neutral text", async () => {
    fetchMock.mockImplementation(async () => { failing(); return new Response(JSON.stringify({ closed: true }), { status: 200 }); });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SESSION_UNKNOWN);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("the immediate close succeeds and no session is left here (= the app's 'done'): nobody to sign out, the closed page", async () => {
    fetchMock.mockImplementation(async () => { sessionId = null; return new Response(JSON.stringify({ closed: true }), { status: 200 }); });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
    expect(signOut).not.toHaveBeenCalled();
  });
  it("control: the immediate close succeeds and the session is still A's: signed out and sent to the closed page", async () => {
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
    expect(signOut).toHaveBeenCalledWith({ scope: "local" });
  });
  it("a lost answer, the read shows closed, then the session can't be read for the sign-out: nobody signed out", async () => {
    fetchMock.mockResolvedValue(new Response("{}", { status: 502 }));
    await openConfirm();
    state = { status: "closing", closed: true };
    let calls = 0;
    getSession.mockImplementation(async () => { calls += 1; if (calls >= 3) throw new Error("storage unavailable"); return { data: { session: { user: { id: "acct-a" }, access_token: "tok-acct-a" } } }; });
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SESSION_UNKNOWN);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("the 24-hour request with an unreadable session: nothing sent, says it couldn't check (not 'sign in again')", async () => {
    await openConfirm();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "x@privaterelay.appleid.com", identities } } }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: /24 hours/ }));
    rpc.mockClear();
    getSession.mockImplementation(async () => { throw new Error("storage unavailable"); });
    fireEvent.click(await screen.findByRole("button", { name: GRACE_CONFIRM_BUTTON }));
    expect((await screen.findByRole("alert")).textContent).toBe(SESSION_UNKNOWN);
    expect(rpc).not.toHaveBeenCalledWith("request_account_deletion", expect.anything(), expect.anything());
  });
});

describe("28 Dec (Paul): the final check sits directly before the sign-out; a failed sign-out never claims success", () => {
  afterEach(() => { getSession.mockReset(); getSession.mockImplementation(async () => ({ data: { session: sessionId ? { user: { id: sessionId }, access_token: `tok-${sessionId}` } : null } })); });
  it("another account signs in DURING the Apple check: B is not signed out, not sent to the closed page, neutral text", async () => {
    identities = [{ provider: "apple" }];
    await openConfirm();
    getUser.mockImplementation(async () => { sessionId = "acct-b"; return { data: { user: { id: "acct-a", email: "player@example.com", identities } } }; });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ closed: true, appleRevoked: false }), { status: 200 }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(ACCOUNT_CHANGED_AFTER);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("the session becomes unreadable during the Apple check: nobody signed out, SESSION_UNKNOWN", async () => {
    identities = [{ provider: "apple" }];
    await openConfirm();
    getUser.mockImplementation(async () => {
      getSession.mockImplementation(async () => { throw new Error("storage unavailable"); });
      return { data: { user: { id: "acct-a", email: "player@example.com", identities } } };
    });
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ closed: true, appleRevoked: false }), { status: 200 }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SESSION_UNKNOWN);
    expect(signOut).not.toHaveBeenCalled();
    expect(assign).not.toHaveBeenCalled();
  });
  it("the Apple check is asked with the closed account's own token", async () => {
    identities = [{ provider: "apple" }];
    await openConfirm();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ closed: true, appleRevoked: false }), { status: 200 }));
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed?apple=1"));
    expect(getUser).toHaveBeenCalledWith("tok-acct-a");
  });
  it("the sign-out answers with an error: no closed page, says the sign-out didn't finish", async () => {
    signOut.mockImplementationOnce(async () => ({ error: { message: "storage" } }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SIGNOUT_FAILED);
    expect(assign).not.toHaveBeenCalled();
  });
  it("the sign-out throws: no closed page, says the sign-out didn't finish", async () => {
    signOut.mockImplementationOnce(async () => { throw new Error("storage"); });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SIGNOUT_FAILED);
    expect(assign).not.toHaveBeenCalled();
  });
  it("the sign-out reports success but the session is still here: not claimed as done", async () => {
    signOut.mockImplementationOnce(async () => ({ error: null }));   // returns, but the stored session stays
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toBe(SIGNOUT_FAILED);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("recent sign-in (review 23 Nov)", () => {
  it("a stale session: a code is emailed, typed, and the same confirmation then closes (no second confirmation)", async () => {
    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ closed: true }), { status: 200 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect(await screen.findByText(/enter the sign-in code we've just emailed to/)).toBeTruthy();
    expect(signInWithOtp).toHaveBeenCalledWith({ email: "player@example.com", options: { shouldCreateUser: false } });
    fireEvent.change(screen.getByLabelText("Sign-in code"), { target: { value: "123456" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/account-closed"));
    expect(verifyOtp).toHaveBeenCalledWith({ email: "player@example.com", token: "123456", type: "email" });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
  it("a wrong code: says so, nothing closed", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    verifyOtp.mockResolvedValueOnce({ error: { message: "Token has expired or is invalid" } });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.change(await screen.findByLabelText("Sign-in code"), { target: { value: "000000" } });
    fireEvent.click(screen.getByRole("button", { name: "Confirm and delete my account" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/code didn't work/);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("0112: Sign in with Apple fallback after closing", () => {
  const close = async () => {
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    return assign.mock.calls[0][0] as string;
  };
  it("an Apple-linked account whose revocation is not confirmed is sent to the Stop Using instructions", async () => {
    identities = [{ provider: "email" }, { provider: "apple" }];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ closed: true, appleRevoked: false }), { status: 200 }));
    expect(await close()).toBe("/account-closed?apple=1");
  });
  it("an older server that does not say (no appleRevoked) counts as unconfirmed", async () => {
    identities = [{ provider: "apple" }];
    expect(await close()).toBe("/account-closed?apple=1");
  });
  it("a confirmed revocation needs no instructions", async () => {
    identities = [{ provider: "apple" }];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ closed: true, appleRevoked: true }), { status: 200 }));
    expect(await close()).toBe("/account-closed");
  });
  it("an account without Apple never sees them", async () => {
    identities = [{ provider: "email" }];
    expect(await close()).toBe("/account-closed");
  });
  it("a close that errored but did commit (unknown revocation) shows them to an Apple-linked account", async () => {
    identities = [{ provider: "apple" }];
    fetchMock.mockImplementation(async () => new Response(JSON.stringify({ error: "failed" }), { status: 500 }));
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: state, error: null } : { data: null, error: null }));
    await openConfirm();
    state = { status: "closed", closed: true };
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalled());
    expect(assign.mock.calls[0][0]).toBe("/account-closed?apple=1");
  });
});

describe("a request made in an older app (review 23 Nov)", () => {
  it("is shown with Keep my account, which cancels it", async () => {
    state = { status: "requested", requested_at: "2026-11-23T10:00:00Z", closed: false };
    render(<DeleteAccount />);
    expect(await screen.findByText(/You asked to delete your account in the app\. It will be deleted after 24 November/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("cancel_account_deletion", {}, "Bearer tok-acct-a"));   // M2: bound
    expect(await screen.findByText("Delete my account…")).toBeTruthy();
  });
});

describe("on /account-pending (draft 128): keptHref", () => {
  it("Keep my account, once it succeeded, goes to the profile; without keptHref it stays (the profile page)", async () => {
    state = { status: "requested", requested_at: "2026-12-28T10:00:00Z", closed: false };
    render(<DeleteAccount keptHref="/profile" />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/profile"));
  });
  it("a failed Keep my account that is NOT read back as kept never leaves the page", async () => {
    state = { status: "requested", requested_at: "2026-12-28T10:00:00Z", closed: false };
    const orig = rpc.getMockImplementation();
    rpc.mockImplementation(async (fn: string, a?: unknown, bearer?: string | null) => (fn === "cancel_account_deletion" ? { data: null, error: { message: "boom" } } : orig!(fn, a, bearer)));
    render(<DeleteAccount keptHref="/profile" />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());
    expect(assign).not.toHaveBeenCalled();
    rpc.mockImplementation(orig!);
  });
  it("a lost answer read back as kept goes to the profile too", async () => {
    state = { status: "requested", requested_at: "2026-12-28T10:00:00Z", closed: false };
    const orig = rpc.getMockImplementation();
    rpc.mockImplementation(async (fn: string, a?: unknown, bearer?: string | null) => { if (fn === "cancel_account_deletion") { state = null; throw new TypeError("offline"); } return orig!(fn, a, bearer); });
    render(<DeleteAccount keptHref="/profile" />);
    fireEvent.click(await screen.findByRole("button", { name: "Keep my account" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/profile"));
    rpc.mockImplementation(orig!);
  });
});

describe("the closed page (D5)", () => {
  it("says closed and processing; never that the data is deleted", async () => {
    const { container } = render(await AccountClosed({ searchParams: Promise.resolve({}) }));
    expect(container.textContent).toContain(CLOSED_TITLE);
    expect(container.textContent).toContain(CLOSED_TEXT);
    expect(container.textContent).not.toMatch(/has been deleted|have been deleted|is deleted|was deleted|permanently deleted|erased/i);
  });
  it("0112: without the Apple flag, no Apple instructions", async () => {
    const { container } = render(await AccountClosed({ searchParams: Promise.resolve({}) }));
    expect(container.textContent).not.toContain("Stop Using");
  });
  it("0112: with it, the approved Stop Using instructions", async () => {
    const { container } = render(await AccountClosed({ searchParams: Promise.resolve({ apple: "1" }) }));
    expect(container.textContent).toContain(APPLE_STOP_USING);
    expect(APPLE_STOP_USING).toBe("To finish, remove MatchSlot from your Apple ID: Settings → [your name] → Sign in with Apple → MatchSlot → Stop Using.");
  });
  it("no screen claims erasure is complete", () => {
    for (const f of ["src/lib/deletion/copy.ts", "src/app/profile/DeleteAccount.tsx", "src/app/account-closed/page.tsx", "mobile/components/DeleteAccount.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/(data|account) (has|have) been deleted|was deleted|is now deleted|erased/i);
    }
  });
});

describe("26 Dec: Apple Hide My Email address without a recent sign-in", () => {
  const relay = () => { getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "x7k2@privaterelay.appleid.com", identities: [{ provider: "apple" }] } } })); };
  afterEach(() => {
    getUser.mockImplementation(async () => ({ data: { user: { id: "acct-a", email: "player@example.com", identities } } }));
    rpc.mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: state, error: stateError } : { data: null, error: null }));
  });
  it("offers a code OR the 24-hour request; no code is sent until the person chooses", async () => {
    relay();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    expect(await screen.findByText(/Hide My Email address/)).toBeTruthy();
    expect(signInWithOtp).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: "Send a sign-in code" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Delete my account after 24 hours…" })).toBeTruthy();
  });
  it("the 24-hour request: request_account_deletion('web'), then the wait text with Keep my account; nothing closed now", async () => {
    relay();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    rpc.mockImplementation(async (fn: string) => fn === "my_account_deletion" ? { data: state, error: null }
      : fn === "request_account_deletion" ? { data: { status: "requested", requested_at: "2026-12-26T10:00:00Z" }, error: null } : { data: null, error: null });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
    // its own confirmation first (Paul, 26 Dec): locked at once, scheduled after 24 hours (may take longer), cancellable
    // until processed, and the same warnings as the immediate deletion; nothing requested yet
    const ask = await screen.findByRole("alertdialog");
    expect(ask.textContent).toMatch(/locked straight away/);
    expect(ask.textContent).toMatch(/scheduled for 24 hours from now and can take longer/);
    expect(ask.textContent).toMatch(/Until it is processed, you can cancel the request/);
    expect(ask.textContent).toContain(CONFIRM_EFFECTS);
    expect(ask.textContent).not.toMatch(/within 24 hours|in 24 hours/);
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("request_account_deletion");
    fireEvent.click(screen.getByRole("button", { name: "Lock my account and request deletion" }));
    expect(await screen.findByText(/You asked to delete your account\. Its deletion is scheduled for after 27 December/)).toBeTruthy();
    expect(document.body.textContent).toMatch(/can take longer to complete/);
    expect(rpc).toHaveBeenCalledWith("request_account_deletion", { p_via: "web" }, "Bearer tok-acct-a");   // M2: bound to the page's account
    expect(screen.getByRole("button", { name: "Keep my account" })).toBeTruthy();
    expect(assign).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toMatch(/in the app/);
  });
  it("Keep my account on the 24-hour confirmation requests nothing", async () => {
    relay();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Keep my account" }));
    expect(rpc.mock.calls.map((c) => c[0])).not.toContain("request_account_deletion");
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });
  it("24-hour request: an unknown error re-reads the account — recorded shows requested, none says nothing changed, unreadable says so", async () => {
    const original = rpc.getMockImplementation();
    for (const [after, expectText] of [
      [{ data: { status: "requested", requested_at: "2026-12-26T10:00:00Z" }, error: null }, /You asked to delete your account\. Its deletion is scheduled/],
      [{ data: null, error: null }, /That did not work, and nothing was changed/],
      [{ data: null, error: { message: "network" } }, /We couldn't confirm your request/],
    ] as const) {
      cleanup(); rpc.mockClear(); fetchMock.mockReset();
      relay();
      fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
      let reads = 0;
      rpc.mockImplementation(async (fn: string) => fn === "request_account_deletion" ? { data: null, error: { message: "lesson_notify" } } as never
        : fn === "my_account_deletion" ? ((reads++ === 0 ? { data: state, error: stateError } : after) as never) : { data: null, error: null });
      await openConfirm();
      fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
      fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
      fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Lock my account and request deletion" }));
      expect(await screen.findByText(expectText)).toBeTruthy();
    }
    if (original) rpc.mockImplementation(original);
  });
  it("a club team member refused by the 24-hour route is told plainly that nothing was requested", async () => {
    relay();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    const original = rpc.getMockImplementation();
    rpc.mockImplementation(async (fn: string) => fn === "request_account_deletion" ? { data: null, error: { message: "staff_role" } } as never
      : fn === "my_account_deletion" ? { data: state, error: stateError } as never : { data: null, error: null });
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Delete my account after 24 hours…" }));
    fireEvent.click(within(await screen.findByRole("alertdialog")).getByRole("button", { name: "Lock my account and request deletion" }));
    expect(await screen.findByText(/Club team members can't use the 24-hour request, so nothing was requested/)).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/You asked to delete your account/);
    if (original) rpc.mockImplementation(original);
  });
  it("choosing the code instead sends it to the relay address, as before", async () => {
    relay();
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    fireEvent.click(await screen.findByRole("button", { name: "Send a sign-in code" }));
    await waitFor(() => expect(signInWithOtp).toHaveBeenCalledWith({ email: "x7k2@privaterelay.appleid.com", options: { shouldCreateUser: false } }));
  });
  it("control: an ordinary address goes straight to the code (unchanged)", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ error: "reauth_required" }), { status: 409 }));
    await openConfirm();
    fireEvent.click(screen.getByRole("button", { name: "Delete my account" }));
    await waitFor(() => expect(signInWithOtp).toHaveBeenCalled());
    expect(screen.queryByText(/Hide My Email/)).toBeNull();
  });
});

describe("on /account-pending (28 Dec): the page says what the first read found", () => {
  it("a failed read: said, with Try again, which then shows the request", async () => {
    stateError = { message: "x" };
    render(<DeleteAccount keptHref="/profile" account="acct-a" />);
    expect(screen.getByText(PENDING_CHECKING)).toBeTruthy();
    const again = await screen.findByText("Try again");
    expect(screen.getByText(PENDING_UNREAD)).toBeTruthy();
    stateError = null; state = { status: "requested", requested_at: "2026-12-28T10:00:00Z" };
    fireEvent.click(again);
    expect(await screen.findByText("Keep my account")).toBeTruthy();
  });
  it("another account signed in since the page was opened: said; nothing asked as it, nobody signed out or moved", async () => {
    sessionId = "acct-b"; state = { status: "closing", closed: true }; rpc.mockClear(); signOut.mockClear(); assign.mockClear();
    render(<DeleteAccount keptHref="/profile" account="acct-a" />);
    expect(await screen.findByText(ACCOUNT_CHANGED_AFTER)).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled(); expect(signOut).not.toHaveBeenCalled(); expect(assign).not.toHaveBeenCalled();
  });
  it("the request was already withdrawn elsewhere: back to the profile", async () => {
    render(<DeleteAccount keptHref="/profile" account="acct-a" />);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/profile"));
  });
  it("without account (the profile page) a failed read stays silent, as before", async () => {
    stateError = { message: "x" };
    const { container } = render(<DeleteAccount />);
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
});
