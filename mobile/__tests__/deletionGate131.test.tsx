/**
 * Paul, 28 Dec (with Main's draft 128): the pending-deletion screen. An account whose deletion is pending or under way
 * sees only this screen; the app's screens are not mounted (nothing else is read or sent). Keep my account is decided by
 * the account's own state after the call, never by the call's answer alone. Every call carries the account's token.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), admin: { signOut: jest.fn() } } } }));
let mockUser: string | null = "me";
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => (mockUser ? { status: "signed-in", session: { user: { id: mockUser, email: `${mockUser}@example.com` } } } : { status: "signed-out" }) }));
const mockSignOut = jest.fn(async () => {});
jest.mock("../lib/signOut", () => ({ ...jest.requireActual("../lib/signOut"), signOutThisDevice: () => mockSignOut() }));

import React, { useEffect } from "react";
import { Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { DeletionGate, CHECKING_TITLE, __resetClosedNotice, SIGNED_OUT_TITLE, PENDING_TITLE, CLOSED_BODY, UNKNOWN_TITLE, KEEP_FAILED, TOO_LATE } from "../components/DeletionGate";
import { gateShows, viewOf } from "../lib/deletionGate";
import { __resetAccountClosed, isAccountClosed, noteAccountClosed } from "../lib/accountClosedSignal";
import { CLOSED_TITLE, HANDOVER_TEXT } from "../lib/accountClosing";

const rpc = supabase.rpc as jest.Mock;
const getSession = supabase.auth.getSession as jest.Mock;
const ok = (data: unknown) => ({ data, error: null });
const refused = { data: null, error: { message: "account_closed", code: "42501" } };
const requested = { status: "requested", requested_at: "2026-12-28T10:00:00Z" };
const bearers = () => jest.requireActual("./fixtures/builderRpc").bearers as string[];

let childMounts = 0;
function App() {
  useEffect(() => { childMounts++; }, []);
  return <Text testID="app">the app</Text>;
}
const qc = () => new QueryClient({ defaultOptions: { queries: { retry: false } } });
async function draw(client = qc()) {
  await render(<QueryClientProvider client={client}><DeletionGate><App /></DeletionGate></QueryClientProvider>);
  return client;
}
/** the account's deletion record on the server, as my_account_deletion answers it */
let state: unknown = null;
/** whose sign-in this phone holds (getSession); the local sign-out clears it */
let phoneHolds: string | null = "me";
let keepDoes: "keep" | "refuse" | "lose-after-keeping" | "too-late" = "keep";

beforeEach(() => {
  __resetAccountClosed(); childMounts = 0; mockUser = "me"; mockSignOut.mockClear(); bearers().length = 0;
  state = null; keepDoes = "keep";
  phoneHolds = "me";
  getSession.mockReset().mockImplementation(async () => ({ data: { session: phoneHolds ? { access_token: `tok-${phoneHolds}`, user: { id: phoneHolds } } : null }, error: null }));
  (supabase.auth.signOut as jest.Mock).mockReset().mockImplementation(async () => { phoneHolds = null; return { error: null }; });
  (supabase.auth.admin.signOut as jest.Mock).mockReset().mockResolvedValue({ error: null });
  __resetClosedNotice();
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fn === "my_account_deletion") return ok(state);
    if (fn === "cancel_account_deletion") {
      if (keepDoes === "keep") { state = null; return ok({ status: "cancelled" }); }
      if (keepDoes === "lose-after-keeping") { state = null; throw new TypeError("Network request failed"); }
      if (keepDoes === "too-late") { state = { status: "closing" }; return refused; }
      return { data: null, error: { message: "not_requested" } };
    }
    return refused;   // draft 128: everything else refused for a blocked account
  });
});

describe("the state → the screen", () => {
  it("viewOf / gateShows", () => {
    expect(viewOf(null)).toEqual({ kind: "open" });
    expect(viewOf({ status: "cancelled" })).toEqual({ kind: "open" });
    expect(viewOf(requested)).toEqual({ kind: "requested", requestedAt: requested.requested_at });
    for (const s of ["closing", "closed", "held", "data_removed", "done"]) expect(viewOf({ status: s }).kind).toBe("closed");
    expect(viewOf({ status: "something-new" }).kind).toBe("unknown");   // never treated as open
    expect(gateShows({ view: { kind: "unknown" }, refusedHere: false })).toBe(false);   // an offline start stays usable
    expect(gateShows({ view: { kind: "unknown" }, refusedHere: true })).toBe(true);
    expect(isAccountClosed(refused.error)).toBe(true);
    expect(isAccountClosed({ message: "row-level security" })).toBe(false);
  });
});

describe("the screen", () => {
  it("an open account: the app, no gate", async () => {
    await draw();
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("my_account_deletion", {}));
    expect(screen.getByTestId("app")).toBeTruthy();
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
    expect(bearers()).toContain("tok-me");                         // read with the account's own token
  });

  it("requested: the pending screen REPLACES the app (not mounted), with when, Keep my account and Sign out", async () => {
    state = requested;
    await draw();
    expect(await screen.findByTestId("deletion-gate")).toBeTruthy();
    expect(screen.getByTestId("deletion-gate-title").props.children).toBe(PENDING_TITLE);
    expect(String(screen.getByTestId("deletion-gate-body").props.children)).toMatch(/after .*\(Beirut time\)/);
    expect(screen.getByTestId("deletion-gate-keep")).toBeTruthy();
    expect(screen.getByTestId("deletion-gate-signout")).toBeTruthy();
    expect(screen.queryByTestId("app")).toBeNull();
    // nothing else was called: only the state read (the gate's, and the "Delete my account now…" steps' own)
    expect([...new Set(rpc.mock.calls.map((c) => c[0]))]).toEqual(["my_account_deletion"]);
  });

  it("Keep my account: kept → the app comes back and every screen reads again", async () => {
    state = requested;
    const client = await draw();
    const spy = jest.spyOn(client, "invalidateQueries");
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    expect(await screen.findByTestId("app")).toBeTruthy();
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
    expect(rpc).toHaveBeenCalledWith("cancel_account_deletion", {});
    expect(spy).toHaveBeenCalledWith();                             // all queries
    expect(bearers().every((t) => t === "tok-me")).toBe(true);
  });

  it("Keep my account whose answer is lost after it kept: the state read decides → kept", async () => {
    state = requested; keepDoes = "lose-after-keeping";
    await draw();
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    expect(await screen.findByTestId("app")).toBeTruthy();
  });

  it("Keep refused while still requested: still the pending screen, with 'That didn't work'", async () => {
    state = requested; keepDoes = "refuse";
    await draw();
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    expect((await screen.findByTestId("deletion-gate-problem")).props.children).toBe(KEEP_FAILED);
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("Keep too late (deletion started): the closed screen, saying why; no Keep button", async () => {
    state = requested; keepDoes = "too-late";
    await draw();
    await fireEvent.press(await screen.findByTestId("deletion-gate-keep"));
    await waitFor(() => expect(screen.getByTestId("deletion-gate-title").props.children).toBe(CLOSED_TITLE));
    expect((await screen.findByTestId("deletion-gate-problem")).props.children).toBe(TOO_LATE);
    expect(screen.queryByTestId("deletion-gate-keep")).toBeNull();
  });

  it("another account signed in before Keep is pressed: nothing is sent", async () => {
    state = requested;
    await draw();
    const keepButton = await screen.findByTestId("deletion-gate-keep");
    getSession.mockResolvedValue({ data: { session: { access_token: "tok-b", user: { id: "B" } } }, error: null });
    await fireEvent.press(keepButton);
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(rpc).not.toHaveBeenCalledWith("cancel_account_deletion", {});
  });

  it.each([["closing", CLOSED_BODY], ["closed", CLOSED_BODY], ["held", HANDOVER_TEXT]])("%s: the closed screen, then signed out at once (Main R4: = website); bound to this account", async (status, body) => {
    state = { status };
    await draw();
    expect((await screen.findByTestId("deletion-gate-title")).props.children).toBe(CLOSED_TITLE);
    expect(screen.getByTestId("deletion-gate-body").props.children).toBe(body);
    expect(screen.queryByTestId("deletion-gate-keep")).toBeNull();
    await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalledWith({ scope: "local" }));
    expect(supabase.auth.admin.signOut).toHaveBeenCalledWith("tok-me", "global");      // its own token only
    expect(mockSignOut).not.toHaveBeenCalled();                                       // the unbound sign-out is gone
  });

  it("an account_closed answer from any call reads the state at once → the pending screen", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    state = requested;                                              // requested on the website meanwhile
    await act(async () => { noteAccountClosed("me"); });
    expect(await screen.findByTestId("deletion-gate")).toBeTruthy();
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("the state can't be read at start (offline): the app stays usable; after an account_closed answer it can't: 'couldn't check' with Try again", async () => {
    rpc.mockImplementation(async () => { throw new TypeError("Network request failed"); });
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    await act(async () => { noteAccountClosed("me"); });
    // while the read runs: "Checking…"; after it (and its one retry) failed: "couldn't check" with Try again
    expect(screen.getByTestId("deletion-gate-title").props.children).toBe(CHECKING_TITLE);
    expect(screen.queryByTestId("deletion-gate-retry")).toBeNull();
    await waitFor(() => expect(screen.getByTestId("deletion-gate-title").props.children).toBe(UNKNOWN_TITLE), { timeout: 6000 });
    expect(screen.getByTestId("deletion-gate-retry")).toBeTruthy();
  });

  it("an account_closed answer for ANOTHER account does nothing here", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    rpc.mockImplementation(async () => { throw new TypeError("Network request failed"); });
    await act(async () => { noteAccountClosed("someone-else"); });
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
  });
});

