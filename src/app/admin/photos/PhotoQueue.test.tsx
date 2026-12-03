// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";

const rpc = vi.fn();
const refresh = vi.fn();
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
const { default: PhotoQueue, reviewErrorText, DECLINE_REASONS } = await import("./PhotoQueue");

const P = "a0000000-0000-4000-8000-00000000000a";
const item = { profile_id: P, version: 41, uploaded_at: "2026-12-03T10:00:00Z", has_approved: true };
beforeEach(() => { cleanup(); rpc.mockReset(); refresh.mockReset(); });

describe("photo review queue (0111)", () => {
  it("empty: says so", () => {
    render(<PhotoQueue items={[]} />);
    expect(screen.getByText("No photos are waiting.")).toBeTruthy();
  });
  it("shows the exact version's image through the moderator route, and no name", () => {
    const { container } = render(<PhotoQueue items={[item]} />);
    expect(container.querySelector("img")?.getAttribute("src")).toBe(`/api/admin/photo-review/${P}/41`);
    expect(screen.getByText(/replaces an approved photo/)).toBeTruthy();
  });
  it("approve sends exactly the version on screen", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    const { container } = render(<PhotoQueue items={[item]} />);
    fireEvent.load(container.querySelector("img")!);
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Approved/));
    expect(rpc).toHaveBeenCalledWith("approve_player_photo", { p_profile: P, p_version: 41 });
    expect(refresh).toHaveBeenCalled();
  });
  it("decline needs a reason; sends the version and the reason code", async () => {
    rpc.mockResolvedValue({ data: true, error: null });
    render(<PhotoQueue items={[item]} />);
    const decline = screen.getByText("Decline") as HTMLButtonElement;
    expect(decline.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText("Reason for declining"), { target: { value: "poor_quality" } });
    fireEvent.click(decline);
    await waitFor(() => expect(screen.getByRole("status").textContent).toMatch(/Declined/));
    expect(rpc).toHaveBeenCalledWith("decline_player_photo", { p_profile: P, p_version: 41, p_reason: "poor_quality" });
  });
  it("a stale version is explained, and nothing is shown as done", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "stale_version" } });
    const { container } = render(<PhotoQueue items={[item]} />);
    fireEvent.load(container.querySelector("img")!);
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toMatch(/changed since the page loaded/));
    expect(screen.queryByRole("status")).toBeNull();
    expect(refresh).not.toHaveBeenCalled();
  });
  it("error texts: closing account, forbidden, and never raw database text", () => {
    expect(reviewErrorText("account_closed")).toMatch(/suspended or being deleted/);
    expect(reviewErrorText("forbidden")).toMatch(/Only photo moderators/);
    expect(reviewErrorText('relation "player_photo_pending" does not exist')).toBe("Something went wrong. Refresh and try again.");
  });
  it("the reason codes are exactly the database's list", () => {
    expect(DECLINE_REASONS.map((r) => r.code).sort()).toEqual(["inappropriate", "not_a_portrait", "other", "poor_quality"]);
  });
  it("no reason or instruction claims to judge who the photo shows (MatchSlot does not verify identity)", () => {
    render(<PhotoQueue items={[item]} />);
    const text = document.body.textContent ?? "";
    for (const r of DECLINE_REASONS) expect(r.label).not.toMatch(/the player|someone else|celebrity|identity|impersonat/i);
    expect(text).toMatch(/cannot\s+verify identity/);
  });

  // review of 8284ac8, point 2: never approve a picture the moderator could not see
  it("Approve stays disabled until the exact pending image has loaded", () => {
    const { container } = render(<PhotoQueue items={[item]} />);
    const approve = screen.getByText("Approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(approve);
    expect(rpc).not.toHaveBeenCalled();
    fireEvent.load(container.querySelector("img")!);
    expect((screen.getByText("Approve") as HTMLButtonElement).disabled).toBe(false);
  });
  it("an image that fails to load keeps Approve disabled and says why", () => {
    const { container } = render(<PhotoQueue items={[item]} />);
    fireEvent.error(container.querySelector("img")!);
    expect((screen.getByText("Approve") as HTMLButtonElement).disabled).toBe(true);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be shown, so it cannot be approved/);
    fireEvent.click(screen.getByText("Approve"));
    expect(rpc).not.toHaveBeenCalled();
  });
  it("a new version resets the condition: its own image must load before Approve", () => {
    const { container, rerender } = render(<PhotoQueue items={[item]} />);
    fireEvent.load(container.querySelector("img")!);
    expect((screen.getByText("Approve") as HTMLButtonElement).disabled).toBe(false);
    rerender(<PhotoQueue items={[{ ...item, version: 42 }]} />);
    expect(container.querySelector("img")!.getAttribute("src")).toBe(`/api/admin/photo-review/${P}/42`);
    expect((screen.getByText("Approve") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.load(container.querySelector("img")!);
    expect((screen.getByText("Approve") as HTMLButtonElement).disabled).toBe(false);
  });
});
