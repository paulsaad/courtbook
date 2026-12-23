// @vitest-environment jsdom
// 0164 (Paul, 21 Dec): an admin sees a full phone number only for a real case, with a reason; every view is recorded.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const rpc = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
import ShowNumber from "./ShowNumber";
import DeletionsBoard, { type Deletion } from "./DeletionsBoard";
afterEach(() => { cleanup(); rpc.mockReset(); });

const open = () => fireEvent.click(screen.getByRole("button", { name: "Show full number" }));
const reason = (v: string) => fireEvent.change(screen.getByLabelText(/Why do you need the number/), { target: { value: v } });
const show = () => screen.getByRole("button", { name: "Show number" }) as HTMLButtonElement;

describe("admin deletions: the full number only with a reason, recorded", () => {
  it("needs a 10-character reason; sends the account, purpose account_deletion and the trimmed reason; shows the number", async () => {
    rpc.mockResolvedValue({ data: [{ name: "Rami", phone: "+96171222333" }], error: null });
    render(<ShowNumber subject="p1" />);
    open(); reason("too short");
    expect(show().disabled).toBe(true);
    reason("  Held account: call about the coach bookings  ");
    expect(show().disabled).toBe(false);
    fireEvent.click(show());
    await waitFor(() => expect(screen.getByText("+96171222333")).toBeTruthy());
    expect(rpc).toHaveBeenCalledWith("admin_player_contact",
      { p_profile: "p1", p_purpose: "account_deletion", p_reason: "Held account: call about the coach bookings" });
    expect(document.body.textContent).toMatch(/this view is recorded/);
  });
  it("a refusal is said in words and no number appears", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "contact_no_case" } });
    render(<ShowNumber subject="p1" />);
    open(); reason("Need to call about the deletion");
    fireEvent.click(show());
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/finished or no longer open/));
    expect(document.body.textContent).not.toMatch(/\+961/);
  });
  it("the board shows the masked number and offers the button, not for a finished deletion or your own account", () => {
    const row = (id: string, status: string): Deletion => ({ subject_id: id, status, requested_at: "2026-12-21T10:00:00Z", requested_via: "app",
      name: `N-${id}`, phone: "•••333", upcoming_bookings: 0, upcoming_games_organised: 0, open_reports_about: 0, refusal: null });
    render(<DeletionsBoard rows={[row("a", "closed"), row("b", "data_removed"), row("me", "closed")]} progress={[]} unavailable={false} failed={false} selfId="me" />);
    expect(screen.getByText(/N-a · •••333/)).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Show full number" })).toHaveLength(1);
  });
});
