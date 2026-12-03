// @vitest-environment jsdom
/** Review of #199: a confirmed booking with an outstanding duplicate-charge refund shows BOTH facts (0114). */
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
const ok = (data: unknown) => ({ data, error: null });
vi.mock("@/lib/supabase/server", () => ({
  createClient: async () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (fn: string) => (fn === "my_booking_money" ? money : ok([])),
    from: (table: string) => {
      const answer = table === "bookings" ? ok(booking) : table === "sports" ? ok([{ code: "padel", name_en: "Padel" }])
        : table === "payments" ? ok({ status: "paid", total_usd: 1, kind: "fee_only" }) : ok(null);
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
beforeEach(() => { money = ok([]); });
afterEach(cleanup);

describe("confirmed booking + money owed back", () => {
  it("shows the booking as booked AND the extra payment being refunded", async () => {
    booking = make("confirmed"); money = ok([{ fee_kept_usd: 1, owed_back_usd: 1, refunded_usd: 0 }]);
    await page();
    expect(screen.getByTestId("extra-payment").textContent).toBe("Extra payment — being refunded$1.00");
    expect(screen.getByText(/Your booking is confirmed\. You were charged more than once; \$1\.00 is being refunded to you\./)).toBeTruthy();
    expect(screen.getByText("Booking fee, paid online")).toBeTruthy();
    expect(screen.getByText("Pay at the club")).toBeTruthy();
  });
  it("once refunded: says it was refunded", async () => {
    booking = make("confirmed"); money = ok([{ fee_kept_usd: 1, owed_back_usd: 0, refunded_usd: 1 }]);
    await page();
    expect(screen.getByTestId("extra-payment").textContent).toBe("Extra payment — refunded$1.00");
  });
  it("nothing extra: no line", async () => {
    booking = make("confirmed"); money = ok([{ fee_kept_usd: 1, owed_back_usd: 0, refunded_usd: 0 }]);
    await page();
    expect(screen.queryByTestId("extra-payment")).toBeNull();
  });
  it("before 0114 (function missing): the page loads, no line", async () => {
    booking = make("confirmed"); money = { data: null, error: { code: "PGRST202", message: "Could not find the function public.my_booking_money" } };
    await page();
    expect(screen.queryByTestId("extra-payment")).toBeNull();
  });
  it("a failed read stops the page: an owed refund is never hidden by a lost answer", async () => {
    booking = make("confirmed"); money = { data: null, error: { code: "08006", message: "connection lost" } };
    await expect(page()).rejects.toBeInstanceOf(LoadError);
  });
});
