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

// After the 5 Dec decision (separate Bell and Messages counts), 0115's all-kinds calls are not used: unread_notice_count
// would count chat messages on the bell, and mark_notices_read_for(p_match) would mark a game's chat read from the game
// screen. Main is asked for kind-aware variants; until then the kind-aware table reads stay (lib/activity.ts).
describe("0115 all-kinds calls are not used where the counts are separate", () => {
  it("the bell's count is the kind-aware count-only read, never unread_notice_count", async () => {
    const neq = jest.fn(async () => ({ count: 4, error: null }));
    mockFrom.mockReturnValue({ select: () => ({ is: () => ({ neq }) }) });
    await expect(fetchUnreadCount()).resolves.toBe(4);
    expect(neq).toHaveBeenCalledWith("kind", "match_message");
    expect(mockRpc).not.toHaveBeenCalledWith("unread_notice_count");
  });
  it("a game marks its own kinds through ids; no mark_notices_read_for(p_match)", async () => {
    const d = { unreadIds: jest.fn(async () => ["n1"]), newerFromOthers: jest.fn(async () => false), rpc: jest.fn(async () => ({ error: null })), generation: () => 1 };
    await markGameRead(new QueryClient(), "m1", d, "game", { refresh: async () => true });
    expect(d.unreadIds).toHaveBeenCalledWith("m1", "game", null);
    expect(d.rpc).toHaveBeenCalledWith("mark_notifications_read", { p_ids: ["n1"] });
    expect(mockRpc).not.toHaveBeenCalledWith("mark_notices_read_for", expect.objectContaining({ p_match: expect.anything() }));
  });
  it("a booking: mark_notices_read_for p_booking (bookings have no chat)", async () => {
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
