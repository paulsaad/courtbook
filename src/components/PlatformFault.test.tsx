// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const calls: Array<[string, unknown]> = [];
const refresh = vi.fn();
const ID = "3f2a1c9e-7b4d-4e21-9a0b-5c6d7e8f9a01";
const ID2 = "9b8c7d6e-5f4a-4b3c-8d2e-1f0a9b8c7d6e";
const ROW = {
  id: ID, status: "confirmed", start_at: "2026-12-10T16:00:00Z", end_at: "2026-12-10T17:30:00Z", fee_usd: 1,
  clubs: { name: "Batroun Padel", timezone: "Asia/Beirut" }, courts: { name: "Court 2" },
  payments: [{ kind: "fee_only", status: "paid", fee_charges: [{ amount: 1, currency: "USD", disposition: "kept" }] }],
};
let row: unknown = ROW;
let readError: { message: string } | null = null;
// When set, reads wait on this gate and answer with the row for the id they were asked about (stale-answer tests).
let gate: Promise<void> | null = null;
const rows: Record<string, unknown> = {};
let answer: { data: unknown; error: { message: string } | null } = { data: { cancelled_now: true, refund_owed: true }, error: null };
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    rpc: async (fn: string, args: unknown) => {
      // M1 (0125): the booking is read through admin_booking_summary, recorded as a read with the id asked
      if (fn === "admin_booking_summary") {
        const asked = (args as { p_booking: string }).p_booking;
        calls.push(["read:admin_booking_summary", args]); calls.push(["eq:id", asked]);
        if (gate) { await gate; return { data: rows[asked] ?? null, error: null }; }
        return { data: readError ? null : row, error: readError };
      }
      calls.push([fn, args]); return answer;
    },
    from: (t: string) => {
      const b: Record<string, unknown> = {};
      b.select = (cols: string) => { calls.push([`read:${t}`, cols]); return b; };
      let asked: unknown;
      b.eq = (c: string, v: unknown) => { calls.push([`eq:${c}`, v]); asked = v; return b; };
      b.maybeSingle = async () => {
        if (gate) { await gate; return { data: rows[asked as string] ?? null, error: null }; }
        return { data: readError ? null : row, error: readError };
      };
      return b;
    },
  }),
}));
const PlatformFault = (await import("./PlatformFault")).default;

function fill(ref: string, note: string) {
  fireEvent.change(screen.getByLabelText("Booking id or link"), { target: { value: ref } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: note } });
}
const rpcCalls = () => calls.filter(([f]) => !f.startsWith("read:") && !f.startsWith("eq:"));
async function checkBooking() { await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Check booking" })); }); }

describe("PlatformFault (admin, 0114)", () => {
  beforeEach(() => {
    calls.length = 0; refresh.mockClear(); row = ROW; readError = null; gate = null;
    answer = { data: { cancelled_now: true, refund_owed: true }, error: null };
  });
  afterEach(cleanup);

  it("nothing can be recorded before the booking is checked; a bad reference is refused", () => {
    render(<PlatformFault />);
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
    fill(`https://evil.example/bookings/${ID}`, "Our outage");
    expect(screen.getByText(/on a MatchSlot address/)).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Check booking" })).toBeNull();
    fill(ID, "Our outage");
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
    expect(calls).toEqual([]);
  });

  it("reads the booking named by the link's PATH only, and shows club, court, time, status and fee", async () => {
    render(<PlatformFault />);
    fill(`https://staging.matchslot.app/bookings/${ID}?ref=${ID2}`, "Slot given twice by our error");
    await checkBooking();
    expect(calls).toContainEqual(["eq:id", ID]);
    const s = screen.getByTestId("fault-summary").textContent ?? "";
    expect(s).toContain("Batroun Padel");
    expect(s).toContain("Court 2");
    expect(s).toContain("Thu 10 Dec 2026, 18:00–19:30");
    expect(s).toContain("Confirmed");
    expect(s).toContain("1.00 USD kept");
    expect(s).toContain(ID);
    expect(rpcCalls()).toEqual([]);
  });

  it("confirms with the summary, then records exactly that booking and reason", async () => {
    render(<PlatformFault />);
    fill(ID, "  Slot given twice by our error ");
    await checkBooking();
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    expect(screen.getAllByTestId("fault-summary").length).toBeGreaterThan(0);
    expect(screen.getByText(/will be cancelled now/)).toBeTruthy();
    expect(rpcCalls()).toEqual([]);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(rpcCalls()).toEqual([["admin_platform_fault", { p_booking: ID, p_note: "Slot given twice by our error" }]]);
    expect(screen.getByRole("status").textContent).toMatch(/is cancelled.*owed back/);
    expect(refresh).toHaveBeenCalled();
  });

  it("changing the reference drops the checked booking: nothing is recorded against an unchecked one", async () => {
    render(<PlatformFault />);
    fill(ID, "Our outage");
    await checkBooking();
    fireEvent.change(screen.getByLabelText("Booking id or link"), { target: { value: ID2 } });
    expect(screen.queryByTestId("fault-summary")).toBeNull();
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
  });

  it("the reference cannot be edited while its check is pending", async () => {
    let open!: () => void; gate = new Promise((r) => { open = r; }); rows[ID] = ROW;
    render(<PlatformFault />);
    fill(ID, "Our outage");
    fireEvent.click(screen.getByRole("button", { name: "Check booking" }));
    expect(screen.getByRole("button", { name: "Checking…" })).toHaveProperty("disabled", true);
    expect(screen.getByLabelText("Booking id or link")).toHaveProperty("disabled", true);
    await act(async () => { open(); await gate; });
    expect(screen.getByLabelText("Booking id or link")).toHaveProperty("disabled", false);
    expect(screen.getByTestId("fault-summary").textContent).toContain(ID);
  });

  it("an answer for a reference edited meanwhile is dropped: the new reference can be checked and only it is recorded", async () => {
    let open!: () => void; gate = new Promise((r) => { open = r; });
    rows[ID] = ROW; rows[ID2] = { ...ROW, id: ID2, courts: { name: "Court 5" } };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    fireEvent.click(screen.getByRole("button", { name: "Check booking" }));
    // An edit that still lands (pasted, or a field enabled by assistive tech) while the first read is in flight.
    fireEvent.change(screen.getByLabelText("Booking id or link"), { target: { value: ID2 } });
    await act(async () => { open(); await gate; });
    expect(screen.queryByTestId("fault-summary")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
    await checkBooking(); // the Check button is back for the new reference
    expect(screen.getByTestId("fault-summary").textContent).toContain("Court 5");
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(rpcCalls()).toEqual([["admin_platform_fault", { p_booking: ID2, p_note: "Our outage" }]]);
  });

  it("a read that answers with a different booking than asked is refused", async () => {
    gate = Promise.resolve(); rows[ID] = { ...ROW, id: ID2 };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    await checkBooking();
    expect(screen.queryByTestId("fault-summary")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't load this booking/);
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
  });

  it("a booking that is not confirmed or cancelled cannot be recorded; a failed read changes nothing", async () => {
    row = { ...ROW, status: "pending" };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    await checkBooking();
    expect(screen.getByText(/Only a confirmed or cancelled booking/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Record as our fault…" })).toHaveProperty("disabled", true);
    cleanup(); readError = { message: "connection lost" };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    await checkBooking();
    expect(screen.getByRole("status").textContent).toMatch(/Couldn't load this booking/);
    expect(rpcCalls()).toEqual([]);
  });

  it("a refusal is worded and changes nothing; an unknown outcome reloads and says to check first", async () => {
    answer = { data: null, error: { message: "already_decided" } };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    await checkBooking();
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(screen.getByRole("status").textContent).toMatch(/already recorded/);
    expect(refresh).not.toHaveBeenCalled();
    answer = { data: null, error: { message: "Failed to fetch" } };
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(screen.getByRole("status").textContent).toMatch(/couldn't confirm/);
    expect(refresh).toHaveBeenCalled();
  });
});
