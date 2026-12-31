// @vitest-environment jsdom
/**
 * 0130 price acceptance (P0, 7 Dec): the Courts sheet shows the authoritative quote and Reserve sends that same quote.
 * If the price changed, nothing is booked: the new price is shown with a notice and only a new tap (the player
 * accepting it) sends the new quote, with the same token. Defect it closes: shown $21, booked at $41, told afterwards.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { testQuote } from "@/test/quote";

const nav = { push: vi.fn(), replace: vi.fn(), refresh: vi.fn() };
let price = 20;
let changeOnReserve: number | null = null;   // the database's price when the reservation runs
const sent: Record<string, unknown>[] = [];
const hours = (a: Record<string, unknown>) => (Date.parse(String(a.p_end)) - Date.parse(String(a.p_start))) / 3600_000;
vi.mock("next/navigation", () => ({ useRouter: () => nav }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: async () => ({ data: { user: { id: "u1" } } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (fn === "booking_quote") return { data: testQuote(args, "simulated", price * hours(args)), error: null };
      if (fn === "reserve_quoted") {
        sent.push(args);
        if (changeOnReserve !== null) { price = changeOnReserve; changeOnReserve = null; }
        const now = testQuote(args, "simulated", price * hours(args));
        if ((args.p_quote as { total: number }).total !== now.total) return { data: { result: "price_changed", quote: now }, error: null };
        return { data: { result: "held", booking_id: "b1", payment_id: "p1", status: "pending", quote: now }, error: null };
      }
      return { data: null, error: null };
    },
    from: () => { const b: Record<string, unknown> = {}; for (const m of ["select", "eq"]) b[m] = () => b; b.maybeSingle = async () => ({ data: { name: "Rana", phone: "+96170123456" }, error: null }); return b; },
  }),
}));
import BookSheet from "./BookSheet";

const club = { id: "c1", name: "Test Club", slug: "test", slot_minutes: 30, min_minutes: 60, max_minutes: 120, service_fee_usd: 1, hold_minutes: 10, cancel_cutoff_hours: 6, timezone: "Asia/Beirut" };
const show = () => render(<BookSheet club={club} date="2026-12-01" at="2026-12-01T08:00:00.000Z" courts={[{ id: "k1", name: "Court 1", free: 120 }]} initialCourtId="k1" initialMinutes={60} signedIn onClose={() => {}} />);
const button = () => screen.getByRole("button", { name: /reserve/i }) as HTMLButtonElement;
beforeEach(() => { price = 20; changeOnReserve = null; sent.length = 0; nav.push.mockReset(); nav.refresh.mockReset(); });
afterEach(cleanup);

describe("Courts sheet: price acceptance (0130)", () => {
  it("unchanged: the quote shown ($21) is the quote sent, and the hold is made", async () => {
    show();
    await waitFor(() => expect(button().textContent).toBe("Reserve and pay $21.00"));
    fireEvent.click(button());
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/pay/b1"));
    expect(sent).toHaveLength(1);
    expect(sent[0].p_quote).toMatchObject({ court_id: "k1", court_price: 20, platform_fee: 1, total: 21, payment_mode: "simulated" });
  });

  it("changed: nothing booked, the new price and a notice are shown; a second tap accepts it with the same token", async () => {
    show();
    await waitFor(() => expect(button().textContent).toBe("Reserve and pay $21.00"));
    changeOnReserve = 40;
    fireEvent.click(button());
    const notice = await screen.findByRole("alert");
    expect(notice.textContent).toBe("The price changed to $41.00 (it was $21.00). Nothing was booked. Check the new price and tap Reserve to accept it.");
    expect(nav.push).not.toHaveBeenCalled();
    expect(document.body.textContent).toContain("$41.00");
    expect(button().textContent).toBe("Accept the new price and reserve");
    fireEvent.click(button());
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith("/pay/b1"));
    expect(sent).toHaveLength(2);
    expect(sent[1].p_quote).toMatchObject({ total: 41 });
    expect(sent[1].p_token).toBe(sent[0].p_token);
  });

  it("the notice belongs to its selection: another length clears it and gets its own quote", async () => {
    show();
    await waitFor(() => expect(button().textContent).toBe("Reserve and pay $21.00"));
    changeOnReserve = 40;
    fireEvent.click(button());
    await screen.findByRole("alert");
    fireEvent.click(screen.getByRole("button", { name: "1 h 30" }));
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    await waitFor(() => expect(button().textContent).toBe("Reserve and pay $61.00"));
  });
});
