// @vitest-environment jsdom
// 0151 (16 Dec): MatchSlot hands a club over when its only owner deletes their account.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const rpc = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
import HandoversPanel from "./HandoversPanel";
afterEach(() => { cleanup(); rpc.mockReset(); });
const row = { id: "h1", club_id: "c1", club: "Beta Courts", from_profile: "p1", status: "pending", created_at: "2026-12-16T10:00:00Z" };

describe("club hand-overs", () => {
  it("nothing waiting: nothing shown; a failed read is said, never hidden", () => {
    const { container } = render(<HandoversPanel rows={[]} />);
    expect(container.textContent).toBe("");
    cleanup();
    render(<HandoversPanel rows={[]} failed />);
    expect(screen.getByRole("alert").textContent).toMatch(/Couldn.t load the club hand-overs/);
  });
  it("hand over needs a 10-character reason and a found, eligible owner; it sends that owner", async () => {
    rpc.mockImplementation(async (fn: string) => fn === "admin_account_by_email"
      ? { data: { id: "o1", name: "New Owner", problem: null, closing: false }, error: null } : { data: { status: "new_owner" }, error: null });
    render(<HandoversPanel rows={[row]} />);
    const hand = screen.getByRole("button", { name: "Hand over" }) as HTMLButtonElement;
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Verified by phone with both" } });
    expect(hand.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("New owner's MatchSlot e-mail"), { target: { value: "new@x.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    expect(await screen.findByText("New Owner will be the owner.")).toBeTruthy();
    expect(hand.disabled).toBe(false);
    fireEvent.click(hand);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_resolve_ownership_handover",
      { p_handover: "h1", p_outcome: "new_owner", p_new_owner: "o1", p_reason: "Verified by phone with both" }));
  });
  it("taking the club off MatchSlot needs a reason only and names no owner", async () => {
    rpc.mockResolvedValue({ data: { status: "club_hidden" }, error: null });
    render(<HandoversPanel rows={[row]} />);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "The club closed for good" } });
    fireEvent.click(screen.getByRole("button", { name: "Take the club off MatchSlot" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_resolve_ownership_handover", expect.objectContaining({ p_outcome: "club_hidden", p_new_owner: null })));
  });
});
