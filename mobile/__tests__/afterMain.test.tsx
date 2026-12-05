/**
 * After Main's migrations (0115 #258 notifications, #259 general level guide): the server's own unread count and
 * per-game/booking marking, booking notices that open the booking, and a level guide for every sport.
 */
const mockRpc = jest.fn();
const mockFrom = jest.fn();
jest.mock("../lib/supabase", () => ({ supabase: { rpc: (...a: unknown[]) => mockRpc(...a), from: (...a: unknown[]) => mockFrom(...a) } }));
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { SafeAreaProvider } from "react-native-safe-area-context";
import { render, screen } from "@testing-library/react-native";
import { fetchUnreadCount, markBookingRead, markGameRead, noticeTarget, activityKey } from "../lib/activity";
import { LevelSheet } from "../components/LevelSheet";
import { guideFor, GUIDE } from "@shared/levels";

beforeEach(() => { mockRpc.mockReset(); mockFrom.mockReset(); });

describe("the unread count (contract §1)", () => {
  it("unread_notice_count when the server has it", async () => {
    mockRpc.mockResolvedValue({ data: 137, error: null });
    await expect(fetchUnreadCount()).resolves.toBe(137);
    expect(mockFrom).not.toHaveBeenCalled();
  });
  it("before 0115 (PGRST202): the count-only read, same number", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: "PGRST202" } });
    mockFrom.mockReturnValue({ select: () => ({ is: async () => ({ count: 4, error: null }) }) });
    await expect(fetchUnreadCount()).resolves.toBe(4);
  });
  it("any other failure is a failure (the cached count stays, no guess)", async () => {
    mockRpc.mockResolvedValue({ data: null, error: { code: "500", message: "x" } });
    await expect(fetchUnreadCount()).rejects.toBeTruthy();
  });
});

describe("marking read (contract §3)", () => {
  const base = { unreadIds: jest.fn(async () => ["n1"]), rpc: jest.fn(async () => ({ error: null })), generation: () => 1 };
  it("a game: one mark_notices_read_for call; no id read", async () => {
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    const markFor = jest.fn(async () => ({ error: null }));
    await markGameRead(qc, "m1", { ...base, markFor });
    expect(markFor).toHaveBeenCalledWith({ p_match: "m1" });
    expect(base.unreadIds).not.toHaveBeenCalled();
    expect(inv).toHaveBeenCalledWith({ queryKey: activityKey });
  });
  it("before 0115 (PGRST202): falls back to the ids + mark_notifications_read", async () => {
    const d = { ...base, unreadIds: jest.fn(async () => ["n1"]), rpc: jest.fn(async () => ({ error: null })), markFor: jest.fn(async () => ({ error: { code: "PGRST202" } })) };
    await markGameRead(new QueryClient(), "m1", d);
    expect(d.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_ids: ["n1"] });
  });
  it("another account meanwhile: nothing refreshed", async () => {
    let gen = 1;
    const qc = new QueryClient(); const inv = jest.spyOn(qc, "invalidateQueries").mockResolvedValue();
    await markGameRead(qc, "m1", { ...base, generation: () => gen, markFor: jest.fn(async () => { gen = 2; return { error: null }; }) });
    expect(inv).not.toHaveBeenCalled();
  });
  it("a booking: mark_notices_read_for p_booking", async () => {
    const markFor = jest.fn(async () => ({ error: null }));
    await markBookingRead(new QueryClient(), "b1", markFor, () => 1);
    expect(markFor).toHaveBeenCalledWith({ p_booking: "b1" });
  });
});

it("a booking notice with its booking opens that booking; a game's still opens the game", () => {
  expect(noticeTarget({ kind: "booking_changed", match_id: null, booking_id: "b1" })).toMatchObject({ pathname: "/booking/[id]", params: { id: "b1" } });
  expect(noticeTarget({ kind: "booking_changed", match_id: null })).toMatchObject({ pathname: "/bookings" });
  expect(noticeTarget({ kind: "booking_moved", match_id: "m1", booking_id: "b1" })).toMatchObject({ pathname: "/game/[id]" });
});

describe("a level guide for every sport (#259)", () => {
  it("a sport with its own guide keeps it; a new sport gets the general guide, never blank", () => {
    expect(guideFor("padel")).toBe(GUIDE.padel);
    expect(guideFor("cricket").levels.every((l) => l.text.length > 0)).toBe(true);
  });
  it("the level sheet for a sport added later shows ten described levels", async () => {
    await render(
      <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } }}>
        <QueryClientProvider client={new QueryClient()}><LevelSheet sport="cricket" sportName="Cricket" current={null} onClose={() => {}} /></QueryClientProvider>
      </SafeAreaProvider>,
    );
    expect(screen.getByText(guideFor("cricket").levels[0].text)).toBeTruthy();
    expect(screen.getByText(guideFor("cricket").levels[9].text)).toBeTruthy();
  });
});
