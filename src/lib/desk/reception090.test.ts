import { describe, expect, it } from "vitest";
import { noteErrorText, shortenChoices, shortenErrorText, staffCloseRows } from "./reception090";
import { openProposals, proposalFor } from "../reschedule090";

const b = { start_at: "2026-11-12T08:00:00.000Z", end_at: "2026-11-12T10:00:00.000Z" };
const t = (s: string) => Date.parse(`2026-11-12T${s}:00.000Z`);
describe("WS6 shortenChoices (same rule as the app)", () => {
  it("before the start: every shorter on-grid window inside the booking, at least the minimum", () => {
    const c = shortenChoices(b, 30, 60, t("06:00")).map((x) => `${x.start.slice(11, 16)}-${x.end.slice(11, 16)}`);
    expect(c).toEqual(["08:00-09:00", "08:00-09:30", "08:30-09:30", "08:30-10:00", "09:00-10:00"]);
  });
  it("started: keeps the start, no end in the past", () => {
    expect(shortenChoices(b, 30, 60, t("09:10")).map((x) => x.end.slice(11, 16))).toEqual(["09:30"]);
  });
  it("ended, at the minimum, or a broken grid: nothing", () => {
    expect(shortenChoices(b, 30, 60, t("10:00"))).toEqual([]);
    expect(shortenChoices({ start_at: b.start_at, end_at: "2026-11-12T09:00:00.000Z" }, 30, 60, t("06:00"))).toEqual([]);
    expect(shortenChoices(b, 0, 60, t("06:00"))).toEqual([]);
    expect(shortenChoices(b, 30, 0, t("06:00"))).toEqual([]);
  });
  it("released time is reported on both sides", () => {
    const c = shortenChoices(b, 30, 60, t("06:00")).find((x) => x.start.includes("08:30") && x.end.includes("09:30"))!;
    expect(c.releasedBefore).toEqual(["2026-11-12T08:00:00.000Z", "2026-11-12T08:30:00.000Z"]);
    expect(c.releasedAfter).toEqual(["2026-11-12T09:30:00.000Z", "2026-11-12T10:00:00.000Z"]);
  });
});
describe("WS6 words", () => {
  it("refusals are explained; an unknown failure never says saved or not saved", () => {
    expect(shortenErrorText("P0001: collected_exceeds_new_price")).toMatch(/no automatic refund/);
    expect(shortenErrorText(undefined)).toMatch(/couldn't confirm/);
    expect(shortenErrorText(undefined)).not.toMatch(/not saved/i);
    expect(noteErrorText("too_late_ask_owner")).toMatch(/Ask the owner/);
  });
});
describe("WS6 staff close rows", () => {
  it("bigint columns arrive as text and are read as numbers; null stays null", () => {
    const [r] = staffCloseRows([{ profile_id: "x", name: "Maya", role: "receptionist", current_member: true, cash_cents: "2500", card_cents: "0", voids_cents: "0",
      refunds_cents: "0", refunds_cash_cents: "0", waivers_cents: "0", adjustments_cents: "0", entries: "3", drawers: "1", drawers_open: "0", float_cents: "1000",
      expected_cents: "3500", counted_cents: "3400", difference_cents: "-100", difference_notes: "short" }]);
    expect(r.cash_cents).toBe(2500); expect(r.difference_cents).toBe(-100);
    const [n] = staffCloseRows([{ cash_cents: 0, expected_cents: null, counted_cents: null, difference_cents: null }]);
    expect(n.expected_cents).toBeNull();
    expect(staffCloseRows(null)).toEqual([]);
  });
});
describe("WS6 proposals", () => {
  const row = (id: string, booking: string, status: string, exp: string) => ({ proposal_id: id, booking_id: booking, status, expires_at: exp } as never);
  it("the booking shows its open proposal, else the latest decided", () => {
    const rows = [row("a", "b1", "declined", "2026-11-11T00:00:00Z"), row("b", "b1", "open", "2026-11-13T00:00:00Z"), row("c", "b2", "open", "2026-11-13T00:00:00Z")];
    expect(proposalFor(rows, "b1")?.proposal_id).toBe("b");
    expect(proposalFor([rows[0]], "b1")?.proposal_id).toBe("a");
    expect(proposalFor(rows, "b3")).toBeNull();
  });
  it("the bookings list notice counts only open proposals still in time", () => {
    const rows = [row("a", "b1", "open", "2026-11-12T09:00:00Z"), row("b", "b2", "open", "2026-11-12T12:00:00Z"), row("c", "b3", "expired", "2026-11-12T12:00:00Z")];
    expect(openProposals(rows, Date.parse("2026-11-12T10:00:00Z")).map((r) => r.proposal_id)).toEqual(["b"]);
  });
});
