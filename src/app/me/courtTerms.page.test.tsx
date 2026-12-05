// @vitest-environment jsdom
/**
 * The Bookings page reads each court booking's own payment record (as the app, #234 a16c6029):
 * - a fee claim only for a fee_only record with status "paid" and a fee above $0;
 * - a record existing is not proof of payment (pending, failed, refund_due, refunded: no fee claim);
 * - a failed payments read is not "no payment": no payment claim at all ("unknown").
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("next/navigation", () => ({ redirect: (to: string) => { throw new Error(`redirect:${to}`); } }));
vi.mock("@/lib/time", async (orig) => ({ ...(await orig<typeof import("@/lib/time")>()), nowMs: () => Date.parse("2026-12-04T12:00:00Z") }));

const START = "2026-12-05T18:00:00Z";   // 20:00 Beirut; 6 h cutoff → Sat 14:00
const agenda = [{ kind: "booking", id: "b1", start_at: START, end_at: "2026-12-05T19:30:00Z", club_name: "Club", club_slug: "c", timezone: "Asia/Beirut", title: "Court 1", status: "confirmed", role: null }];
let payments: { data: unknown; error: unknown } = { data: [], error: null };
let fee = 1;
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async () => ({ data: agenda, error: null }),
    from: (table: string) => {
      const answer = table === "bookings"
        ? { data: [{ id: "b1", price_usd: 30, fee_usd: fee, clubs: { cancel_cutoff_hours: 6 } }], error: null }
        : payments;
      const q: Record<string, unknown> = {};
      for (const m of ["select", "in", "eq"]) q[m] = () => q;
      q.then = (res: (v: unknown) => unknown) => Promise.resolve(answer).then(res);
      return q;
    },
  }),
}));
import Page from "./page";
afterEach(() => { cleanup(); fee = 1; });

const line = async () => { render(await Page()); return screen.getByText(/club|cancel/i, { selector: "span.text-muted" }).textContent; };

describe("Bookings: money words from the booking's own payment record", () => {
  it("no record: pay at the club", async () => {
    payments = { data: [], error: null };
    expect(await line()).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
  });
  it("a paid fee_only record: the fee is not refunded if you cancel", async () => {
    payments = { data: [{ booking_id: "b1", kind: "fee_only", status: "paid" }], error: null };
    expect(await line()).toBe("Pay $30 at the club · court free to cancel until Sat 14:00 · booking fee not refunded if you cancel");
  });
  it.each(["pending", "failed", "expired", "refund_due", "refunded"])("a fee_only record with status %s: no fee claim", async (status) => {
    payments = { data: [{ booking_id: "b1", kind: "fee_only", status }], error: null };
    expect(await line()).toBe("Pay $30 at the club · court free to cancel until Sat 14:00");
  });
  it("a fee_only record with a $0 fee reads as pay at the club", async () => {
    fee = 0; payments = { data: [{ booking_id: "b1", kind: "fee_only", status: "paid" }], error: null };
    expect(await line()).toBe("Pay $30 at the club · free cancellation until Sat 14:00");
  });
  it("paid in the app (a record without kind, before 0105, or court_and_fee)", async () => {
    payments = { data: [{ booking_id: "b1", status: "paid" }], error: null };
    expect(await line()).toBe("Free cancellation until Sat 14:00");
  });
  it("the payments read fails: not 'no payment'; no payment claim, and the page still shows", async () => {
    payments = { data: null, error: { message: "fetch failed" } };
    expect(await line()).toBe("Court free to cancel until Sat 14:00");
  });
});
