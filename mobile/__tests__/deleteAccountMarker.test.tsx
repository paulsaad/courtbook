/**
 * Final release gate 5 (8 Dec evening): the closing marker is written BEFORE the close is sent, removed once the outcome
 * is known (closed: with the account's records; refused: records kept), and KEPT when the outcome is unknown, so the next
 * start can finish the cleanup (lib/forgetOnPhone settleClosing).
 */
const order: string[] = [];
let mockForgetOk = true;
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.requireActual("./fixtures/builderRpc").builderRpc(), auth: { signOut: jest.fn(), getSession: jest.fn(), getUser: jest.fn(), admin: { signOut: jest.fn() } } } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "A" } } }) }));
jest.mock("../lib/forgetOnPhone", () => ({
  markClosing: jest.fn(async (id: string) => { order.push(`mark ${id}`); }),
  clearClosing: jest.fn(async (id: string) => { order.push(`clear ${id}`); }),
  forgetAccountOnPhone: jest.fn(async (id: string) => { order.push(`forget ${id}`); return mockForgetOk; }),
}));
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { supabase } from "../lib/supabase";
import { CLOSED_TEXT, CLOSED_TITLE } from "../lib/accountClosing";
import { DeleteAccount } from "../components/DeleteAccount";

const rpc = supabase.rpc as jest.Mock;
const ok = (data: unknown = null) => ({ data, error: null });
const err = (message: string) => ({ data: null, error: { message } });
let alert: jest.SpyInstance;
beforeEach(() => {
  order.length = 0; rpc.mockReset(); mockForgetOk = true;
  (supabase.auth.signOut as jest.Mock).mockReset().mockImplementation(async () => { (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: null }, error: null }); return { error: null }; });   // 28 Dec: the local sign-out empties the modelled session
  (supabase.auth.getSession as jest.Mock).mockResolvedValue({ data: { session: { access_token: "this-phone", user: { id: "A" } } }, error: null });
  (supabase.auth.getUser as jest.Mock).mockResolvedValue({ data: { user: { id: "A", app_metadata: {} } } });
  (supabase.auth.admin.signOut as jest.Mock).mockResolvedValue({ error: null });
  alert = jest.spyOn(Alert, "alert").mockImplementation(() => {});
});
afterEach(() => alert.mockRestore());
const confirm = async () => {
  await render(<DeleteAccount />);
  await fireEvent.press(await screen.findByTestId("delete-account-request"));
  void alert.mock.calls[0][2][1].onPress();
};

it("closed: marker written before the close is sent; then A's records removed and the marker cleared", async () => {
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "my_account_deletion" ? ok(null) : ok({ status: "closing" }); });
  await confirm();
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  const sent = order.indexOf("rpc close_my_account");
  expect(order.indexOf("mark A")).toBeGreaterThan(-1);
  expect(order.indexOf("mark A")).toBeLessThan(sent);
  expect(order.slice(sent)).toEqual(expect.arrayContaining(["forget A", "clear A"]));
});

it("refused (nothing written): marker cleared, records kept", async () => {
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "my_account_deletion" ? ok(null) : err("staff_role"); });
  await confirm();
  expect(await screen.findByText(/club role changed while we were closing your account/)).toBeTruthy();
  expect(order).toContain("clear A");
  expect(order).not.toContain("forget A");
});

it("answer lost and status unreadable (outcome unknown): marker KEPT for the next start, records kept", async () => {
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); if (fn === "close_my_account") throw new TypeError("Network request failed"); if (order.filter((o) => o === "rpc my_account_deletion").length > 1) throw new TypeError("Network request failed"); return ok(null); });
  await confirm();
  await waitFor(() => expect(order).toContain("rpc close_my_account"));
  await new Promise((r) => setTimeout(r, 50));
  expect(order).toContain("mark A");
  expect(order).not.toContain("clear A");
  expect(order).not.toContain("forget A");
});

it("review finding 2: closed, but removing A's records failed: the marker is KEPT for the next start", async () => {
  mockForgetOk = false;
  rpc.mockImplementation(async (fn: string) => { order.push(`rpc ${fn}`); return fn === "my_account_deletion" ? ok(null) : ok({ status: "closing" }); });
  await confirm();
  await waitFor(() => expect(alert).toHaveBeenLastCalledWith(CLOSED_TITLE, CLOSED_TEXT));
  expect(order).toContain("forget A");
  expect(order).not.toContain("clear A");
});
