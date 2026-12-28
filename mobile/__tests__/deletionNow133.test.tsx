/**
 * Main D-3 (28 Dec): the pending-deletion screen keeps "Delete my account now…" (as the Profile card and the website's
 * /account-pending do), with DeleteAccount's own steps; only while the 24 hours run.
 */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), getUser: jest.fn(async () => ({ data: { user: { id: "me", identities: [] } } })), admin: { signOut: jest.fn() } } } }));
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));

import React from "react";
import { Alert, Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { DeletionGate, __resetClosedNotice } from "../components/DeletionGate";
import { __resetAccountClosed } from "../lib/accountClosedSignal";

const rpc = supabase.rpc as jest.Mock;
let state: unknown = null;
beforeEach(() => {
  __resetAccountClosed(); __resetClosedNotice(); state = null;
  (supabase.auth.getSession as jest.Mock).mockReset().mockResolvedValue({ data: { session: { access_token: "tok-me", user: { id: "me" } } }, error: null });
  (supabase.auth.signOut as jest.Mock).mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockImplementation(async (fn: string) => (fn === "my_account_deletion" ? { data: state, error: null } : { data: null, error: { message: "account_closed" } }));
});
const draw = () => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>);

it("requested: Keep my account AND Delete my account now… (once each); pressing it asks to confirm, nothing sent yet", async () => {
  state = { status: "requested", requested_at: "2026-12-28T10:00:00Z" };
  const alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
  await draw();
  expect(await screen.findByTestId("deletion-gate-keep")).toBeTruthy();
  const now = await screen.findByTestId("delete-account-request");
  expect(screen.getAllByText("Delete my account now…")).toHaveLength(1);
  expect(screen.queryByTestId("delete-account-keep")).toBeNull();          // one Keep only: the screen's
  await fireEvent.press(now);
  expect(alert).toHaveBeenCalled();
  expect(rpc.mock.calls.map((c) => c[0]).filter((f) => f !== "my_account_deletion")).toEqual([]);
  alert.mockRestore();
});

it.each([["closing"], ["held"]])("%s: no Delete now (it is already under way)", async (status) => {
  state = { status };
  await draw();
  expect(await screen.findByTestId("deletion-gate")).toBeTruthy();
  await act(async () => { await new Promise((r) => setTimeout(r, 30)); });
  expect(screen.queryByTestId("delete-account-request")).toBeNull();
});

it("its steps' calls carry the account's own token", async () => {
  state = { status: "requested", requested_at: null };
  await draw();
  await screen.findByTestId("delete-account-request");
  const { bearers } = jest.requireActual("./fixtures/builderRpc") as { bearers: string[] };
  await waitFor(() => expect(bearers.filter((t) => t === "tok-me").length).toBeGreaterThanOrEqual(2));
});
