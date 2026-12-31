/** Main, 28 Dec: "Delete my account now…" on the pending-deletion screen, carried through (Aux's test stops at the
 *  confirmation): the account closes, this phone is signed out and says so; a refusal keeps the screen and Keep. */
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), signInWithOtp: jest.fn(async () => ({ error: null })), getUser: jest.fn(async () => ({ data: { user: { id: "me", email: "me@example.com", identities: [] } }, error: null })) } } }));
jest.mock("../lib/session", () => ({ ...jest.requireActual("../lib/session"), useSession: () => ({ status: "signed-in", session: { user: { id: "me", email: "me@example.com" } } }) }));
import React from "react";
import { Alert, Text } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import { DeletionGate, __resetClosedNotice } from "../components/DeletionGate";
import { __resetAccountClosed } from "../lib/accountClosedSignal";
const rpc = supabase.rpc as jest.Mock;
let state: any; let close: any;
beforeEach(() => {
  __resetAccountClosed(); __resetClosedNotice(); state = { status: "requested", requested_at: "2026-12-28T10:00:00Z" };
  (supabase.auth.getSession as jest.Mock).mockReset().mockResolvedValue({ data: { session: { access_token: "tok-me", user: { id: "me" } } }, error: null });
  (supabase.auth.signOut as jest.Mock).mockReset().mockResolvedValue({ error: null });
  rpc.mockReset().mockImplementation(async (fn: string) => {
    if (fn === "my_account_deletion") return { data: state, error: null };
    if (fn === "close_my_account") return close();
    return { data: null, error: { message: "account_closed" } };
  });
});
async function pressDelete() {
  const seen: string[] = [];
  jest.spyOn(Alert, "alert").mockImplementation((t, _b, buttons) => { seen.push(String(t)); (buttons as any[] | undefined)?.find((b) => b.style === "destructive")?.onPress?.(); });
  await render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}><DeletionGate><Text testID="app">app</Text></DeletionGate></QueryClientProvider>);
  await fireEvent.press(await screen.findByTestId("delete-account-request"));
  await act(async () => { await new Promise((r) => setTimeout(r, 50)); });
  return seen;
}
it("closes, signs this phone out, says so once", async () => {
  close = async () => { state = { status: "closing", closed: true }; return { data: { status: "closing" }, error: null }; };
  const seen = await pressDelete();
  expect(rpc.mock.calls.filter((c) => c[0] === "close_my_account")).toHaveLength(1);
  await waitFor(() => expect(supabase.auth.signOut).toHaveBeenCalled());
  expect(seen).toHaveLength(2);
  expect(screen.queryByTestId("app")).toBeNull();
});
it("needs a fresh sign-in: asks for the code on this screen; Keep stays; nothing closed", async () => {
  close = async () => ({ data: null, error: { message: "reauth_required", code: "P0001" } });
  await pressDelete();
  expect(supabase.auth.signInWithOtp).toHaveBeenCalled();
  expect(supabase.auth.signOut).not.toHaveBeenCalled();
  expect(screen.getByTestId("deletion-gate-keep")).toBeTruthy();
  expect(rpc.mock.calls.map((c) => c[0]).filter((f) => !["my_account_deletion", "close_my_account"].includes(f))).toEqual([]);
});
