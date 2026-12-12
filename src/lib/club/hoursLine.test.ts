import { describe, expect, it } from "vitest";
import { hoursLine } from "./hours";

// WS10 (10 Dec night): the overview header follows the day's own hours (draft 0143), not the club's single pair
describe("overview hours line", () => {
  const pair = { open_time: "07:00", close_time: "23:00" };
  it("an older database (no hours_today): the club's single pair, as before", () => {
    expect(hoursLine(pair)).toBe("open 07:00–23:00");
  });
  it("a closed date: closed today (never the pair)", () => {
    expect(hoursLine({ ...pair, hours_today: [] })).toBe("closed today");
  });
  it("a split day: every interval in order", () => {
    expect(hoursLine({ ...pair, hours_today: [{ open: "07:00", close: "13:00" }, { open: "16:00", close: "23:00" }] }))
      .toBe("open 07:00–13:00, 16:00–23:00");
  });
  it("open until midnight shows 24:00", () => {
    expect(hoursLine({ ...pair, hours_today: [{ open: "08:00", close: "24:00" }] })).toBe("open 08:00–24:00");
  });
});
