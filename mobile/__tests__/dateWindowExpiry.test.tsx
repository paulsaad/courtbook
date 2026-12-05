/**
 * Booking dates (overnight review, 5 Dec): the club screen's date strip moves on when the day changes while the app is
 * open or in the background, and a selected date that has left the window goes back to today. The server refuses such
 * a booking anyway (slot_in_past, beyond_booking_window); this keeps the screen from offering it.
 */
import { act, renderHook } from "@testing-library/react-native";
import { AppState } from "react-native";
import { bookingDays, dateLeftWindow, useToday } from "../lib/days";

const days = bookingDays("Asia/Beirut", 15);

it("a date still in the strip stays", () => {
  expect(dateLeftWindow(days[0].key, days, true)).toBe(false);
  expect(dateLeftWindow(days[14].key, days, false)).toBe(false);
});

it("a past date (yesterday, an old link) leaves the window, known or not", () => {
  expect(dateLeftWindow("2020-01-01", days, false)).toBe(true);
  expect(dateLeftWindow("2020-01-01", days, true)).toBe(true);
});

it("a date after the end: kept while the club's window is unknown (14-day default), dropped once it is known", () => {
  expect(dateLeftWindow("2099-01-01", days, false)).toBe(false);
  expect(dateLeftWindow("2099-01-01", days, true)).toBe(true);
});

it("useToday reads the date again when the app returns to the foreground", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-05T21:30:00Z") }); // 23:30 in Beirut
  const listeners: ((s: string) => void)[] = [];
  const spy = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never);
  const { result } = await renderHook(() => useToday("Asia/Beirut"));
  expect(result.current).toBe("2026-12-05");
  jest.setSystemTime(new Date("2026-12-06T06:00:00Z"));          // next morning, app was in the background
  await act(async () => { listeners.forEach((l) => l("active")); });
  expect(result.current).toBe("2026-12-06");
  spy.mockRestore(); jest.useRealTimers();
});

it("useToday moves on at midnight while the screen stays open, with no return to the foreground (#241)", async () => {
  jest.useFakeTimers({ now: new Date("2026-12-05T21:59:30Z") }); // 23:59:30 in Beirut
  const spy = jest.spyOn(AppState, "addEventListener").mockImplementation((() => ({ remove: () => {} })) as never);
  const setI = jest.spyOn(global, "setInterval");
  const clearI = jest.spyOn(global, "clearInterval");
  const { result, unmount } = await renderHook(() => useToday("Asia/Beirut"));
  expect(result.current).toBe("2026-12-05");
  const minute = setI.mock.results.find((_r, i) => setI.mock.calls[i][1] === 60_000)?.value;
  expect(minute).toBeDefined();
  await act(async () => { jest.advanceTimersByTime(60_000); }); // 00:00:30, app never left the foreground
  expect(result.current).toBe("2026-12-06");
  await act(async () => { await unmount(); });
  expect(clearI).toHaveBeenCalledWith(minute); // the minute timer is cleared with the screen
  setI.mockRestore(); clearI.mockRestore(); spy.mockRestore(); jest.useRealTimers();
});
