/** WS3 (pilot campaign): the dashboard's operational lines are the server's answers, never invented. */
import { arrivals, drawerLines, outsideAhead } from "../lib/desk/dayStatus";
import type { DeskBooking } from "../lib/desk/types";

const T = Date.parse("2026-12-14T15:00:00Z");
const B = (id: string, startMin: number, durMin: number, status = "confirmed"): DeskBooking =>
  ({ id, court_id: "k1", start_at: new Date(T + startMin * 60_000).toISOString(), end_at: new Date(T + (startMin + durMin) * 60_000).toISOString(), status, guest_name: id, player_id: null } as unknown as DeskBooking);

describe("arrivals in the next hour", () => {
  const list = [B("later", 90, 60), B("soon", 20, 60), B("now", -10, 60), B("ended", -120, 60), B("cxl", 10, 60, "cancelled"), B("ns", 5, 60, "no_show"), B("hold", 15, 60, "pending")];
  it("started-and-running plus those starting within 60 min, soonest first; cancelled, ended, holds and later ones left out", () => {
    expect(arrivals(list, [], T).map((a) => a.booking.id)).toEqual(["now", "ns", "soon"]);
  });
  it("marks decide arrived / no-show / waiting", () => {
    const a = arrivals(list, [{ booking_id: "now", arrived_at: "x", no_show_at: null, no_show_undo_until: null }], T);
    expect(a.map((x) => x.state)).toEqual(["arrived", "no_show", "waiting"]);
  });
  it("marks not read: 'unknown', never 'waiting' (a missing read is not a fact)", () => {
    expect(arrivals(list, null, T).every((a) => a.state === "unknown")).toBe(true);
  });
});

describe("outside the current hours", () => {
  it("only bookings still ahead, not cancelled", () => {
    const r = (id: string, endMin: number, status = "confirmed") => ({ booking_id: id, court_name: "1", start_at: new Date(T + (endMin - 60) * 60_000).toISOString(), end_at: new Date(T + endMin * 60_000).toISOString(), status, name: null, verdict: "outside" });
    expect(outsideAhead([r("past", -1), r("ahead", 30), r("cx", 30, "cancelled")], T).map((x) => x.booking_id)).toEqual(["ahead"]);
  });
});

describe("drawers", () => {
  const row = (name: string | null, open: number, diff: number | null, current = true) => ({ profile_id: name, name, role: "receptionist", current_member: current, cash_cents: 0, card_cents: 0, voids_cents: 0,
    refunds_cents: 0, refunds_cash_cents: 0, waivers_cents: 0, adjustments_cents: 0, entries: 1, drawers: 1, drawers_open: open, float_cents: 0, expected_cents: null, counted_cents: null, difference_cents: diff, difference_notes: null });
  it("open drawers first, then counted differences; balanced closed drawers are not listed; figures are the server's", () => {
    const l = drawerLines([row("Rania", 0, 0), row("Sami", 0, -500), row("Lea", 1, null), row(null, 0, 200, false)]);
    expect(l.map((x) => [x.name, x.open, x.difference])).toEqual([["Lea", 1, null], ["Former staff", 0, 200], ["Sami", 0, -500]]);
    expect(new Set(l.map((x) => x.id)).size).toBe(l.length);
  });
});
