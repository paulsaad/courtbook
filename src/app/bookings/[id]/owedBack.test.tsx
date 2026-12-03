// @vitest-environment jsdom
/** Review of #199 (ed48ca8): money owed back or refunded is shown whatever the booking's status, per currency; the fee
 *  line follows the payment record only; "refund due" until completed, then "refunded" (0114). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { LoadError } from "@/lib/load";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }),
  notFound: () => { throw new Error("NEXT_NOT_FOUND"); },
  redirect: (to: string) => { throw new Error(`redirect:${to}`); },
}));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ data: null, error: null }) }) }));
let booking: Record<string, unknown> = {};
let money: { data: unknown; error: unknown } = { data: [], error: null };
let payStatus = "paid";
let attempts: { status: string; end_reason: string | null }[] = [];
const ok = (data: unknown) => ({ data, error: null });
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (fn: string) => (fn === "my_booking_money" ? money : ok([])),
    from: (table: string) => {
      const answer = table === "bookings" ? ok(booking) : table === "sports" ? ok([{ code: "padel", name_en: "Padel" }])
        : table === "payments" ? ok({ id: "p1", status: payStatus, total_usd: 1, kind: "fee_only" })
        : table === "payment_attempts" ? ok(attempts) : ok(null);
      const b: Record<string, unknown> = {};
      for (const m of ["select", "eq", "in", "order"]) b[m] = () => b;
      b.single = async () => answer; b.maybeSingle = async () => answer;
      b.then = (res: (v: unknown) => unknown) => Promise.resolve(answer).then(res);
      return b;
    },
  }),
}));
const { default: BookingPage } = await import("./page");
const future = new Date(Date.now() + 3 * 86400_000);
const make = (status: string) => ({
  id: "04692734-bb44-4d88-a171-fe1854f2c332", club_id: "c1", status, price_usd: 30, fee_usd: 1, cancelled_at: null,
  start_at: future.toISOString(), end_at: new Date(future.getTime() + 3600_000).toISOString(),
  clubs: { name: "Demo Club", slug: "demo", timezone: "Asia/Beirut", cancel_cutoff_hours: 6, location_url: null, payment_mode: "fee_online", lat: null, lng: null },
  courts: { name: "Padel 1", sport: "padel" },
});
const page = async () => render(await BookingPage({ params: Promise.resolve({ id: "04692734-bb44-4d88-a171-fe1854f2c332" }), searchParams: Promise.resolve({}) }));
beforeEach(() => { money = ok([]); payStatus = "paid"; attempts = []; });
afterEach(cleanup);
const row = (currency: string, kept: number, owed: number, refunded: number) => ({ currency, kept, owed_back: owed, refunded });
const text = (id: string) => screen.queryByTestId(id)?.textContent ?? null;

describe("confirmed booking with an extra charge owed back", () => {
  it("shows the booking AND the refund due; never 'being refunded'", async () => {
    booking = make("confirmed"); money = ok([row("USD", 1, 1, 0)]);
    await page();
    expect(text("fee-line")).toBe("Booking fee — paid online$1.00");
    expect(text("refunds")).toContain("Refund due to you$1.00");
    expect(screen.getByText("Pay at the club")).toBeTruthy();
    expect(document.body.textContent).not.toMatch(/being refunded|on its way/);
  });
  it("a USD fee and an erroneous LBP charge: the LBP amount in LBP, never added to dollars", async () => {
    booking = make("confirmed"); money = ok([row("LBP", 0, 90000, 0), row("USD", 1, 0, 0)]);
    await page();
    expect(text("refunds")).toContain("Refund due to youLBP 90,000");
    expect(text("refunds")).not.toMatch(/\$90|90,001|\$1\.00/);
  });
  it("refunds completed in two currencies: each 'refunded' in its own currency", async () => {
    booking = make("confirmed"); money = ok([row("LBP", 0, 0, 90000), row("USD", 1, 0, 1)]);
    await page();
    expect(text("refunds")).toContain("Refunded to youLBP 90,000");
    expect(text("refunds")).toContain("Refunded to you$1.00");
    expect(text("refunds")).not.toContain("Refund due");
  });
});

// the review's matrix: cancelled bookings, each payment state, with and without an additional charge
describe.each([
  ["pending", "Booking fee — not confirmed yet"],
  // no attempt at all: nothing was ever sent to the provider, so "not charged" (0109 M1); with attempts: see below
  ["expired", "Booking fee — not charged"],
  ["failed", "Booking fee — not charged"],
  ["paid", "Booking fee — paid online"],
  ["refund_due", "Booking fee — refund due"],
  ["refunded", "Booking fee — refunded"],
])("cancelled booking, payment %s", (status, feeText) => {
  it("the fee line follows the payment record; the court is not 'pay at the club'", async () => {
    booking = make("cancelled"); payStatus = status; money = ok([]);
    await page();
    expect(text("fee-line")).toBe(`${feeText}$1.00`);
    expect(screen.queryByText("Pay at the club")).toBeNull();
    if (status !== "paid") expect(text("fee-line")).not.toMatch(/paid online/);
  });
  it("an additional charge owed back stays visible after the cancellation", async () => {
    booking = make("cancelled"); payStatus = status; money = ok([row("USD", status === "paid" ? 1 : 0, 1, 0)]);
    await page();
    expect(text("refunds")).toContain("Refund due to you$1.00");
  });
  it("a completed refund of an additional charge stays visible after the cancellation", async () => {
    booking = make("cancelled"); payStatus = status; money = ok([row("USD", 0, 0, 1)]);
    await page();
    expect(text("refunds")).toContain("Refunded to you$1.00");
  });
});

// review of bfdb39d: an expired or failed payment is "not charged" only with the attempts' evidence (0109 M1)
describe.each(["failed", "expired"])("cancelled booking, payment %s", (status) => {
  it("every attempt refused or expired by the provider: 'not charged'", async () => {
    booking = make("cancelled"); payStatus = status; attempts = [{ status: "failed", end_reason: "provider_failed" }, { status: "expired", end_reason: "provider_expired" }];
    await page();
    expect(text("fee-line")).toBe("Booking fee — not charged$1.00");
    expect(text("fee-note")).toBeNull();
  });
  it("CourtBook's own timeout: 'not confirmed', with the refund promise; never 'not charged'", async () => {
    booking = make("cancelled"); payStatus = status; attempts = [{ status: "expired", end_reason: "unknown_timeout" }];
    await page();
    expect(text("fee-line")).toBe("Booking fee — not confirmed$1.00");
    expect(text("fee-note")).toBe("If you were charged, the fee will be refunded.");
  });
  it("evidence of no charge but money owed back: 'not confirmed'", async () => {
    booking = make("cancelled"); payStatus = status; attempts = [{ status: "failed", end_reason: "provider_failed" }]; money = ok([row("USD", 0, 1, 0)]);
    await page();
    expect(text("fee-line")).toBe("Booking fee — not confirmed$1.00");
  });
});

describe("reading the money", () => {
  it("nothing owed or refunded: no refund lines", async () => {
    booking = make("confirmed"); money = ok([row("USD", 1, 0, 0)]);
    await page();
    expect(text("refunds")).toBeNull();
  });
  it("before 0114 (function missing): the page loads, no refund lines", async () => {
    booking = make("cancelled"); money = { data: null, error: { code: "PGRST202", message: "Could not find the function public.my_booking_money" } };
    await page();
    expect(text("refunds")).toBeNull();
  });
  it("a failed read stops the page: an owed refund is never hidden by a lost answer", async () => {
    booking = make("cancelled"); money = { data: null, error: { code: "08006", message: "connection lost" } };
    await expect(page()).rejects.toBeInstanceOf(LoadError);
  });
});
