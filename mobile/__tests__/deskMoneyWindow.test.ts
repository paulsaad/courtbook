/** D-M1 (Paul, 11 Dec; Main #435): managers read the last 93 club days of money; owners any range. */
import { moneyWindow, MANAGER_MONEY_DAYS } from "../lib/desk/moneyWindow";

const today = "2026-12-11";
describe("manager money window: last 93 club days, today included", () => {
  it("93 days: 2026-09-10 … 2026-12-11", () => {
    expect(MANAGER_MONEY_DAYS).toBe(93);
    expect(moneyWindow("manager", "2026-01-01", today, today)).toEqual({ from: "2026-09-10", to: today, any: true });
  });
  it("this week and last month stay as chosen (inside the window)", () => {
    expect(moneyWindow("manager", "2026-12-07", "2026-12-13", today)).toEqual({ from: "2026-12-07", to: today, any: true });
    expect(moneyWindow("manager", "2026-11-01", "2026-11-30", today)).toEqual({ from: "2026-11-01", to: "2026-11-30", any: true });
  });
  it("the 94th day back is outside; a range entirely before the window asks nothing", () => {
    expect(moneyWindow("manager", "2026-09-09", "2026-09-09", today).any).toBe(false);
    expect(moneyWindow("manager", "2026-09-10", "2026-09-10", today)).toEqual({ from: "2026-09-10", to: "2026-09-10", any: true });
  });
  it("receptionist: the same clamp (the reports screen is not offered to them; the server refuses anyway)", () => {
    expect(moneyWindow("receptionist", "2026-12-01", today, today).from).toBe("2026-12-01");
  });
  it("owner: any range, unchanged", () => {
    expect(moneyWindow("owner", "2025-01-01", "2025-03-31", today)).toEqual({ from: "2025-01-01", to: "2025-03-31", any: true });
  });
  it("across a year end and a DST change, club days are calendar days", () => {
    expect(moneyWindow("manager", "2026-01-01", "2027-01-05", "2027-01-05").from).toBe("2026-10-05");
    expect(moneyWindow("manager", "2025-06-01", "2026-04-01", "2026-04-01").from).toBe("2025-12-30");
  });
});
