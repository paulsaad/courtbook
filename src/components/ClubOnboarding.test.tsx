// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import ClubOnboarding, { type OnboardingRow } from "./ClubOnboarding";

const refresh = vi.fn();
const rpc = vi.fn(async (_fn: string, _args: Record<string, unknown>) => ({ data: null, error: null as null | { message: string } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
const ITEMS: [string, string, boolean][] = [
  ["identity", "name", true], ["identity", "location", true], ["identity", "contact", true], ["courts", "courts", true],
  ["prices", "prices", true], ["staff", "staff", true], ["staff", "owner", true], ["rules", "cancellation", true],
  ["identity", "description", false], ["photos", "photos", false],
];
const rows = (state: string, missing: string[] = []): OnboardingRow[] =>
  ITEMS.map(([section, item, required]) => ({ state, section, item, required, ok: !missing.includes(item), detail: missing.includes(item) ? `fix ${item}` : null }));

afterEach(() => { cleanup(); rpc.mockClear(); refresh.mockClear(); });
describe("club onboarding panel (WS5, draft 0153)", () => {
  it("says the state in words and names what is still required; status is never colour alone", () => {
    render(<ClubOnboarding clubId="c" rows={rows("incomplete", ["owner", "prices", "photos"])} isAdmin />);
    expect(screen.getByText("Incomplete: required items missing")).toBeTruthy();
    expect(screen.getByText(/Still required: A price for every court, day and start time, First owner/)).toBeTruthy();
    expect(screen.getAllByText("Missing, required:").length).toBe(2);
    expect(screen.getAllByText("Not yet, recommended:").length).toBe(1);
    expect(screen.getAllByRole("button").map((b) => b.textContent)).toEqual(["Assign first owner"]);   // nothing to approve or publish yet
  });
  it("approval needs a written reason, then calls admin_approve_club with it", async () => {
    render(<ClubOnboarding clubId="c" rows={rows("ready_for_review")} isAdmin />);
    const b = screen.getByRole("button", { name: "Approve this club" });
    expect(b.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText(/Why MatchSlot approves/), { target: { value: "contract signed" } });
    await act(async () => { fireEvent.click(b); });
    expect(rpc).toHaveBeenCalledWith("admin_approve_club", { p_club: "c", p_reason: "contract signed" });
    expect(refresh).toHaveBeenCalled();
  });
  it("an approved club is published; a published one is hidden only with a reason", async () => {
    render(<ClubOnboarding clubId="c" rows={rows("approved")} isAdmin />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Publish to players" })); });
    expect(rpc).toHaveBeenCalledWith("admin_set_club_published", { p_club: "c", p_published: true });
    cleanup();
    render(<ClubOnboarding clubId="c" rows={rows("published")} isAdmin />);
    expect(screen.getByRole("button", { name: "Hide from players" }).hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText(/Why hide it/), { target: { value: "renovation" } });
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Hide from players" })); });
    expect(rpc).toHaveBeenLastCalledWith("admin_set_club_published", { p_club: "c", p_published: false, p_reason: "renovation" });
  });
  it("a refusal is shown in words (club_not_approved), never the database text", async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: "club_not_approved" } });
    render(<ClubOnboarding clubId="c" rows={rows("unpublished")} isAdmin />);
    await act(async () => { fireEvent.click(screen.getByRole("button", { name: "Publish to players" })); });
    expect(screen.getByRole("alert").textContent).toBe("MatchSlot has to approve this club before it can be published.");
  });
  it("the first owner is assigned by email with a written reason, only while the owner is missing", async () => {
    render(<ClubOnboarding clubId="c" rows={rows("incomplete", ["owner"])} isAdmin />);
    const b = screen.getByRole("button", { name: "Assign first owner" });
    expect(b.hasAttribute("disabled")).toBe(true);
    fireEvent.change(screen.getByLabelText("Owner's account email"), { target: { value: "owner@club.test" } });
    fireEvent.change(screen.getByLabelText(/How you confirmed the owner/), { target: { value: "contract signed" } });
    await act(async () => { fireEvent.click(b); });
    expect(rpc).toHaveBeenCalledWith("admin_set_club_owner_by_email", { p_club: "c", p_email: "owner@club.test", p_reason: "contract signed" });
    cleanup();
    render(<ClubOnboarding clubId="c" rows={rows("ready_for_review")} isAdmin />);
    expect(screen.queryByRole("button", { name: "Assign first owner" })).toBeNull();
  });
  it("the club's own managers see the checklist but no MatchSlot decision", () => {
    render(<ClubOnboarding clubId="c" rows={rows("ready_for_review")} isAdmin={false} />);
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.getByText(/MatchSlot approves the club once; its owner then publishes it/)).toBeTruthy();   // 0150: the owner publishes
  });
});
