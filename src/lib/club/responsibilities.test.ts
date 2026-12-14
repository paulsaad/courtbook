import { describe, expect, it } from "vitest";
import { RESPONSIBILITIES } from "./responsibilities";

/** WS6 (14 Dec): the rows that the database suites prove (closure_permissions_ws7.sh C1–C14, access_matrix.sh). If the
 *  database rule changes, these and the suites change together. */
const row = (s: string) => RESPONSIBILITIES.find((r) => r.what.startsWith(s))!;
describe("Team: what each responsibility may do", () => {
  it("reception closes and reopens one court; weekly closures are manager and owner", () => {
    expect([row("Close one court").reception, row("Reopen a closed court").reception, row("Weekly closures").reception]).toEqual(["yes", "yes", "no"]);
    expect([row("Weekly closures").manager, row("Weekly closures").owner]).toEqual(["yes", "yes"]);
  });
  it("hours, courts and prices are manager and owner; owner-only money entries; owner-only roles", () => {
    expect(row("Opening hours").reception).toBe("no");
    expect(row("Courts and prices").reception).toBe("no");
    expect([row("Refunds handed back").manager, row("Refunds handed back").owner]).toEqual(["no", "yes"]);
    expect([row("Invite managers").manager, row("Invite managers").owner]).toEqual(["no", "yes"]);
  });
  it("every row names its database rule; no row says 'closures' without saying which kind", () => {
    for (const r of RESPONSIBILITIES) expect(r.rule.length).toBeGreaterThan(10);
    expect(RESPONSIBILITIES.some((r) => /hours, prices, closures/.test(r.what))).toBe(false);
  });
});
