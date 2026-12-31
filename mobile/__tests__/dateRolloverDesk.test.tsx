/**
 * Date rollover in the club workspace (0.9.0, 12 Dec): every desk screen reads today through useToday (midnight while
 * open, the return to the foreground); screens with a selected day use useFollowingDay. The rule is tested here once;
 * the guard below keeps every screen on it.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { AppState } from "react-native";
import { act, renderHook } from "@testing-library/react-native";
import { useFollowingDay } from "../lib/days";

let appState: jest.SpyInstance;
const listeners: ((s: string) => void)[] = [];
beforeEach(() => { listeners.length = 0; appState = jest.spyOn(AppState, "addEventListener").mockImplementation(((_e: string, cb: (s: string) => void) => { listeners.push(cb); return { remove: () => {} }; }) as never); });
afterEach(() => { appState.mockRestore(); jest.useRealTimers(); });
const minute = async () => { await act(async () => { jest.advanceTimersByTime(60_000); }); };
const at = (iso: string) => jest.useFakeTimers({ now: new Date(iso) });

describe("useFollowingDay", () => {
  it("F1 a selection on today follows midnight (screen open)", async () => {
    at("2026-12-11T21:59:30Z");
    const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", null, true));
    expect(result.current[0]).toBe("2026-12-11");
    await minute();
    expect([result.current[0], result.current[2]]).toEqual(["2026-12-12", "2026-12-12"]);
  });
  it("F2 a chosen future day stays; a chosen past day stays where past days are allowed (calendar, staff closures)", async () => {
    at("2026-12-11T21:59:30Z");
    const fut = await renderHook(() => useFollowingDay("Asia/Beirut", null, true));
    await act(async () => { fut.result.current[1]("2026-12-14"); });
    const past = await renderHook(() => useFollowingDay("Asia/Beirut", null, true));
    await act(async () => { past.result.current[1]("2026-12-09"); });
    await minute();
    expect(fut.result.current[0]).toBe("2026-12-14");
    expect(past.result.current[0]).toBe("2026-12-09");
  });
  it("F3 where past days are not offered (walk-in, closures): a day that has become past moves to today", async () => {
    at("2026-12-11T21:59:30Z");
    const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", "2026-12-11", false));
    await minute();
    expect(result.current[0]).toBe("2026-12-12");
  });
  it("F4 a walk-in opened from a link for a later day keeps that day", async () => {
    at("2026-12-11T21:59:30Z");
    const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", "2026-12-13", false));
    await minute();
    expect(result.current[0]).toBe("2026-12-13");
  });
  it("F5 overnight in the background: on return to the foreground, at once", async () => {
    at("2026-12-11T20:00:00Z");
    const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", null, false));
    jest.setSystemTime(new Date("2026-12-12T06:00:00Z"));
    await act(async () => { listeners.forEach((l) => l("active")); });
    expect(result.current[0]).toBe("2026-12-12");
  });
  it("F6 Beirut summer time ends (25 Oct 2026): the 23:00 hour repeated on the 24th does not move the day early", async () => {
    at("2026-10-24T20:59:30Z");
    const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", null, false));
    await minute();
    expect(result.current[0]).toBe("2026-10-24");
    jest.setSystemTime(new Date("2026-10-24T21:59:30Z"));
    await minute();
    expect(result.current[0]).toBe("2026-10-25");
  });
  it.each(["America/Los_Angeles", "Pacific/Kiritimati"])("F7 the phone set to %s: the club's day decides", async (tz) => {
    const old = process.env.TZ; process.env.TZ = tz;
    try {
      at("2026-12-11T21:59:30Z");
      const { result } = await renderHook(() => useFollowingDay("Asia/Beirut", null, false));
      expect(result.current[0]).toBe("2026-12-11");
      await minute();
      expect(result.current[0]).toBe("2026-12-12");
    } finally { process.env.TZ = old; }
  });
});

describe("no screen reads today only once", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const n of readdirSync(d)) { const p = join(d, n); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx?$/.test(n)) files.push(p); } };
  walk(join(__dirname, "../app"));
  it("no `const today = dayKey(new Date(), …)` or `todayIn(` read during render in a screen", () => {
    const bad = files.filter((f) => /const today = (dayKey\(new Date\(\)|todayIn\()/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it("no date strip memoised once (bookingDays inside useMemo without today in its dependencies)", () => {
    const bad = files.filter((f) => /useMemo\(\(\) => [^\n]*bookingDays\([^\n]*\), \[(?![^\]]*today)[^\]]*\]\)/.test(readFileSync(f, "utf8")));
    expect(bad).toEqual([]);
  });
  it.each([["app/desk/(ws)/calendar.tsx", "useFollowingDay(tz, null, true)"], ["app/desk/close.tsx", "useFollowingDay(tz, null, false)"], ["app/desk/staff-close.tsx", "useFollowingDay(tz, null, true)"],
    ["app/desk/walk-in.tsx", "useFollowingDay(tz, params.start"], ["app/desk/(ws)/overview.tsx", "useToday(tz)"], ["app/desk/(ws)/find.tsx", "useToday(tz)"],
    ["app/desk/money.tsx", "useToday(tz)"], ["app/desk/hours.tsx", "useToday(tz)"], ["app/desk/reports.tsx", "useToday(tz)"]])("%s uses %s", (f, call) => {
    expect(readFileSync(join(__dirname, "..", f), "utf8")).toContain(call);
  });
});
