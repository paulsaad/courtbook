/**
 * Paul, 28 Dec (finding 2 on aux/131): an account_closed refusal overrides cached open-account data AT ONCE, even if the
 * status read that follows fails; only a read that started after the refusal can show the app again.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), admin: { signOut: jest.fn() } } } }));
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));

import React from "react";
import { Text } from "react-native";
import { act, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { DeletionGate, UNKNOWN_TITLE, PENDING_TITLE } from "../components/DeletionGate";
import { effectiveView } from "../lib/deletionGate";
import { __resetAccountClosed, clearAccountClosed, noteAccountClosed, refusalFor } from "../lib/accountClosedSignal";

const rpc = supabase.rpc as jest.Mock;
const open = { kind: "open" } as const;
const requested = { kind: "requested", requestedAt: null } as const;

describe("effectiveView", () => {
  it("no refusal: the data", () => {
    expect(effectiveView({ view: open, seq: 0 }, false, null)).toEqual(open);
    expect(effectiveView(undefined, true, null)).toEqual({ kind: "unknown" });
    expect(effectiveView(undefined, false, null)).toEqual(open);
  });
  it("open data read BEFORE the refusal → unknown (blocked), whatever the query's error state", () => {
    expect(effectiveView({ view: open, seq: 3 }, false, { seq: 4 })).toEqual({ kind: "unknown" });
    expect(effectiveView({ view: open, seq: 3 }, true, { seq: 4 })).toEqual({ kind: "unknown" });
    expect(effectiveView(undefined, false, { seq: 1 })).toEqual({ kind: "unknown" });
  });
  it("a read that started at or after the refusal decides", () => {
    expect(effectiveView({ view: open, seq: 4 }, false, { seq: 4 })).toEqual(open);
    expect(effectiveView({ view: requested, seq: 5 }, false, { seq: 4 })).toEqual(requested);
  });
  it("older blocked data stays blocked (its own screen) until re-read", () => {
    expect(effectiveView({ view: requested, seq: 1 }, true, { seq: 4 })).toEqual(requested);
  });
});

describe("refusals are kept per account (one account's never replaces another's)", () => {
  beforeEach(() => __resetAccountClosed());
  it("A, then B: both stand; clearing B leaves A", () => {
    noteAccountClosed("A");
    const a = refusalFor("A");
    noteAccountClosed("B");
    expect(refusalFor("A")).toBe(a);                                  // the same object: not replaced, not renumbered
    expect(refusalFor("B")!.seq).toBeGreaterThan(a!.seq);
    clearAccountClosed("B");
    expect(refusalFor("B")).toBeNull();
    expect(refusalFor("A")).toBe(a);
  });
  it("clearing an account with no refusal changes nothing", () => {
    noteAccountClosed("A");
    const a = refusalFor("A");
    clearAccountClosed("nobody");
    expect(refusalFor("A")).toBe(a);
  });
});

describe("on screen", () => {
  let answer: "open" | "fail" | "requested" | "hang" = "open";
  let release: (() => void) | null = null;
  beforeEach(() => {
    __resetAccountClosed(); answer = "open"; release = null;
    (supabase.auth.getSession as jest.Mock).mockReset().mockResolvedValue({ data: { session: { access_token: "tok-me", user: { id: "me" } } }, error: null });
    rpc.mockReset().mockImplementation(async (fn: string) => {
      if (fn !== "my_account_deletion") return { data: null, error: { message: "account_closed" } };
      if (answer === "fail") throw new TypeError("Network request failed");
      if (answer === "hang") { await new Promise<void>((r) => { release = r; }); return { data: null, error: null }; }
      return { data: answer === "requested" ? { status: "requested", requested_at: null } : null, error: null };
    });
  });
  const draw = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>);

  it("cached open, then a refusal, then the status read FAILS → the gate, at once and after", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    answer = "fail";
    await act(async () => { noteAccountClosed("me"); });
    expect(screen.queryByTestId("app")).toBeNull();                          // immediately: the cached open is not believed
    expect(screen.getByTestId("deletion-gate")).toBeTruthy();
    await act(async () => { await new Promise((r) => setTimeout(r, 6500)); });  // the read (and its one retry) failed
    expect(screen.queryByTestId("app")).toBeNull();
    expect(screen.getByTestId("deletion-gate-title").props.children).toBe(UNKNOWN_TITLE);
  }, 15000);

  it("cached open, a refusal, and no read at all (offline, never answers) → still the gate", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    answer = "hang";
    await act(async () => { noteAccountClosed("me"); });
    expect(screen.queryByTestId("app")).toBeNull();
    expect(screen.getByTestId("deletion-gate")).toBeTruthy();
  });

  it("a read already in flight when the refusal lands, answering open → not believed; the next read decides", async () => {
    answer = "hang";
    await draw();
    await waitFor(() => expect(release).not.toBeNull());
    const first = release!; release = null;
    await act(async () => { noteAccountClosed("me"); });                     // the in-flight read started before it
    await act(async () => { first(); await new Promise((r) => setTimeout(r, 20)); });
    expect(screen.queryByTestId("app")).toBeNull();
    expect(screen.getByTestId("deletion-gate")).toBeTruthy();
  });

  it("a read started after the refusal says requested → the pending screen", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    answer = "requested";
    await act(async () => { noteAccountClosed("me"); });
    // the gate shows at once (unknown); the fresh read then says requested
    await waitFor(() => expect(screen.getByTestId("deletion-gate-title").props.children).toBe(PENDING_TITLE));
  });

  it("a read started after the refusal says open → the app again (the server's fresh word)", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    await act(async () => { noteAccountClosed("me"); });
    expect(await screen.findByTestId("app")).toBeTruthy();
  });

  it("this account refused (read fails), then a LATE refusal for another account → the gate stays", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    answer = "fail";
    await act(async () => { noteAccountClosed("me"); });
    expect(screen.getByTestId("deletion-gate")).toBeTruthy();
    await act(async () => { noteAccountClosed("previous"); });        // e.g. a request the previous account sent earlier
    expect(screen.queryByTestId("app")).toBeNull();
    expect(screen.getByTestId("deletion-gate")).toBeTruthy();
    await act(async () => { clearAccountClosed("previous"); });
    expect(screen.queryByTestId("app")).toBeNull();
  });

  it("another account's refusal overrides nothing here", async () => {
    await draw();
    expect(await screen.findByTestId("app")).toBeTruthy();
    answer = "fail";
    await act(async () => { noteAccountClosed("someone-else"); });
    expect(screen.getByTestId("app")).toBeTruthy();
    expect(screen.queryByTestId("deletion-gate")).toBeNull();
  });
});
