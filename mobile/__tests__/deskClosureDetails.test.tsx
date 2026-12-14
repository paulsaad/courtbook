/**
 * Closure details (15 Dec, WS6): the calendar opens a closure's details instead of a removal dialog. The closure is shown
 * in full before anything can be removed; Reopen asks for confirmation; the server decides; a refused or lost answer is
 * never shown as success; a closure that is gone is said so, without a Reopen button.
 */
import { Alert } from "react-native";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const mockBack = jest.fn();
jest.mock("expo-router", () => ({
  useRouter: () => ({ back: mockBack, push: jest.fn() }),
  useLocalSearchParams: () => ({ id: "b1" }),
  Redirect: ({ href }: { href: string }) => { const { Text: T } = jest.requireActual("react-native"); return <T>{`redirect:${href}`}</T>; },
}));
type Block = { id: string; court_id: string; start_at: string; end_at: string; reason: string | null; weekly: boolean | null } | null;
let mockBlock: Block;
let mockReopen: jest.Mock;
const mockRefusal = jest.fn();
let mockRank: string | null = "receptionist";
jest.mock("../lib/desk/context", () => ({
  deskKey: (_d: unknown, ...k: unknown[]) => ["desk", ...k],
  useDesk: () => ({
    club: mockRank ? { club_id: "club-1", rank: mockRank, timezone: "Asia/Beirut" } : null,
    onRefusal: mockRefusal,
    source: {
      club: async () => ({ kind: "ok", value: { club: { timezone: "Asia/Beirut", slot_minutes: 30 }, courts: [{ id: "k1", name: "Padel 1" }] } }),
      closure: async () => ({ kind: "ok", value: mockBlock }),
      reopenCourt: (...a: unknown[]) => mockReopen(...a),
    },
  }),
}));
import ClosureDetails from "../app/desk/closure";

const future = (h: number) => new Date(Date.now() + h * 3600_000).toISOString();
const block = (over: Partial<NonNullable<Block>> = {}): Block => ({ id: "b1", court_id: "k1", start_at: future(26), end_at: future(27), reason: "Maintenance: net", weekly: false, ...over });
let alerts: { title: string; buttons?: { text?: string; onPress?: () => unknown }[] }[] = [];
const qcs: QueryClient[] = [];
const show = async () => { const qc = new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } }); qcs.push(qc); await render(<QueryClientProvider client={qc}><ClosureDetails /></QueryClientProvider>); };
const confirm = async () => { const b = alerts.at(-1)!.buttons!.find((x) => x.text === "Reopen")!; await act(async () => { await b.onPress!(); }); };

beforeEach(() => {
  mockBlock = block(); mockRank = "receptionist"; mockReopen = jest.fn(async () => ({ kind: "ok", value: "removed", origin: "server" }));
  alerts = []; mockRefusal.mockClear(); mockBack.mockClear();
  jest.spyOn(Alert, "alert").mockImplementation(((title: string, _m?: string, buttons?: never) => { alerts.push({ title, buttons }); }) as never);
});
afterEach(() => { jest.restoreAllMocks(); for (const q of qcs.splice(0)) q.clear(); });

describe("closure details (WS6)", () => {
  it("C1 shows the closure in full (court, time, reason) and removes nothing on the first tap: Reopen only asks", async () => {
    await show();
    await waitFor(() => expect(screen.getByText("Padel 1 is closed")).toBeTruthy());
    expect(screen.getByText("Maintenance: net")).toBeTruthy();
    await fireEvent.press(screen.getByTestId("closure-reopen"));
    expect(alerts.at(-1)!.title).toBe("Reopen Padel 1?");
    expect(mockReopen).not.toHaveBeenCalled();
  });
  it("C2 confirmed: one call for this club and this closure; then 'open again'", async () => {
    await show();
    await waitFor(() => screen.getByTestId("closure-reopen"));
    await fireEvent.press(screen.getByTestId("closure-reopen"));
    await confirm();
    expect(mockReopen).toHaveBeenCalledTimes(1);
    expect(mockReopen).toHaveBeenCalledWith("club-1", "b1");
    await waitFor(() => expect(screen.getByText("Padel 1 is open again")).toBeTruthy());
  });
  it("C3 a refusal is 'Not allowed', handed to the workspace (memberships re-read), never 'open again' or 'already reopened'", async () => {
    mockReopen = jest.fn(async () => ({ kind: "error", message: "forbidden" }));
    await show();
    await waitFor(() => screen.getByTestId("closure-reopen"));
    await fireEvent.press(screen.getByTestId("closure-reopen"));
    await confirm();
    expect(alerts.some((a) => a.title === "Not allowed")).toBe(true);
    expect(mockRefusal).toHaveBeenCalledWith("forbidden");
    expect(screen.queryByText(/open again|Already reopened/)).toBeNull();
  });
  it("C4 a lost answer is 'Couldn't confirm' and nothing is sent again", async () => {
    mockReopen = jest.fn(async () => ({ kind: "error", message: "Network request failed" }));
    await show();
    await waitFor(() => screen.getByTestId("closure-reopen"));
    await fireEvent.press(screen.getByTestId("closure-reopen"));
    await confirm();
    expect(alerts.some((a) => a.title === "Couldn't confirm")).toBe(true);
    expect(mockReopen).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/open again/)).toBeNull();
  });
  it("C5 a closure that is no longer there: said so, no Reopen button", async () => {
    mockBlock = null;
    await show();
    await waitFor(() => expect(screen.getByTestId("closure-gone")).toBeTruthy());
    expect(screen.queryByTestId("closure-reopen")).toBeNull();
  });
  it("C6 one date of a weekly closure says that only this date reopens", async () => {
    mockBlock = block({ weekly: true });
    await show();
    await waitFor(() => expect(screen.getByText(/One date of a weekly closure/)).toBeTruthy());
  });
  it("C7 a closure that has ended offers no Reopen", async () => {
    mockBlock = block({ start_at: future(-3), end_at: future(-2) });
    await show();
    await waitFor(() => expect(screen.getByText("This closure has ended.")).toBeTruthy());
    expect(screen.queryByTestId("closure-reopen")).toBeNull();
  });
  it("C8 without a club rank the screen is not shown (requireClub)", async () => {
    mockRank = null;
    await show();
    expect(screen.getByText("redirect:/desk")).toBeTruthy();
  });
});
