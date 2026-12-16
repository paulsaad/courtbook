// @vitest-environment jsdom
// 0150 (16 Dec, WS5): MatchSlot's decision panel.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const rpc = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
import DecisionPanel from "./DecisionPanel";
afterEach(() => { cleanup(); rpc.mockReset(); });

const base = { id: "a1", status: "submitted" as const, revision: 2, isMine: false, clubSlug: null, decisionReason: null, notices: [] };
describe("decision panel", () => {
  it("approve needs a reason AND how ownership was verified; it sends the revision on screen", async () => {
    rpc.mockResolvedValue({ data: { status: "approved" }, error: null });
    render(<DecisionPanel {...base} />);
    const approve = screen.getByTestId("approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Code seen on Instagram" } });
    expect(approve.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText("Code seen on the club's official page"));
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", { p_id: "a1", p_decision: "approve", p_reason: "Code seen on Instagram", p_revision: 2, p_verified_by: "official_page_code" }));
  });
  it("reject and ask for changes need a reason only, and never send a verification", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    render(<DecisionPanel {...base} />);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "Please add the registration number" } });
    fireEvent.click(screen.getByRole("button", { name: "Ask for changes" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", expect.objectContaining({ p_decision: "request_changes", p_verified_by: null })));
  });
  it("an admin's own application shows no decision buttons", () => {
    render(<DecisionPanel {...base} isMine />);
    expect(screen.queryByTestId("approve")).toBeNull();
    expect(screen.getByText(/Another admin must decide it/)).toBeTruthy();
  });
  it("a refusal from the database is shown in words (e.g. a duplicate, or a decision on an older view)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "stale_revision" } });
    render(<DecisionPanel {...base} />);
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    expect(await screen.findByText("This application changed in the meantime. Reload the page.")).toBeTruthy();
  });
  it("undelivered email to MatchSlot is shown with Send again", async () => {
    rpc.mockResolvedValue({ data: 1, error: null });
    render(<DecisionPanel {...base} notices={[{ status: "dead", attempts: 12, last_error: "eauth", sent_at: null, next_attempt_at: "2026-12-16T10:00:00Z" }]} />);
    expect(screen.getByText("Not delivered after 12 attempts.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_retry_notification", { p_application: "a1" }));
  });
});
