import { describe, expect, it } from "vitest";
import { dayProblem, dayText, hhmm, hoursErrorText, sameWeek, timeOptions, weekFromRows, weekPayload } from "./hours";

describe("opening hours helpers (0.9.0, draft 0143)", () => {
  it("formats minutes, 24:00 included", () => {
    expect(hhmm(0)).toBe("00:00"); expect(hhmm(450)).toBe("07:30"); expect(hhmm(1440)).toBe("24:00");
  });
  it("offers every grid time from 00:00 to 24:00", () => {
    const t = timeOptions(30);
    expect(t[0]).toBe(0); expect(t.at(-1)).toBe(1440); expect(t).toHaveLength(49);
    expect(timeOptions(60)).toHaveLength(25);
    expect(timeOptions(0)).toHaveLength(49);   // a broken grid falls back to 30 minutes
  });
  it("builds the week from rows (two periods on Monday, Sunday closed) and back, sorted", () => {
    const w = weekFromRows([{ isodow: 1, open_min: 960, close_min: 1380 }, { isodow: 1, open_min: 420, close_min: 780 }, { isodow: 6, open_min: 540, close_min: 1440 }]);
    expect(dayText(w[1])).toBe("07:00–13:00, 16:00–23:00");
    expect(dayText(w[7])).toBe("Closed");
    expect(weekPayload(w)).toEqual([
      { isodow: 1, open: "07:00", close: "13:00" }, { isodow: 1, open: "16:00", close: "23:00" }, { isodow: 6, open: "09:00", close: "24:00" },
    ]);
    expect(sameWeek(w, weekFromRows([{ isodow: 6, open_min: 540, close_min: 1440 }, { isodow: 1, open_min: 420, close_min: 780 }, { isodow: 1, open_min: 960, close_min: 1380 }]))).toBe(true);
  });
  it("finds a day's problem: closing before opening, overlap; touching periods are fine", () => {
    expect(dayProblem([{ open: 600, close: 600 }])).toMatch(/open before/);
    expect(dayProblem([{ open: 420, close: 780 }, { open: 720, close: 900 }])).toMatch(/overlap/);
    expect(dayProblem([{ open: 420, close: 780 }, { open: 780, close: 900 }])).toBeNull();
    expect(dayProblem([])).toBeNull();
  });
  it("explains the database's refusals in plain words", () => {
    expect(hoursErrorText("hours_overlap")).toMatch(/overlap/);
    expect(hoursErrorText("ERROR: bookings_outside_new_hours")).toMatch(/Check the list again/);
    expect(hoursErrorText("Failed to fetch")).toMatch(/connection/);
  });
});
