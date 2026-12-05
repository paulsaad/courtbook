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
import { noticeTarget } from "../lib/activity";
import { LevelSheet } from "../components/LevelSheet";
import { guideFor, GUIDE } from "@shared/levels";

beforeEach(() => { mockRpc.mockReset(); mockFrom.mockReset(); });

// Counts, marking and the inbox on Main's read-state contract (#199): notificationIndicator.test.tsx,
// chatMarkRead.test.tsx and messagesInbox.test.tsx.

it("levels 8 and 10 match the website's text exactly (#284; competition not required)", () => {
  const fs = jest.requireActual("node:fs") as typeof import("node:fs");
  const path = jest.requireActual("node:path") as typeof import("node:path");
  const app = fs.readFileSync(path.join(__dirname, "..", "shared", "levels.ts"), "utf8");
  const web = fs.readFileSync(path.join(__dirname, "..", "..", "src", "lib", "levels.ts"), "utf8");
  expect(app).toBe(web);
  expect(app).toMatch(/whether or not you compete, and keep your level under pressure/);
  expect(app).toMatch(/national-level or professional players, whether or not you compete/);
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
