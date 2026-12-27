/** Profile → Notifications (three switches, push only), the offline sign-out warning, and non-interference (§3.9). */
// push ON for these tests (0.8.0 core ships with push OFF: lib/push/switch, pushOff.test.ts)
jest.mock("../lib/push/switch", () => ({ pushOn: () => true }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn() }, Stack: { Screen: () => null } }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
const mockPermission = { current: "granted" as "granted" | "denied" | "undetermined" };
jest.mock("../lib/push/native", () => ({ nativePush: { permission: async () => mockPermission.current, available: () => true, ask: async () => "denied" } }));
jest.mock("../lib/push/PushRoot", () => ({ registerNow: jest.fn() }));
import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { supabase } from "../lib/supabase";
import Notifications, { OFF_IN_SETTINGS, PUSH_ONLY_NOTE } from "../app/notifications";

const rpc = supabase.rpc as jest.Mock;
const show = async () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  await render(<QueryClientProvider client={qc}><Notifications /></QueryClientProvider>);
};
beforeEach(() => { rpc.mockReset(); mockPermission.current = "granted"; });

it("a server before s12 (no push_preferences_all): the three switches from push_preferences, no Lessons row", async () => {
  rpc.mockImplementation(async (fn: string) => (fn === "push_preferences_all"
    ? { data: null, error: { code: "PGRST202", message: "Could not find the function" } }
    : { data: [{ messages: true, games: false, bookings: true }], error: null }));
  await show();
  expect(await screen.findByTestId("push-pref-messages")).toBeTruthy();
  expect(screen.getByTestId("push-pref-games").props.value).toBe(false);
  expect(screen.queryByTestId("push-pref-lessons")).toBeNull();
  expect(rpc.mock.calls.map((c) => c[0]).slice(0, 2)).toEqual(["push_preferences_all", "push_preferences"]);
});

it("s12: four switches from push_preferences_all, Lessons included", async () => {
  rpc.mockResolvedValue({ data: [{ messages: true, games: true, bookings: true, lessons: false }], error: null });
  await show();
  expect(await screen.findByTestId("push-pref-lessons")).toBeTruthy();
  expect(screen.getByTestId("push-pref-lessons").props.value).toBe(false);
});

it("another failure of push_preferences_all is an error, not a silent fall-back", async () => {
  rpc.mockImplementation(async (fn: string) => (fn === "push_preferences_all" ? { data: null, error: { code: "PGRST301", message: "JWT expired" } } : { data: [{ messages: true, games: true, bookings: true }], error: null }));
  await show();
  await waitFor(() => expect(rpc).toHaveBeenCalled());
  expect(rpc.mock.calls.every((c) => c[0] !== "push_preferences")).toBe(true);
});

it("three switches with the server's values, and the push-only line", async () => {
  rpc.mockResolvedValue({ data: [{ messages: true, games: false, bookings: true }], error: null });
  await show();
  expect(await screen.findByTestId("push-pref-messages")).toBeTruthy();
  expect(screen.getByTestId("push-pref-games").props.value).toBe(false);
  expect(screen.getByTestId("push-only-note")).toHaveTextContent(PUSH_ONLY_NOTE);
  expect(rpc.mock.calls[0][0]).toBe("push_preferences_all");
});

it("a switch saves all three; the server's answer is shown", async () => {
  rpc.mockResolvedValueOnce({ data: [{ messages: true, games: true, bookings: true }], error: null })
     .mockResolvedValueOnce({ data: [{ messages: false, games: true, bookings: true }], error: null });
  await show();
  const sw = await screen.findByTestId("push-pref-messages");
  await act(async () => { fireEvent(sw, "valueChange", false); });
  await waitFor(() => expect(rpc).toHaveBeenCalledWith("set_push_preferences", { p_messages: false, p_games: true, p_bookings: true }));
  await waitFor(() => expect(screen.getByTestId("push-pref-messages").props.value).toBe(false));
});

it("permission off in the phone's settings: said plainly, with a way there; the app still works", async () => {
  mockPermission.current = "denied";
  rpc.mockResolvedValue({ data: [{ messages: true, games: true, bookings: true }], error: null });
  await show();
  expect(await screen.findByText(OFF_IN_SETTINGS)).toBeTruthy();
  expect(screen.getByText("Open settings")).toBeTruthy();
});

describe("non-interference (§3.9): push code calls only its own functions", () => {
  const dir = join(__dirname, "..", "lib", "push");
  const ALLOWED = new Set(["register_push_device", "forget_push_device", "confirm_push_token", "push_preferences", "push_preferences_all", "set_push_preferences", "set_push_language"]);   // A7: the phone's language (Main dev/125)
  it("no booking, cancellation, payment or mark function anywhere in lib/push", () => {
    for (const f of readdirSync(dir)) {
      const s = readFileSync(join(dir, f), "utf8");
      for (const m of s.matchAll(/rpc\("([a-z_]+)"/g)) expect(ALLOWED.has(m[1])).toBe(true);
      expect(s).not.toMatch(/\.from\(/);
      expect(s).not.toMatch(/cancel_booking|hold_slot|book_at_desk|release_hold|post_match|mark_notices|mark_conversation/);
    }
  });
});

describe("overnight review §12: preference saves", () => {
  const prefs = (m: boolean, g: boolean, b: boolean) => ({ data: [{ messages: m, games: g, bookings: b }], error: null });
  it("rapid changes are sent one after another, in order; the last change's answer is what stays", async () => {
    const answers: ((v: unknown) => void)[] = [];
    rpc.mockImplementation((fn: string) => (fn === "push_preferences_all" ? Promise.resolve(prefs(true, true, true)) : new Promise((r) => answers.push(r))));
    await show();
    const sw = await screen.findByTestId("push-pref-messages");
    await act(async () => { fireEvent(sw, "valueChange", false); });
    await waitFor(() => expect(answers).toHaveLength(1));
    // the switch is disabled while saving: a second tap cannot start a parallel save
    await waitFor(() => { const g = screen.getByTestId("push-pref-games").props; expect(g.disabled === true || g.enabled === false).toBe(true); });
    await act(async () => { answers[0](prefs(false, true, true)); });
    await waitFor(() => { const p = screen.getByTestId("push-pref-games").props; expect(p.disabled === true || p.enabled === false).toBe(false); });
    await act(async () => { fireEvent(screen.getByTestId("push-pref-games"), "valueChange", false); });
    await waitFor(() => expect(answers).toHaveLength(2));
    await act(async () => { answers[1](prefs(false, false, true)); });
    await waitFor(() => expect(screen.getByTestId("push-pref-games").props.value).toBe(false));
    expect(screen.getByTestId("push-pref-messages").props.value).toBe(false);
  });
  it("a save that fails: says so; the earlier choice still applies (the switch returns to the server's value)", async () => {
    rpc.mockImplementation(async (fn: string) => (fn === "push_preferences_all" ? prefs(true, true, true) : { data: null, error: { message: "boom" } }));
    await show();
    const sw = await screen.findByTestId("push-pref-bookings");
    await act(async () => { fireEvent(sw, "valueChange", false); });
    expect(await screen.findByTestId("push-pref-error")).toBeTruthy();
    expect(screen.getByTestId("push-pref-bookings").props.value).toBe(true);
  });
});
