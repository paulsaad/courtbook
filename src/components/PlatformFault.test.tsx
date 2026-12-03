// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";

const calls: Array<[string, unknown]> = [];
const refresh = vi.fn();
let answer: { data: unknown; error: { message: string } | null } = { data: { cancelled_now: true, refund_owed: true }, error: null };
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({ rpc: async (fn: string, args: unknown) => { calls.push([fn, args]); return answer; } }),
}));
const PlatformFault = (await import("./PlatformFault")).default;
const ID = "3f2a1c9e-7b4d-4e21-9a0b-5c6d7e8f9a01";

function fill(ref: string, note: string) {
  fireEvent.change(screen.getByLabelText("Booking id or link"), { target: { value: ref } });
  fireEvent.change(screen.getByLabelText("Reason"), { target: { value: note } });
}

describe("PlatformFault (admin, 0114)", () => {
  beforeEach(() => { calls.length = 0; refresh.mockClear(); answer = { data: { cancelled_now: true, refund_owed: true }, error: null }; });
  afterEach(cleanup);

  it("asks for a booking and a reason before it can go on; nothing is called", () => {
    render(<PlatformFault />);
    const go = screen.getByRole("button", { name: "Record as our fault…" });
    expect(go).toHaveProperty("disabled", true);
    fill("booking 12", "Our outage");
    expect(screen.getByText("Paste the booking's id or its link.")).toBeTruthy();
    expect(go).toHaveProperty("disabled", true);
    fill(ID, "ab");
    expect(go).toHaveProperty("disabled", true);
    expect(calls).toEqual([]);
  });

  it("confirms first, then records exactly that booking and reason, and says what happened", async () => {
    render(<PlatformFault />);
    fill(`https://staging.matchslot.app/bookings/${ID}`, "  Slot given twice by our error ");
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    expect(calls).toEqual([]);
    expect(screen.getByText(/Continue\?/)).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(calls).toEqual([["admin_platform_fault", { p_booking: ID, p_note: "Slot given twice by our error" }]]);
    expect(screen.getByRole("status").textContent).toMatch(/is cancelled.*owed back/);
    expect(refresh).toHaveBeenCalled();
  });

  it("a refusal is worded and changes nothing; Cancel calls nothing", async () => {
    answer = { data: null, error: { message: "already_decided" } };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
    expect(calls).toEqual([]);
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(screen.getByRole("status").textContent).toMatch(/already recorded/);
    expect(refresh).not.toHaveBeenCalled();
  });

  it("an unknown outcome reloads the page and says to check before retrying", async () => {
    answer = { data: null, error: { message: "Failed to fetch" } };
    render(<PlatformFault />);
    fill(ID, "Our outage");
    fireEvent.click(screen.getByRole("button", { name: "Record as our fault…" }));
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Yes, record it" })); });
    expect(screen.getByRole("status").textContent).toMatch(/couldn't confirm/);
    expect(refresh).toHaveBeenCalled();
  });
});
