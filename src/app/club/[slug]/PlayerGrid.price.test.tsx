// @vitest-environment jsdom
/** 0130 price acceptance (P0, 7 Dec) on the club page: same rule as the Courts sheet (BookSheet.price.test.tsx). */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { formatInTimeZone } from "date-fns-tz";
import { testQuote } from "@/test/quote";

const nav = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let price = 20;
let changeOnReserve: number | null = null;
const sent: Record<string, unknown>[] = [];
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "me" } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "booking_quote") return { data: testQuote(args, "at_desk", price), error: null };
      if (fn === "reserve_quoted") {
        sent.push(args);
        if (changeOnReserve !== null) { price = changeOnReserve; changeOnReserve = null; }
        const now = testQuote(args, "at_desk", price);
        if ((args.p_quote as { total: number }).total !== now.total) return { data: { result: "price_changed", quote: now }, error: null };
        return { data: { result: "booked", booking_id: "b1", payment_id: null, status: "confirmed", quote: now }, error: null };
      }
      return { data: null, error: null };
    },
    from: () => { const b: Record<string, unknown> = {}; for (const m of ["select", "eq", "in", "gte", "lt", "gt", "order", "or", "not"]) b[m] = () => b; b.maybeSingle = async () => ({ data: { name: "Rana", phone: "+96170123456" }, error: null }); b.then = (r: (v: unknown) => unknown) => Promise.resolve({ data: [], error: null }).then(r); return b; },
  }),
}));
import PlayerGrid from "./PlayerGrid";

const TZ = "Asia/Beirut";
const tomorrow = formatInTimeZone(new Date(Date.now() + 24 * 3600_000), TZ, "yyyy-MM-dd");
const club = {
  id: "c1", name: "Test Club", slug: "test", active: true, timezone: TZ, open_time: "08:00", close_time: "23:00",
  slot_minutes: 30, min_booking_minutes: 60, max_booking_minutes: 180, cancel_cutoff_hours: 6, hold_minutes: 10,
  booking_window_days: 14, service_fee_usd: 0, location_url: null, payment_mode: "at_desk", is_demo: false,
} as never;
const COURTS = [{ id: "k1", club_id: "c1", name: "Court 1", sport: "padel", active: true, sort: 1 }] as never;
Element.prototype.scrollIntoView = function () {};
beforeEach(() => { price = 20; changeOnReserve = null; sent.length = 0; nav.push.mockReset(); nav.refresh.mockReset(); });
afterEach(cleanup);

async function open() {
  render(<PlayerGrid signedIn club={club} courts={COURTS} occ={[]} occError={false} date={tomorrow} hold={null}
    preselect={{ date: tomorrow, time: "10:00", courtId: "k1", minutes: 60 }} sportNames={{ padel: "Padel" }} />);
  const dialog = screen.getByRole("dialog");
  await waitFor(() => expect(within(dialog).getByText("$20.00", { exact: false })).toBeTruthy());
  return dialog;
}
const reserveIn = (d: HTMLElement) => within(d).getAllByRole("button").find((b) => /reserve/i.test(b.textContent ?? "")) as HTMLButtonElement;

describe("club page: price acceptance (0130)", () => {
  it("changed: nothing booked; the new price is shown; a second tap accepts it with the same token", async () => {
    const d = await open();
    changeOnReserve = 25;
    fireEvent.click(reserveIn(d));
    const notice = await within(d).findByRole("alert");
    expect(notice.textContent).toBe("The price changed to $25.00 (it was $20.00). Nothing was booked. Check the new price and tap Reserve to accept it.");
    expect(nav.push).not.toHaveBeenCalled();
    expect(d.textContent).toContain("$25.00");
    expect(reserveIn(d).textContent).toBe("Accept the new price and reserve");
    fireEvent.click(reserveIn(d));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/bookings/b1?new=1"));
    expect(sent.map((s) => (s.p_quote as { total: number }).total)).toEqual([20, 25]);
    expect(sent[1].p_token).toBe(sent[0].p_token);
  });
  it("unchanged: booked at the quote shown", async () => {
    const d = await open();
    fireEvent.click(reserveIn(d));
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/bookings/b1?new=1"));
    expect(sent).toHaveLength(1);
    expect(sent[0].p_quote).toMatchObject({ court_id: "k1", total: 20, payment_mode: "at_desk" });
  });
});
