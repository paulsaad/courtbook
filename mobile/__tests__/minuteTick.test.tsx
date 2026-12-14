/**
 * WS6 (13 Dec): screens that compute "now" states during render re-render at each minute boundary while open
 * (lib/days.ts useMinuteTick). Before, a reception screen left open kept the states of its last render: useToday only
 * re-renders when the DATE changes, and an unchanged poll answer re-renders nothing.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { AppState, Text } from "react-native";
import { act, render, screen } from "@testing-library/react-native";
import { useMinuteTick, useToday } from "../lib/days";
import { bookingState } from "../lib/desk/states";

let appState: jest.SpyInstance;
const listeners: ((s: string) => void)[] = [];
beforeEach(() => { listeners.length = 0; appState = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => { listeners.splice(listeners.indexOf(cb), 1); } }; }) as never); });
afterEach(() => { appState.mockRestore(); jest.useRealTimers(); });

// a booking 10:00–11:00 Beirut (08:00–09:00 UTC) on 13 Dec, nobody marked arrived yet
const B = { id: "b1", start_at: "2026-12-13T08:00:00Z", end_at: "2026-12-13T09:00:00Z", status: "confirmed" } as never;
function WithTick() { useMinuteTick(); useToday("Asia/Beirut"); return <Text testID="s">{bookingState(B, undefined, Date.now())}</Text>; }
function WithoutTick() { useToday("Asia/Beirut"); return <Text testID="s">{bookingState(B, undefined, Date.now())}</Text>; }

describe("useMinuteTick", () => {
  it("T1 a screen left open moves from 'confirmed' to 'ended' within a minute of the end, without any new data", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-13T08:59:20Z") });
    await render(<WithTick />);
    const before = screen.getByTestId("s").props.children;
    await act(async () => { jest.advanceTimersByTime(60_000); });
    expect([before, screen.getByTestId("s").props.children]).toEqual(["confirmed", "ended"]);
  });
  it("T2 control: without it, the same screen keeps its first state (the defect)", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-13T08:59:20Z") });
    await render(<WithoutTick />);
    const before = screen.getByTestId("s").props.children;
    await act(async () => { jest.advanceTimersByTime(5 * 60_000); });
    expect(screen.getByTestId("s").props.children).toBe(before);
  });
  it("T3 back in the foreground after a long time away: the state is re-read at once", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-13T07:00:00Z") });
    await render(<WithTick />);
    const before = screen.getByTestId("s").props.children;
    jest.setSystemTime(new Date("2026-12-13T09:30:00Z"));
    await act(async () => { listeners.forEach((l) => l("active")); });
    expect([before, screen.getByTestId("s").props.children]).toEqual(["confirmed", "ended"]);
  });
  it("T4 exactly one re-render per minute (no accumulated timers); listeners removed on unmount", async () => {
    jest.useFakeTimers({ now: new Date("2026-12-13T08:59:20Z") });
    let renders = 0;
    function Counting() { useMinuteTick(); renders++; return null; }
    const r = await render(<Counting />);
    const first = renders;
    for (let i = 0; i < 10; i++) await act(async () => { jest.advanceTimersByTime(60_000); });   // one commit per act
    expect(renders - first).toBe(10);
    expect(listeners).toHaveLength(1);
    await r.unmount();
    expect(listeners).toHaveLength(0);
    for (let i = 0; i < 5; i++) await act(async () => { jest.advanceTimersByTime(60_000); });
    expect(renders - first).toBe(10);                     // nothing runs after unmount
  });
});

describe("screens that compute 'now' states during render use it", () => {
  it.each(["app/desk/(ws)/calendar.tsx", "app/desk/(ws)/overview.tsx", "app/desk/booking/[id].tsx", "app/(tabs)/bookings.tsx", "app/booking/[id].tsx"])("%s", (f) => {
    expect(readFileSync(join(__dirname, "..", f), "utf8")).toMatch(/\n {2}useMinuteTick\(\);/);
  });
});
