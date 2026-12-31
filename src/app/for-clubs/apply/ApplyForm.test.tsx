// @vitest-environment jsdom
// 0150 (16 Dec, WS3–WS4): the three-step club application. The database decides; these check what the page sends.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const rpc = vi.fn();
const push = vi.fn(), replace = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace, refresh: vi.fn() }) }));
vi.mock("next/link", () => ({ default: ({ children, href, ...r }: { children: React.ReactNode; href: string }) => <a href={href} {...r}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc, from: () => ({ select: () => ({ eq: () => ({ order: () => Promise.resolve({ data: [] }) }) }) }) }) }));
import ApplyForm, { type ApplicationForm } from "./ApplyForm";

const EMPTY: ApplicationForm = { id: null, status: "draft", revision: 0, kind: "new_club", target_club_slug: "", country: "LB", club_name: "", sports: [],
  description: "", town_id: "", district: "", governorate: "", address: "", lat: "", lng: "", phone: "", email: "", website: "", social: "",
  applicant_name: "", applicant_phone: "", relationship: "", verification_method: "", evidence: "", declaration: false, verification_code: "AB12CD34", decision_reason: null };
const sports = [{ code: "padel", name_en: "Padel", name_ar: "", sort_order: 1, active: true }, { code: "tennis", name_en: "Tennis", name_ar: "", sort_order: 2, active: true }];
const type = (label: RegExp | string, v: string) => fireEvent.change(screen.getByLabelText(label), { target: { value: v } });

beforeEach(() => { rpc.mockReset(); push.mockReset(); replace.mockReset(); globalThis.fetch = vi.fn().mockResolvedValue({ ok: true }) as never; });
afterEach(cleanup);

describe("club application form", () => {
  it("checks a step before saving it, and saves nothing while it has problems", async () => {
    render(<ApplyForm initial={EMPTY} areas={[]} sports={sports} claimable={[]} />);
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    expect(await screen.findByText("2 to 80 characters")).toBeTruthy();
    expect(screen.getByText("Choose at least one sport")).toBeTruthy();
    expect(rpc).not.toHaveBeenCalled();
  });
  it("three steps saved one by one, then sent once with the revision on screen", async () => {
    rpc.mockImplementation((fn: string) => Promise.resolve(fn === "club_application_save"
      ? { data: { id: "app-1", status: "draft", revision: 0, missing: null }, error: null }
      : { data: { status: "submitted", revision: 1 }, error: null }));
    render(<ApplyForm initial={EMPTY} areas={[]} sports={sports} claimable={[]} />);
    type("Club name", "Cedar Padel Arena"); fireEvent.click(screen.getByText("Padel"));
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Location and contact" });
    expect(rpc).toHaveBeenLastCalledWith("club_application_save", { p_id: null, p_step: 1, p_data: expect.objectContaining({ club_name: "Cedar Padel Arena", sports: ["padel"], kind: "new_club", country: "LB" }) });
    expect(replace).toHaveBeenCalledWith("/for-clubs/apply?id=app-1", { scroll: false });
    type(/Street address/, "Main road"); type(/Club phone/, "+961 3 123 456");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Ownership" });
    expect(rpc).toHaveBeenLastCalledWith("club_application_save", { p_id: "app-1", p_step: 2, p_data: expect.objectContaining({ address: "Main road", phone: "+961 3 123 456" }) });
    type("Your full name", "Rami K"); type("Your phone", "+961 3 999 000");
    fireEvent.click(screen.getByLabelText("I own the club"));
    fireEvent.click(screen.getByLabelText(/Code on the club's official page/));
    expect(screen.getByTestId("verification-code").textContent).toBe("AB12CD34");
    type(/The page where you posted the code/, "instagram.com/cedarpadel");
    fireEvent.click(screen.getByRole("checkbox", { name: /authorised to act on behalf of this club/ }));
    fireEvent.click(screen.getByRole("button", { name: "Review" }));
    await screen.findByRole("heading", { name: "Review and send" });
    fireEvent.click(screen.getByTestId("send-application"));
    await waitFor(() => expect(push).toHaveBeenCalledWith("/for-clubs/applications?sent=app-1&r=1"));
    expect(rpc).toHaveBeenCalledWith("club_application_submit", { p_id: "app-1", p_revision: 0 });
    expect(rpc.mock.calls.filter(([f]) => f === "club_application_submit")).toHaveLength(1);
  });
  it("a refusal is shown in words and the person is sent back to the step with the missing item", async () => {
    rpc.mockResolvedValue({ data: null, error: { message: "application_incomplete", details: "phone, evidence" } });
    render(<ApplyForm initial={{ ...EMPTY, id: "app-1", club_name: "X Club", sports: ["padel"] }} areas={[]} sports={sports} claimable={[]} />);
    cleanup();   // an application sent back for changes opens on the review step
    render(<ApplyForm initial={{ ...EMPTY, id: "app-1", status: "changes_requested", decision_reason: "Add the registration number", club_name: "X Club", sports: ["padel"] }} areas={[]} sports={sports} claimable={[]} />);
    expect(screen.getByText("Add the registration number")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Send again" }));
    expect(await screen.findByText("Some required information is missing.")).toBeTruthy();
    expect(screen.getByRole("heading", { name: "Location and contact" })).toBeTruthy();
  });
  it("Paul (16 Dec): changed club details clear the declaration on the server, and step 3 then shows the box unticked", async () => {
    rpc.mockResolvedValue({ data: { id: "app-1", status: "changes_requested", revision: 5, missing: "declaration", declared: false }, error: null });
    render(<ApplyForm initial={{ ...EMPTY, id: "app-1", revision: 4, status: "draft", club_name: "X Club", sports: ["padel"], address: "Main road", phone: "+961 3 123 456",
      applicant_name: "Rami K", applicant_phone: "+961 3 999 000", relationship: "owner", verification_method: "other", evidence: "x", declaration: true }} areas={[]} sports={sports} claimable={[]} />);
    type("Club name", "X Club Renamed");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Location and contact" });
    expect(rpc).toHaveBeenLastCalledWith("club_application_save", { p_id: "app-1", p_step: 1, p_data: expect.objectContaining({ revision: 4, club_name: "X Club Renamed" }) });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Ownership" });
    expect((screen.getByRole("checkbox", { name: /authorised to act on behalf of this club/ }) as HTMLInputElement).checked).toBe(false);
  });
  it("Paul (16 Dec): any edit after the declaration unticks it, so it is confirmed again; the server's answer never re-ticks it", async () => {
    rpc.mockResolvedValue({ data: { id: "app-1", status: "draft", revision: 5, missing: "", declared: true }, error: null });
    render(<ApplyForm initial={{ ...EMPTY, id: "app-1", revision: 4, status: "draft", club_name: "X Club", sports: ["padel"], address: "Main road", phone: "+961 3 123 456",
      applicant_name: "Rami K", applicant_phone: "+961 3 999 000", relationship: "owner", verification_method: "other", evidence: "x", declaration: true }} areas={[]} sports={sports} claimable={[]} />);
    type("Club name", "X Club Renamed");
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Location and contact" });
    fireEvent.click(screen.getByRole("button", { name: "Continue" }));
    await screen.findByRole("heading", { name: "Ownership" });
    const box = screen.getByRole("checkbox", { name: /authorised to act on behalf of this club/ }) as HTMLInputElement;
    expect(box.checked).toBe(false);
    fireEvent.click(box);
    expect(box.checked).toBe(true);
    fireEvent.change(screen.getByLabelText(/Your full name/), { target: { value: "Rami Khoury" } });
    expect(box.checked).toBe(false);
  });
  it("claiming an existing club offers only the clubs the database lists as claimable", () => {
    render(<ApplyForm initial={EMPTY} areas={[]} sports={sports} claimable={[{ slug: "old-town", name: "Old Town Courts" }]} />);
    fireEvent.click(screen.getByLabelText(/it is listed without an owner/));
    expect([...(screen.getByLabelText("Your club") as HTMLSelectElement).options].map((o) => o.textContent)).toEqual(["Choose the club", "Old Town Courts"]);
    expect(screen.queryByLabelText("Club name")).toBeNull();
  });
});
