/**
 * aux/133 (Paul, 28 Dec: resolve Main's review of the pending-deletion screen, #517 8159631118, R4 parity with the
 * website's /account-pending):
 *   F1 every gate refusal reaches the pending screen — a direct rpc, a mutation, GraphQL — not only React Query reads,
 *      credited to the account whose token the request carried;
 *   F2 a closed account is signed out (bound to that account), its phone data forgotten, then told once.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), admin: { signOut: jest.fn() } } } }));
let mockUser: string | null = "me";
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => (mockUser ? { status: "signed-in", session: { user: { id: mockUser, email: `${mockUser}@example.com` } } } : { status: "signed-out" }) }));
const mockForget = jest.fn(async (_u: string) => true);
const mockMark = jest.fn(async (_u: string) => {});
jest.mock("../lib/forgetOnPhone", () => ({ ...jest.requireActual("../lib/forgetOnPhone"), forgetAccountOnPhone: (u: string) => mockForget(u), markClosing: (u: string) => mockMark(u) }));

import React from "react";
import { Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { createClient } from "@supabase/supabase-js";
import { supabase } from "../lib/supabase";
import { DeletionGate, __resetClosedNotice, signOutClosed, signOutLocalOnly, SIGNED_OUT_TITLE, PENDING_TITLE } from "../components/DeletionGate";
import { __resetAccountClosed, refusedAccount, tokenSubject, watchGateRefusals } from "../lib/accountClosedSignal";
import { CLOSED_KEPT_TEXT } from "../lib/accountClosing";

const b64u = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const jwt = (claims: object) => `${b64u({ alg: "HS256", typ: "JWT" })}.${b64u(claims)}.sig`;
const userTok = (sub: string) => jwt({ sub, role: "authenticated", exp: 9999999999 });
const anonKey = jwt({ role: "anon", iss: "supabase" });
const GATE = JSON.stringify({ code: "42501", details: null, hint: null, message: "account_closed" });
const reply = (status: number, body: string) => new Response(body, { status, headers: { "Content-Type": "application/json" } });
const URL_ = "https://ref.supabase.co";

beforeEach(() => { __resetAccountClosed(); __resetClosedNotice(); mockUser = "me"; mockForget.mockClear().mockResolvedValue(true); mockMark.mockClear(); });

describe("F1: every gate refusal is credited to the request's own account", () => {
  const watch = (res: () => Response) => watchGateRefusals(jest.fn(async () => res()) as unknown as typeof fetch);

  it("tokenSubject: a user token's sub; nothing for the anon key, junk, or no header", () => {
    expect(tokenSubject(`Bearer ${userTok("A")}`)).toBe("A");
    expect(tokenSubject(`bearer ${userTok("ü-ß")}`)).toBe("ü-ß");
    expect(tokenSubject(`Bearer ${anonKey}`)).toBeNull();
    expect(tokenSubject("Bearer not.a")).toBeNull();
    expect(tokenSubject("Bearer x.%%%.y")).toBeNull();
    expect(tokenSubject(null)).toBeNull();
  });

  it.each([
    ["rpc", `${URL_}/rest/v1/rpc/reserve_booking`],
    ["table read", `${URL_}/rest/v1/bookings?select=*`],
    ["GraphQL", `${URL_}/graphql/v1`],
  ])("a 403 account_closed on a %s → that account", async (_n, url) => {
    await watch(() => reply(403, GATE))(url, { headers: { Authorization: `Bearer ${userTok("A")}` } });
    expect(refusedAccount()).toBe("A");
  });

  it("credited to the token the request carried, not whoever is signed in when it lands", async () => {
    await watch(() => reply(403, GATE))(`${URL_}/rest/v1/rpc/x`, { headers: new Headers({ authorization: `Bearer ${userTok("B")}` }) });
    expect(refusedAccount()).toBe("B");
  });

  it.each([
    ["the anon key", 403, GATE, `${URL_}/rest/v1/rpc/x`, `Bearer ${anonKey}`],
    ["an ordinary 403 (row security)", 403, JSON.stringify({ code: "42501", message: "permission denied for table bookings" }), `${URL_}/rest/v1/bookings`, `Bearer ${userTok("A")}`],
    ["another status", 400, GATE, `${URL_}/rest/v1/rpc/x`, `Bearer ${userTok("A")}`],
    ["the Auth API", 403, GATE, `${URL_}/auth/v1/user`, `Bearer ${userTok("A")}`],
    ["the website", 403, GATE, "https://matchslot.app/api/native/pay/start", `Bearer ${userTok("A")}`],
    ["no Authorization", 403, GATE, `${URL_}/rest/v1/rpc/x`, null],
  ])("nothing for %s", async (_n, status, body, url, auth) => {
    await watch(() => reply(status as number, body as string))(url as string, auth ? { headers: { Authorization: auth as string } } : {});
    expect(refusedAccount()).toBeNull();
  });

  it("the caller still reads the whole answer (the watcher reads a clone)", async () => {
    const res = await watch(() => reply(403, GATE))(`${URL_}/rest/v1/rpc/x`, { headers: [["Authorization", `Bearer ${userTok("A")}`]] });
    expect(await res.json()).toMatchObject({ message: "account_closed" });
    expect(refusedAccount()).toBe("A");
  });

  it("a network failure passes through untouched", async () => {
    const f = watchGateRefusals(jest.fn(async () => { throw new TypeError("Network request failed"); }) as unknown as typeof fetch);
    await expect(f(`${URL_}/rest/v1/rpc/x`)).rejects.toThrow("Network request failed");
    expect(refusedAccount()).toBeNull();
  });

  it("through supabase-js itself: a direct rpc with the account's own token (no React Query) is credited", async () => {
    const base = jest.fn(async () => reply(403, GATE));
    const client = createClient(URL_, anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: watchGateRefusals(base as unknown as typeof fetch) } });
    const r = await client.rpc("reserve_booking", { p: 1 }).setHeader("Authorization", `Bearer ${userTok("A")}`);
    expect(r.error?.message).toBe("account_closed");                  // the caller's answer is unchanged
    expect(refusedAccount()).toBe("A");
  });

  it("through supabase-js with the anon key only (signed out): nobody is credited", async () => {
    const client = createClient(URL_, anonKey, { auth: { persistSession: false, autoRefreshToken: false }, global: { fetch: watchGateRefusals(jest.fn(async () => reply(403, GATE)) as unknown as typeof fetch) } });
    await client.rpc("x");
    expect(refusedAccount()).toBeNull();
  });
});

describe("F1 on screen: a refusal from a direct call opens the pending screen; another account's does not", () => {
  const rpc = supabase.rpc as jest.Mock;
  const getSession = supabase.auth.getSession as jest.Mock;
  let state: unknown = null;
  beforeEach(() => {
    state = null;
    getSession.mockReset().mockResolvedValue({ data: { session: { access_token: "tok-me", user: { id: "me" } } }, error: null });
    rpc.mockReset().mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: state, error: null } : { data: null, error: { message: "account_closed" } }));
  });
  const draw = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>);

  it("requested on the website; the next direct call is refused → the pending screen", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    state = { status: "requested", requested_at: "2026-12-28T10:00:00Z" };
    await act(async () => { await watchGateRefusals(async () => reply(403, GATE))(`${URL_}/rest/v1/rpc/my_agenda`, { headers: { Authorization: `Bearer ${userTok("me")}` } }); });
    // the gate shows at once (unknown); the fresh read then says requested
    await waitFor(() => expect(screen.getByTestId("deletion-gate-title").props.children).toBe(PENDING_TITLE));
  });

  it("a late refusal of the PREVIOUS account (its token) opens nothing for this one", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    state = { status: "requested", requested_at: null };              // would show if it were re-read
    await act(async () => { await watchGateRefusals(async () => reply(403, GATE))(`${URL_}/rest/v1/rpc/x`, { headers: { Authorization: `Bearer ${userTok("previous")}` } }); });
    await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
    expect(rpc.mock.calls.filter(([f]) => f === "my_account_deletion")).toHaveLength(1);   // not read again
  });
});

describe("F2: a closed account is signed out, bound to it", () => {
  it("done → this phone's data of it is forgotten, then the notice", async () => {
    const out = await signOutClosed("me", "closing", { signOut: async () => "done", forget: mockForget, mark: mockMark });
    expect(out).toBe("done");
    expect(mockForget).toHaveBeenCalledWith("me");
    expect(mockMark).not.toHaveBeenCalled();
  });
  it("forgetting fails → the closing marker (retried at the next start)", async () => {
    mockForget.mockResolvedValue(false);
    await signOutClosed("me", "closed", { signOut: async () => "done", forget: mockForget, mark: mockMark });
    expect(mockMark).toHaveBeenCalledWith("me");
  });
  it.each(["elsewhere", "kept", "unknown"] as const)("%s → nothing forgotten, no notice", async (o) => {
    expect(await signOutClosed("me", "closed", { signOut: async () => o, forget: mockForget, mark: mockMark })).toBe(o);
    expect(mockForget).not.toHaveBeenCalled();
  });
  it("a throwing sign-out → unknown, nothing forgotten", async () => {
    expect(await signOutClosed("me", "closed", { signOut: async () => { throw new Error("x"); }, forget: mockForget, mark: mockMark })).toBe("unknown");
    expect(mockForget).not.toHaveBeenCalled();
  });

  it("Sign out while pending: this phone only, and only if it is still this account", async () => {
    const mk = (who: string | null | "unknown") => {
      const auth = {
        getSession: jest.fn(async () => (who === "unknown" ? { data: { session: null }, error: { message: "x" } } : { data: { session: who ? { access_token: "t", user: { id: who } } : null }, error: null })),
        signOut: jest.fn(async () => { who = null; return { error: null }; }),
      };
      return auth;
    };
    const own = mk("me");
    expect(await signOutLocalOnly("me", own as never)).toBe("done");
    expect(own.signOut).toHaveBeenCalledWith({ scope: "local" });
    const other = mk("B");
    expect(await signOutLocalOnly("me", other as never)).toBe("elsewhere");
    expect(other.signOut).not.toHaveBeenCalled();
    const unreadable = mk("unknown");
    expect(await signOutLocalOnly("me", unreadable as never)).toBe("unknown");
    expect(unreadable.signOut).not.toHaveBeenCalled();
  });

  describe("on screen", () => {
    const rpc = supabase.rpc as jest.Mock;
    const getSession = supabase.auth.getSession as jest.Mock;
    let holds: string | null = "me";
    beforeEach(() => {
      holds = "me";
      getSession.mockReset().mockImplementation(async () => ({ data: { session: holds ? { access_token: `tok-${holds}`, user: { id: holds } } : null }, error: null }));
      (supabase.auth.signOut as jest.Mock).mockReset().mockImplementation(async () => { holds = null; return { error: null }; });
      (supabase.auth.admin.signOut as jest.Mock).mockReset().mockResolvedValue({ error: null });
      rpc.mockReset().mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: { status: "closing" }, error: null } : { data: null, error: { message: "account_closed" } }));
    });
    const tree = () => <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>;

    it("closed → signed out at once → the signed-out app says so once → OK → the app", async () => {
      const view = await render(tree());
      await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" }));
      expect(mockForget).toHaveBeenCalledWith("me");
      mockUser = null;                                                // the session listener's change
      await view.rerender(tree());
      expect(await screen.findByText(SIGNED_OUT_TITLE)).toBeTruthy();
      await fireEvent.press(screen.getByTestId("deletion-signed-out-ok"));
      expect(await screen.findByTestId("app")).toBeTruthy();
    });

    it("the sign-out fails (the phone keeps it) → said, and Sign out tries again", async () => {
      (supabase.auth.signOut as jest.Mock).mockImplementation(async () => ({ error: { message: "keystore" } }));
      await render(tree());
      expect((await screen.findByTestId("deletion-gate-problem")).props.children).toBe(CLOSED_KEPT_TEXT);
      expect(mockForget).not.toHaveBeenCalled();
      (supabase.auth.signOut as jest.Mock).mockImplementation(async () => { holds = null; return { error: null }; });
      await fireEvent.press(screen.getByTestId("deletion-gate-signout"));
      await waitFor(() => expect(mockForget).toHaveBeenCalledWith("me"));
    });

    it("another account is on the phone by then: it is not signed out", async () => {
      holds = "B";
      await render(tree());
      await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
      expect(supabase.auth.signOut).not.toHaveBeenCalled();
      expect(supabase.auth.admin.signOut).not.toHaveBeenCalled();
      expect(mockForget).not.toHaveBeenCalled();
    });
  });
});
