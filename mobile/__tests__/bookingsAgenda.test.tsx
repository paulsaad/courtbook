/**
 * Bookings, option A (approved 4 Dec): one chronological agenda, Upcoming / Past and cancelled, All / Courts / Games,
 * grouped by week, with the website's statuses (Confirmed, You're in, Requested, Cancelled).
 */
const mockRows: unknown[] = [];
// 0.9.0 reschedule proposals (draft 0149) have their own tests (rescheduleUI); this file tests the screen around them
jest.mock("../components/RescheduleProposal", () => ({ RescheduleProposal: () => null }));
jest.mock("../components/ProposalsBanner", () => ({ ProposalsBanner: () => null }));
jest.mock("../lib/supabase", () => ({ supabase: { rpc: jest.fn(), from: jest.fn(), auth: { onAuthStateChange: jest.fn(() => ({ data: { subscription: { unsubscribe: jest.fn() } } })) } } }));
jest.mock("expo-router", () => ({ router: { push: jest.fn(), navigate: jest.fn() }, Stack: { Screen: () => null }, usePathname: () => "/bookings" }));
jest.mock("../lib/session", () => ({ useSession: () => ({ status: "signed-in", session: { user: { id: "me" } } }) }));
jest.mock("../components/PendingReservation", () => ({ PendingReservationBanner: () => null }));
jest.mock("../lib/bookings", () => ({ ...jest.requireActual("../lib/bookings"),
  useAgenda: () => ({ data: mockRows, isPending: false, isError: false, isRefetching: false, fetchStatus: "idle", refetch: jest.fn() }),
  useCourtTerms: () => ({ data: { b1: { price: 30, pay: "at_club", cutoffHours: 0.5 } } }) }));

import { act, fireEvent, render, screen } from "@testing-library/react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";
import Bookings, { weekGroups } from "../app/(tabs)/bookings";
import type { AgendaRow } from "../lib/bookings";

const H = 3600e3, D = 24 * H;
const at = (ms: number) => new Date(ms).toISOString();
const now = Date.now();
const row = (o: Partial<AgendaRow>): AgendaRow => ({ kind: "booking", id: "b", start_at: at(now + 2 * H), end_at: at(now + 3 * H), club_name: "Batroun Padel & Tennis Club",
  club_slug: "b", timezone: "Asia/Beirut", title: "Padel 1", status: "confirmed", role: null, ...o });
const show = () => render(<SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 393, height: 852 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}><Bookings /></SafeAreaProvider>);

beforeEach(() => {
  mockRows.length = 0;
  mockRows.push(
    row({ id: "b1" }),
    row({ kind: "match", id: "g1", title: "Padel", status: "open", role: "accepted", start_at: at(now + 4 * H), end_at: at(now + 5 * H) }),
    row({ kind: "match", id: "g2", title: "Tennis", status: "open", role: "pending", start_at: at(now + 9 * D), end_at: at(now + 9 * D + H) }),
    row({ id: "b2", status: "cancelled", start_at: at(now - 3 * D), end_at: at(now - 3 * D + H) }),
  );
});

it("Upcoming, All: courts and games together, soonest first, with Requested for a pending request", async () => {
  await show();
  expect(screen.getByText("Confirmed")).toBeTruthy();
  expect(screen.getByText("Joined")).toBeTruthy();
  expect(screen.getByText("Requested")).toBeTruthy();
  expect(screen.queryByText("Cancelled")).toBeNull();
  const labels = screen.getAllByRole("button").map((b) => b.props.accessibilityLabel).filter(Boolean);
  expect(labels.findIndex((l: string) => l.includes("Confirmed"))).toBeLessThan(labels.findIndex((l: string) => l.includes("Requested")));
  expect(screen.getByText("Book another court")).toBeTruthy();
});

it("filters: Courts shows only court bookings, Games only games", async () => {
  await show();
  await act(async () => { fireEvent.press(screen.getByTestId("filter-booking")); });
  expect(screen.getByText("Confirmed")).toBeTruthy();
  expect(screen.queryByText("Joined")).toBeNull();
  await act(async () => { fireEvent.press(screen.getByTestId("filter-match")); });
  expect(screen.queryByText("Confirmed")).toBeNull();
  expect(screen.getByText("Requested")).toBeTruthy();
});

it("Past and cancelled: the cancelled booking, most recent first", async () => {
  await show();
  await act(async () => { fireEvent.press(screen.getByText("Past and cancelled")); });
  expect(screen.getByText("Cancelled")).toBeTruthy();
  // UX 26 Dec: the "Most recent first" label went (the order is unchanged: newest first)
  expect(screen.queryByText("Confirmed")).toBeNull();
});

it("weekGroups: this week, next week, later (Monday first, Beirut)", () => {
  const monday = Date.parse("2026-12-07T08:00:00Z");   // a Monday
  const r = (d: number) => row({ id: String(d), start_at: at(monday + d * D) });
  const g = weekGroups([r(0), r(6), r(7), r(13), r(14)], monday);
  expect(g.map((x) => [x.title, x.rows.length])).toEqual([["This week", 2], ["Next week", 2], ["Later", 1]]);
});


import { courtLine } from "../lib/bookings";
it("upcoming court cards carry the club's terms, word for word as the website", async () => {
  await show();
  expect(screen.getByTestId("row-terms").props.children).toMatch(/^Pay \$30 at the club · free cancellation until /);
});
it("courtLine: payment words come from the booking's own record (never the club's current mode); unknown says nothing about paying", () => {
  const r = { start_at: "2026-12-10T16:00:00Z", timezone: "Asia/Beirut" };
  const now = Date.parse("2026-12-09T10:00:00Z");
  const t = (o: object) => ({ price: 30, pay: "at_club", cutoffHours: 6, ...o }) as Parameters<typeof courtLine>[1];
  expect(courtLine(r, t({}), now)).toBe("Pay $30 at the club · free cancellation until Thu 12:00");
  expect(courtLine(r, t({ price: 22.5 }), now)).toBe("Pay $22.50 at the club · free cancellation until Thu 12:00");
  expect(courtLine(r, t({ price: null }), now)).toBe("Pay at the club · free cancellation until Thu 12:00");
  expect(courtLine(r, t({ price: 0 }), now)).toBe("Pay at the club · free cancellation until Thu 12:00");
  expect(courtLine(r, t({ pay: "fee_only" }), now)).toBe("Pay $30 at the club · court free to cancel until Thu 12:00 · booking fee not refunded if you cancel");
  expect(courtLine(r, t({ pay: "fee_unsettled" }), now)).toBe("Pay $30 at the club · court free to cancel until Thu 12:00");
  expect(courtLine(r, t({ pay: "online" }), now)).toBe("Free cancellation until Thu 12:00");
  expect(courtLine(r, t({ pay: "unknown" }), now)).toBe("Court free to cancel until Thu 12:00");
  expect(courtLine(r, t({ cutoffHours: 48 }), now)).toBe("Pay $30 at the club · inside the cancellation cutoff");
  expect(courtLine(r, t({ cutoffHours: 48, pay: "fee_only" }), now)).toBe("Pay $30 at the club · inside the court's cancellation cutoff · booking fee not refunded if you cancel");
  expect(courtLine(r, undefined, now)).toBeNull();
});

describe("UX 26 Dec: lessons and empty states", () => {
  it("My lessons is one row on Bookings, opening the existing lessons screen", async () => {
    const { router } = jest.requireMock("expo-router") as { router: { push: jest.Mock } };
    router.push.mockClear();
    await show();
    await act(async () => { fireEvent.press(screen.getByTestId("bookings-lessons")); });
    expect(router.push).toHaveBeenCalledWith("/my-lessons");
  });
  it("nothing upcoming: one heading and one action, no paragraph repeating it", async () => {
    mockRows.length = 0;
    await show();
    expect(screen.getByText("No upcoming bookings or games")).toBeTruthy();
    expect(screen.getByText("Find a court")).toBeTruthy();
    expect(screen.queryByText(/show up here/)).toBeNull();
  });
});
