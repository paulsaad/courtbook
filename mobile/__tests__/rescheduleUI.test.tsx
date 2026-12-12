/**
 * WS15 (11 Dec): the player's side of a club's reschedule proposal (Main's draft 0149), rendered. The booking keeps its
 * original time until the server answers accepted; an answer read for another account is never shown.
 */
const mockRpc = jest.fn();
const mockUser = { id: "me" as string | null };
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a) } }));
jest.mock("../lib/session", () => ({ useSession: () => (mockUser.id ? { status: "signed-in", session: { user: { id: mockUser.id } } } : { status: "signed-out" }) }));
const mockPush = jest.fn();
jest.mock("expo-router", () => ({ router: { push: (...a: unknown[]) => mockPush(...a) } }));
import type { ReactNode } from "react";
import { Alert } from "react-native";
import { fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { RescheduleProposal } from "../components/RescheduleProposal";
import { ProposalsBanner } from "../components/ProposalsBanner";

const later = (h: number) => new Date(Date.now() + h * 3_600_000).toISOString();
const P = (o: Record<string, unknown> = {}) => ({
  proposal_id: "p1", booking_id: "b1", club_name: "Tripoli Padel", status: "open",
  from_court: "Court 1", from_start: "2026-12-14T16:00:00Z", from_end: "2026-12-14T17:00:00Z",
  to_court: "Court 2", to_start: "2026-12-14T18:00:00Z", to_end: "2026-12-14T19:00:00Z",
  price: "40", current_price: "30", expires_at: later(10), failure: null, ...o,
});
const wrap = async (ui: ReactNode) => render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false, gcTime: Infinity } } })}>{ui}</QueryClientProvider>);
const reads = (rows: unknown[]) => mockRpc.mockImplementation(async (fn: string) => fn === "my_reschedule_proposals" ? { data: rows, error: null } : { data: null, error: { message: "unexpected" } });

beforeEach(() => { mockRpc.mockReset(); mockPush.mockReset(); mockUser.id = "me"; jest.spyOn(Alert, "alert").mockImplementation((_t, _b, btns) => btns?.[1]?.onPress?.()); });

describe("booking screen: the proposal", () => {
  it("open: original and proposed side by side, the price change said, the original stays", async () => {
    reads([P()]);
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    expect(await screen.findByText("Tripoli Padel proposes another time")).toBeTruthy();
    expect(screen.getByText("Your booking now")).toBeTruthy();
    expect(screen.getByText("$40 (price changes)")).toBeTruthy();
    expect(screen.getByText(/Your booking stays as it is until you accept/)).toBeTruthy();
  });
  it("another booking's proposal: nothing shown", async () => {
    reads([P({ booking_id: "b2" })]);
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByTestId("reschedule-proposal")).toBeNull();
  });
  it("a server without 0149 (function missing): nothing shown, no error", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: "PGRST202", message: "Could not find the function public.my_reschedule_proposals" } });
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    await waitFor(() => expect(mockRpc).toHaveBeenCalled());
    expect(screen.queryByTestId("reschedule-proposal")).toBeNull();
  });
  it("accept refused as slot_taken: says the original stays; never 'moved'", async () => {
    mockRpc.mockImplementation(async (fn: string) => fn === "my_reschedule_proposals" ? { data: [P()], error: null }
      : fn === "accept_reschedule" ? { data: { status: "failed", reason: "slot_taken" }, error: null } : { data: null, error: { message: "x" } });
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    await fireEvent.press(await screen.findByText("Accept the new time"));
    await waitFor(() => expect(mockRpc).toHaveBeenCalledWith("accept_reschedule", { p_proposal: "p1" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("The proposed time was booked by someone else meanwhile. Your booking stays as it was.");
    expect(screen.queryByText(/new time\./)).toBeNull();
  });
  it("accept with a lost answer: unknown, no success claimed", async () => {
    mockRpc.mockImplementation(async (fn: string) => { if (fn === "accept_reschedule") throw new Error("network"); return { data: [P()], error: null }; });
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    await fireEvent.press(await screen.findByText("Accept the new time"));
    expect(await screen.findByRole("alert")).toHaveTextContent("We couldn't confirm the answer. Your booking is shown as the server has it now.");
    expect(screen.queryByText(/^Done/)).toBeNull();
  });
  it("expired while open on screen: no Accept button", async () => {
    reads([P({ expires_at: later(-1) })]);
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    expect(await screen.findByText("The club's proposal")).toBeTruthy();
    expect(screen.queryByText("Accept the new time")).toBeNull();
  });
  it("signed out: no read, nothing shown", async () => {
    mockUser.id = null; reads([P()]);
    await wrap(<RescheduleProposal bookingId="b1" tz="Asia/Beirut" />);
    await new Promise((r) => setTimeout(r, 20));
    expect(mockRpc).not.toHaveBeenCalled();
    expect(screen.queryByTestId("reschedule-proposal")).toBeNull();
  });
});

describe("Bookings tab: the banner", () => {
  it("one line per open proposal, opening its booking; decided and expired ones not listed", async () => {
    reads([P(), P({ proposal_id: "p2", booking_id: "b2", status: "declined" }), P({ proposal_id: "p3", booking_id: "b3", expires_at: later(-2) })]);
    await wrap(<ProposalsBanner />);
    const lines = await screen.findAllByTestId("proposal-banner");
    expect(lines).toHaveLength(1);
    await fireEvent.press(lines[0]);
    expect(mockPush).toHaveBeenCalledWith("/booking/b1");
  });
});
