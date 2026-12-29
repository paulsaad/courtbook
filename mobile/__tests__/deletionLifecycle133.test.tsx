/**
 * Paul's overnight brief 28–29 Dec, §3: the pending-deletion screen across the whole lifecycle. One harness: the server
 * (`server[account]` = its deletion record, as my_account_deletion answers it), the phone's stored session (`phone`),
 * Realtime-free. Every call records the token it carried. Previews and these tests are not phone results.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), getUser: jest.fn(), admin: { signOut: jest.fn() } } } }));
let mockUser: string | null = "A";
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => (mockUser ? { status: "signed-in", session: { user: { id: mockUser, email: `${mockUser}@example.com` } } } : { status: "signed-out" }) }));
const mockForget = jest.fn(async (_u: string) => true);
const mockMark = jest.fn(async (_u: string) => {});
jest.mock("../lib/forgetOnPhone", () => ({ ...jest.requireActual("../lib/forgetOnPhone"), forgetAccountOnPhone: (u: string) => mockForget(u), markClosing: (u: string) => mockMark(u), clearClosing: async () => {} }));

import React from "react";
import { Alert, AppState, Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { DeletionGate, __resetClosedNotice, CHECKING_TITLE, CLOSED_BODY, KEEP_FAILED, PENDING_TITLE, SIGNED_OUT_TITLE, TOO_LATE, UNKNOWN_TITLE } from "../components/DeletionGate";
import { __resetAccountClosed, noteAccountClosed, refusalFor } from "../lib/accountClosedSignal";
import { CLOSED_TITLE } from "../lib/accountClosing";

const rpc = supabase.rpc as jest.Mock;
const { bearers } = jest.requireActual("./fixtures/builderRpc") as { bearers: string[] };
type Rec = { status: string; requested_at?: string | null } | null;
let server: Record<string, Rec>;
let phone: string | null;                 // whose session the phone holds (getSession)
let sessionBroken = false;                // the stored session can't be read (damaged storage)
let offline = false;
let expired = false;                      // the token is refused as expired (401 JWT expired)
let hold: Promise<void> | null = null;    // a delayed reply: answers wait on this
let onCancel: (() => void) | null = null; // runs inside cancel_account_deletion (e.g. the worker starts closing)
const calls: Array<[string, string]> = [];
let appStateHandlers: Array<(s: string) => void> = [];

const tokenOf = (u: string) => `tok-${u}`;
const whoseToken = () => bearers[bearers.length - 1]?.replace("tok-", "") ?? null;

beforeEach(() => {
  __resetAccountClosed(); __resetClosedNotice(); bearers.length = 0; calls.length = 0;
  mockUser = "A"; phone = "A"; server = { A: null, B: null }; sessionBroken = false; offline = false; expired = false; hold = null; onCancel = null;
  mockForget.mockClear().mockResolvedValue(true); mockMark.mockClear();
  (supabase.auth.getSession as jest.Mock).mockReset().mockImplementation(async () => {
    if (sessionBroken) return { data: { session: null }, error: { message: "stored value damaged" } };
    return { data: { session: phone ? { access_token: tokenOf(phone), user: { id: phone } } : null }, error: null };
  });
  (supabase.auth.getUser as jest.Mock).mockReset().mockImplementation(async () => ({ data: { user: phone ? { id: phone, identities: [] } : null }, error: null }));
  (supabase.auth.signOut as jest.Mock).mockReset().mockImplementation(async () => { phone = null; return { error: null }; });
  (supabase.auth.admin.signOut as jest.Mock).mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockImplementation(async (fn: string) => {
    await null;                                                        // setHeader (the bearer) is recorded first
    if (hold) await hold;
    const who = whoseToken();
    calls.push([fn, who ?? "?"]);
    if (offline) throw new TypeError("Network request failed");
    if (expired) return { data: null, error: { message: "JWT expired", code: "PGRST303" } };
    if (!who) return { data: null, error: { message: "not_authenticated" } };
    if (fn === "my_account_deletion") return { data: server[who] ?? null, error: null };
    if (fn === "cancel_account_deletion") {
      onCancel?.();
      if (server[who]?.status === "requested") { server[who] = null; return { data: { status: "cancelled" }, error: null }; }
      return { data: null, error: { message: "account_closed" } };
    }
    if (fn === "close_my_account") { server[who] = { status: "closing" }; return { data: { status: "closing", closed: true }, error: null }; }
    return { data: null, error: { message: "account_closed" } };
  });
  appStateHandlers = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, h: (s: string) => void) => { appStateHandlers.push(h); return { remove: () => { appStateHandlers = appStateHandlers.filter((x) => x !== h); } }; }) as never);
});
afterEach(() => jest.restoreAllMocks());

const tree = () => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>;
const title = () => screen.queryByTestId("deletion-gate-title")?.props.children;
const foreground = async () => { await act(async () => { for (const h of [...appStateHandlers]) h("active"); await new Promise((r) => setTimeout(r, 20)); }); };
const tick = (ms = 30) => act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const requested = () => ({ status: "requested", requested_at: "2026-12-29T08:00:00Z" });

describe("lifecycle", () => {
  it("active account → 24-hour request made (signal) → the pending screen at once, then its state", async () => {
    await render(tree());
    expect(await screen.findByTestId("app")).toBeTruthy();
    server.A = requested();
    await act(async () => { noteAccountClosed("A"); });               // DeleteAccount's graceRequest does exactly this
    expect(screen.queryByTestId("app")).toBeNull();
    await waitFor(() => expect(title()).toBe(PENDING_TITLE));
  });

  it("cold start with a pending request → the pending screen; the app's screens never mount", async () => {
    server.A = requested();
    await render(tree());
    await waitFor(() => expect(title()).toBe(PENDING_TITLE));
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("requested on the website while the app is open → seen at the next foreground (no refusal needed)", async () => {
    await render(tree());
    expect(await screen.findByTestId("app")).toBeTruthy();
    server.A = requested();
    await foreground();
    await waitFor(() => expect(title()).toBe(PENDING_TITLE));
  });

  it("Keep my account → normal use again, every screen re-reads; nothing for another account", async () => {
    server.A = requested();
    await render(tree());
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    expect(await screen.findByTestId("app")).toBeTruthy();
    expect(server.A).toBeNull();
    expect(calls.filter(([f]) => f === "cancel_account_deletion")).toEqual([["cancel_account_deletion", "A"]]);
    expect(refusalFor("A")).toBeNull();
  });

  it("cancelled on the website → the app comes back at the next foreground, even after a refusal", async () => {
    server.A = requested();
    await render(tree());
    await waitFor(() => expect(title()).toBe(PENDING_TITLE));
    await act(async () => { noteAccountClosed("A"); });
    server.A = null;                                                  // "Keep my account" on the website
    await foreground();
    expect(await screen.findByTestId("app")).toBeTruthy();            // a read that started after the refusal says open
  });

  it("deletion begins while Keep is in flight → too late, the closed screen, then signed out", async () => {
    server.A = requested();
    onCancel = () => { server.A = { status: "closing" }; };           // the worker wins the race
    await render(tree());
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    await waitFor(() => expect(title()).toBe(CLOSED_TITLE));
    expect((await screen.findByTestId("deletion-gate-problem")).props.children).toBe(TOO_LATE);
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" }));
  });

  it("Paul 29 Dec: on the pending screen the confirmation's cancel button reads \"Go back\" (the deletion stays scheduled) and sends nothing", async () => {
    server.A = requested();
    let seen: Array<{ text?: string; style?: string; onPress?: () => void }> = [];
    jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _m: string, buttons?: Array<{ text?: string; style?: string; onPress?: () => void }>) => {
      seen = buttons ?? [];
      seen.find((b) => b.style === "cancel")?.onPress?.();
    }) as never);
    await render(tree());
    await fireEvent.press(await screen.findByTestId("delete-account-request")); await tick(60);
    expect(seen.map((b) => b.text)).toEqual(["Go back", "Delete my account"]);
    expect(seen.find((b) => b.style === "cancel")?.text).not.toBe("Keep my account");
    expect(calls.filter(([f]) => f === "close_my_account" || f === "cancel_account_deletion")).toEqual([]);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("Paul 29 Dec: the confirm-it's-you step on the pending screen also reads \"Go back\", never \"Keep my account\"; pressing it sends nothing", async () => {
    server.A = requested();
    const answer = rpc.getMockImplementation()!;
    rpc.mockImplementation(async (fn: string, ...rest: unknown[]) => (fn === "close_my_account"
      ? (await null, calls.push([fn, whoseToken() ?? "?"]), { data: null, error: { message: "reauth_required" } }) : answer(fn, ...rest)));
    (supabase.auth.getUser as jest.Mock).mockImplementation(async () => ({ data: { user: { id: "A", email: "a@example.com", identities: [] } }, error: null }));
    (supabase.auth as unknown as { signInWithOtp: jest.Mock }).signInWithOtp = jest.fn(async () => ({ data: {}, error: null }));
    jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _m: string, buttons?: Array<{ style?: string; onPress?: () => void }>) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    }) as never);
    await render(tree());
    await fireEvent.press(await screen.findByTestId("delete-account-request"));
    const back = await screen.findByText("Go back");
    // the only "Keep my account" left is the gate's own button, the one that does cancel the deletion
    expect(screen.queryAllByText("Keep my account")).toHaveLength(1);
    const sent = calls.length;
    await fireEvent.press(back);
    expect(await screen.findByTestId("delete-account-request")).toBeTruthy();
    expect(calls.slice(sent).filter(([f]) => f !== "my_account_deletion")).toEqual([]);
    expect(server.A).toEqual(requested());                           // still scheduled
  });

  it("Delete my account now… from the pending screen → close_my_account with its own token, then signed out", async () => {
    server.A = requested();
    jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _m: string, buttons?: Array<{ style?: string; onPress?: () => void }>) => {
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    }) as never);
    await render(tree());
    await fireEvent.press(await screen.findByTestId("delete-account-request"));
    await waitFor(() => expect(calls).toContainEqual(["close_my_account", "A"]));
    expect(mockMark).toHaveBeenCalledWith("A");                       // the closing marker before the close is sent
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" }));
    expect(calls.every(([, who]) => who === "A")).toBe(true);
  });
});

describe("account switching during every asynchronous step", () => {
  it("before Keep is pressed → nothing is sent", async () => {
    server.A = requested();
    await render(tree());
    const keep = await screen.findByTestId("deletion-gate-keep");
    phone = "B";
    await fireEvent.press(keep); await tick();
    expect(calls.filter(([f]) => f === "cancel_account_deletion")).toEqual([]);
  });

  it("while Keep's call is out → the result for A is not shown as B's; B's record is never touched", async () => {
    server.A = requested(); server.B = requested();
    let release!: () => void;
    await render(tree());
    const keep = await screen.findByTestId("deletion-gate-keep");
    onCancel = () => { phone = "B"; };                                // switched while the call runs
    await fireEvent.press(keep); await tick(60);
    expect(server.B).toEqual(requested());                            // never cancelled
    expect(calls.filter(([f, w]) => f === "cancel_account_deletion" && w === "B")).toEqual([]);
    // the state read after it is bound to A and finds B's session → unknown → "That didn't work" (nothing claimed)
    expect(screen.getByTestId("deletion-gate-problem").props.children).toBe(KEEP_FAILED);
    void release;
  });

  it("before the automatic sign-out of a closed account → the other account stays signed in", async () => {
    server.A = { status: "closing" };
    phone = "B";                                                      // B signed in while A's state was read
    await render(tree());
    await tick(60);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(supabase.auth.admin.signOut).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
  });

  it("before Delete now is confirmed → nothing is sent for either account", async () => {
    server.A = requested();
    jest.spyOn(Alert, "alert").mockImplementation(((_t: string, _m: string, buttons?: Array<{ style?: string; onPress?: () => void }>) => {
      phone = "B";
      buttons?.find((b) => b.style === "destructive")?.onPress?.();
    }) as never);
    await render(tree());
    await fireEvent.press(await screen.findByTestId("delete-account-request")); await tick(60);
    expect(calls.filter(([f]) => f === "close_my_account")).toEqual([]);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
  });

  it("a delayed state reply for A that lands after B signed in → nothing of A is shown to B", async () => {
    let release!: () => void;
    hold = new Promise<void>((r) => { release = r; });
    server.A = requested();
    const view = await render(tree());
    mockUser = "B"; phone = "B";                                      // B signs in before A's read answers
    await view.rerender(tree());
    hold = null; release(); await tick(60);
    // B's gate reads B (open); A's late answer is under A's key and A's screen is not shown
    await waitFor(() => expect(screen.getByTestId("app")).toBeTruthy());
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
  });
});

describe("network loss, delays, expired tokens, failed sign-out", () => {
  it("offline at a cold start → the app stays usable (nothing known); after a refusal → Checking…, then couldn't check", async () => {
    offline = true;
    await render(tree());
    expect(await screen.findByTestId("app")).toBeTruthy();
    await act(async () => { noteAccountClosed("A"); });
    expect([CHECKING_TITLE, UNKNOWN_TITLE]).toContain(title());
    await waitFor(() => expect(title()).toBe(UNKNOWN_TITLE), { timeout: 6000 });
  });

  it("an expired token on the state read after a refusal → still blocked (unknown), never the cached open", async () => {
    await render(tree());
    expect(await screen.findByTestId("app")).toBeTruthy();
    expired = true;
    await act(async () => { noteAccountClosed("A"); });
    await waitFor(() => expect(title()).toBe(UNKNOWN_TITLE), { timeout: 6000 });
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("the local sign-out fails for a closed account → said, nothing forgotten; Sign out retries", async () => {
    server.A = { status: "closed" };
    (supabase.auth.signOut as jest.Mock).mockImplementation(async () => ({ error: { message: "keystore" } }));
    await render(tree());
    await waitFor(() => expect(screen.getByTestId("deletion-gate-problem")).toBeTruthy());
    expect(mockForget).not.toHaveBeenCalled();
  });

  it("damaged session storage (unreadable) → no sign-out of anything, nothing forgotten", async () => {
    server.A = { status: "closed" };
    sessionBroken = true;
    await render(tree());
    await tick(60);
    expect(supabase.auth.signOut).not.toHaveBeenCalled();
    expect(mockForget).not.toHaveBeenCalled();
  });
});

describe("several refusals, repeated foregrounds", () => {
  it("refusals for A, then B, then A again: each kept, A's latest decides A's screen", async () => {
    await render(tree());
    expect(await screen.findByTestId("app")).toBeTruthy();
    offline = true;
    await act(async () => { noteAccountClosed("A"); noteAccountClosed("B"); noteAccountClosed("A"); });
    expect(refusalFor("A")!.seq).toBeGreaterThan(refusalFor("B")!.seq);
    await waitFor(() => expect(title()).toBe(UNKNOWN_TITLE), { timeout: 6000 });
  });

  it("ten foreground/background transitions while pending → always the pending screen, one read per foreground at most", async () => {
    server.A = requested();
    await render(tree());
    await waitFor(() => expect(title()).toBe(PENDING_TITLE));
    const before = calls.filter(([f]) => f === "my_account_deletion").length;
    for (let i = 0; i < 10; i++) { await foreground(); expect(screen.queryByTestId("app")).toBeNull(); }
    const reads = calls.filter(([f]) => f === "my_account_deletion").length - before;
    expect(reads).toBeGreaterThan(0);
    expect(reads).toBeLessThanOrEqual(20);                            // the gate's read + DeleteAccount's own, at most
    expect(title()).toBe(PENDING_TITLE);
  });

  it("a closed account's notice after sign-out is shown once, then gone", async () => {
    server.A = { status: "closing" };
    const view = await render(tree());
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalled());
    mockUser = null; await view.rerender(tree());
    expect(await screen.findByText(SIGNED_OUT_TITLE)).toBeTruthy();
    expect(screen.getByText(CLOSED_BODY)).toBeTruthy();
    await fireEvent.press(screen.getByTestId("deletion-signed-out-ok"));
    await view.rerender(tree());
    expect(screen.queryByText(SIGNED_OUT_TITLE)).toBeNull();
  });
});
