jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn() } }));
const mockRecover = jest.fn(async () => {});
jest.mock("../lib/authRecovery", () => ({ recoverFromAuthFailure: () => mockRecover() }));
import { act, renderHook } from "@testing-library/react-native";
import { setNet } from "./fixtures/net";
import { connectivity } from "../lib/connectivityLive";
import { supabase } from "../lib/supabase";
import { CANCEL_MESSAGES, useCancellation } from "../lib/cancel";

const rpc = supabase.rpc as jest.Mock;
const flush = () => act(async () => { for (let i = 0; i < 20; i++) await Promise.resolve(); });

beforeEach(() => { rpc.mockReset(); mockRecover.mockClear(); setNet(true); });

async function setup(statuses: (string | "unreachable")[]) {
  const read = jest.fn(async () => statuses.shift() ?? "confirmed");
  const view = await renderHook(() => useCancellation({ bookingId: "b1", read }));
  return { view, read };
}

it("offline: sends nothing, booking unchanged", async () => {
  setNet(false);
  const { view } = await setup([]);
  await act(async () => { await view.result.current.submit(); });
  expect(rpc).not.toHaveBeenCalled();
  expect(view.result.current.problem).toBe(CANCEL_MESSAGES.offline);
});

it("unreachable for a moment after returning to the app: the offline refusal does not wait for the display", async () => {
  // iPhone 11, 3 Dec: the bar waits out a foreground blip; the cancellation safeguard does not.
  connectivity.foreground();
  connectivity.report({ isConnected: true, isInternetReachable: false });
  expect(connectivity.shownOnline()).toBe(true);
  const { view } = await setup([]);
  await act(async () => { await view.result.current.submit(); });
  expect(rpc).not.toHaveBeenCalled();
  expect(view.result.current.problem).toBe(CANCEL_MESSAGES.offline);
});

it("a request lost while unreachable is re-checked when the strict signal returns (not onlineManager)", async () => {
  rpc.mockImplementationOnce(() => {
    connectivity.__endResumeGrace();   // a definitive loss (0.8.0 resume window, lib/connectivity.ts rule 1)
    connectivity.report({ isConnected: false, isInternetReachable: false });
    return Promise.resolve({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
  });
  const { view, read } = await setup(["cancelled"]);
  await act(async () => { await view.result.current.submit(); });
  expect(view.result.current.phase).toBe("uncertain");
  expect(read).not.toHaveBeenCalled();
  await act(async () => { connectivity.report({ isConnected: true, isInternetReachable: true }); });
  await flush();
  expect(read).toHaveBeenCalledTimes(1);
});

it("connection drops mid-request: shows the database's status once back online (it did cancel)", async () => {
  rpc.mockImplementationOnce(() => { setNet(false); return Promise.resolve({ data: null, error: { message: "TypeError: Network request failed", code: "" } }); });
  const { view, read } = await setup(["cancelled"]);
  await act(async () => { await view.result.current.submit(); });
  expect(view.result.current.phase).toBe("uncertain");
  expect(read).not.toHaveBeenCalled();
  await act(async () => { setNet(true); });
  await flush();
  expect(read).toHaveBeenCalledTimes(1);
  expect(view.result.current.phase).toBe("idle");
  expect(view.result.current.problem).toBeNull();
});

it("connection drops mid-request and the cancel never arrived: says the booking is still active", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "AbortError: Aborted", code: "" } });
  const { view } = await setup(["confirmed"]);
  await act(async () => { await view.result.current.submit(); });
  await flush();
  expect(view.result.current.phase).toBe("idle");
  expect(view.result.current.problem).toBe(CANCEL_MESSAGES.stillActive);
});

it("re-read also fails: stays uncertain rather than guessing", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "TypeError: Network request failed", code: "" } });
  const { view } = await setup(["unreachable"]);
  await act(async () => { await view.result.current.submit(); });
  await flush();
  expect(view.result.current.phase).toBe("uncertain");
  expect(view.result.current.problem).toBe(CANCEL_MESSAGES.uncertain);
});

it("a retry answered 'no longer active' re-reads the booking instead of showing an error", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "not_confirmed", code: "P0001" } });
  const { view, read } = await setup(["cancelled"]);
  await act(async () => { await view.result.current.submit(); });
  await flush();
  expect(read).toHaveBeenCalled();
  expect(view.result.current.problem).toBeNull();
});

it("the session ended: nothing cancelled, the shared recovery runs (sign in over this booking); a refusal doesn't", async () => {
  rpc.mockResolvedValueOnce({ data: null, error: { message: "JWT expired", status: 401 } });
  const { view } = await setup([]);
  await act(async () => { await view.result.current.submit(); });
  await flush();
  expect(mockRecover).toHaveBeenCalledTimes(1);
  expect(view.result.current.phase).toBe("idle");
  rpc.mockResolvedValueOnce({ data: null, error: { message: "inside_cutoff", code: "P0001" } });
  await act(async () => { await view.result.current.submit(); });
  await flush();
  expect(mockRecover).toHaveBeenCalledTimes(1);
});
