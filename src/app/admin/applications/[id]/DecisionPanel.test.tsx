// @vitest-environment jsdom
// 0150 (16 Dec, WS5) and 0154 (Paul's acceptance, 17 Dec): MatchSlot's decision panel — one action per decision, no
// required typing; verification required to approve; a ready reason (or own words) to reject or ask for changes.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
const rpc = vi.fn();
const fetchMock = vi.fn(async () => new Response("{}"));
vi.stubGlobal("fetch", fetchMock);
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc }) }));
import DecisionPanel from "./DecisionPanel";
afterEach(() => { cleanup(); rpc.mockReset(); fetchMock.mockClear(); });

const base = { id: "a1", status: "submitted" as const, revision: 2, isMine: false, clubSlug: null, decisionReason: null, notices: [] };
const radio = (name: string | RegExp) => screen.getByRole("radio", { name });
describe("decision panel", () => {
  it("approve needs only how ownership was verified (no typing); it records the method, sends the revision and tells the applicant", async () => {
    rpc.mockResolvedValue({ data: { status: "approved" }, error: null });
    render(<DecisionPanel {...base} />);
    const approve = screen.getByTestId("approve") as HTMLButtonElement;
    expect(approve.disabled).toBe(true);
    fireEvent.click(radio("Called the club's public number"));
    expect(approve.disabled).toBe(false);
    fireEvent.click(approve);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", { p_id: "a1", p_decision: "approve",
      p_reason: "Ownership verified: Called the club's public number.", p_revision: 2, p_verified_by: "club_phone_callback", p_owner: null }));
    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith("/api/admin/club-applications/notify-applicant", { method: "POST" }));
  });
  it("an optional note travels with the approval instead of the generated sentence", async () => {
    rpc.mockResolvedValue({ data: { status: "approved" }, error: null });
    render(<DecisionPanel {...base} />);
    fireEvent.click(radio("Met in person"));
    fireEvent.change(screen.getByLabelText("Note (optional)"), { target: { value: "Met Rami at the club" } });
    fireEvent.click(screen.getByTestId("approve"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", expect.objectContaining({ p_reason: "Met Rami at the club", p_verified_by: "in_person" })));
  });
  it("ask for changes: one tap on a ready reason; never a verification", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    render(<DecisionPanel {...base} />);
    fireEvent.click(radio("Ask for changes"));
    const send = screen.getByTestId("request_changes") as HTMLButtonElement;
    expect(send.disabled).toBe(true);
    fireEvent.click(radio("Please correct the club's public phone number."));
    expect(send.disabled).toBe(false);
    fireEvent.click(send);
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", expect.objectContaining({
      p_decision: "request_changes", p_reason: "Please correct the club's public phone number.", p_verified_by: null })));
  });
  it("reject: own words alone are enough (any length); a ready reason and own words are joined", async () => {
    rpc.mockResolvedValue({ data: {}, error: null });
    render(<DecisionPanel {...base} />);
    fireEvent.click(radio("Reject"));
    fireEvent.change(screen.getByLabelText("Your own words (optional)"), { target: { value: "Spam" } });
    expect((screen.getByTestId("reject") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(radio("This club is already on MatchSlot."));
    fireEvent.click(screen.getByTestId("reject"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", expect.objectContaining({
      p_decision: "reject", p_reason: "This club is already on MatchSlot. Spam" })));
  });
  it("an admin's own application shows no decision buttons", () => {
    render(<DecisionPanel {...base} isMine />);
    expect(screen.queryByTestId("approve")).toBeNull();
    expect(screen.getByText(/Another admin must decide it/)).toBeTruthy();
  });
  it("a refusal from the database is shown in words (e.g. a decision on an older view)", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "stale_revision" } });
    render(<DecisionPanel {...base} />);
    fireEvent.click(radio("Reject"));
    fireEvent.click(radio("We could not reach you or the club."));
    fireEvent.click(screen.getByTestId("reject"));
    expect(await screen.findByText("This application changed in the meantime. Reload the page.")).toBeTruthy();
  });
  it("R5: an authorised manager's application needs the owner found by e-mail; approval sends that owner", async () => {
    rpc.mockImplementation(async (fn: string) => fn === "admin_account_by_email"
      ? { data: { id: "o1", name: "Owner", problem: null, closing: false }, error: null } : { data: { status: "approved" }, error: null });
    render(<DecisionPanel {...base} needsOwner />);
    fireEvent.click(radio("Called the club's public number"));
    expect((screen.getByTestId("approve") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.change(screen.getByPlaceholderText("Owner's MatchSlot e-mail"), { target: { value: "owner@x.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("Owner will be the owner.");
    fireEvent.click(screen.getByTestId("approve"));
    await waitFor(() => expect(rpc).toHaveBeenCalledWith("admin_decide_club_application", expect.objectContaining({ p_decision: "approve", p_owner: "o1" })));
  });
  it("R5: an owner who cannot own (no 18+ answer) keeps Approve disabled", async () => {
    rpc.mockResolvedValue({ data: { id: "o1", name: "Owner", problem: "age_not_confirmed", closing: false }, error: null });
    render(<DecisionPanel {...base} needsOwner />);
    fireEvent.click(radio("Called the club's public number"));
    fireEvent.change(screen.getByPlaceholderText("Owner's MatchSlot e-mail"), { target: { value: "owner@x.test" } });
    fireEvent.click(screen.getByRole("button", { name: "Find" }));
    await screen.findByText("This account has not confirmed being 18 or over.");
    expect((screen.getByTestId("approve") as HTMLButtonElement).disabled).toBe(true);
  });
  it("emails: to MatchSlot and to the applicant are shown apart; an undelivered one offers Send again", () => {
    render(<DecisionPanel {...base} status="approved" notices={[
      { kind: "club_application_submitted", status: "sent", attempts: 1, last_error: null, sent_at: "2026-12-17T10:00:00Z", next_attempt_at: "2026-12-17T10:00:00Z" },
      { kind: "club_application_decision", status: "dead", attempts: 12, last_error: "send_failed", sent_at: null, next_attempt_at: "2026-12-17T10:00:00Z" }]} />);
    expect(screen.getByText(/To MatchSlot: delivered/)).toBeTruthy();
    expect(screen.getByText("To the applicant: not delivered after 12 attempts.")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Send again" })).toBeTruthy();
  });
});
