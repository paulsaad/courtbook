// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";

const calls: { fn: string; args: Record<string, unknown> }[] = [];
let answer: { data: unknown; error: unknown } = { data: null, error: null };
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string, args: Record<string, unknown>) => { calls.push({ fn, args }); return answer; } }) }));
const { default: CoachReport } = await import("./CoachReport");
const { REPORT_DANGER, REPORT_THANKS } = await import("@/lib/gameSafety");
afterEach(() => { cleanup(); calls.length = 0; answer = { data: null, error: null }; });
const C = "c0000000-0000-4000-8000-00000000000c";

describe("Report this coach (5 Dec)", () => {
  it("a reason is required; the report names only the coach listing, the reason and the note", async () => {
    render(<CoachReport coachId={C} name="Rami" />);
    fireEvent.click(screen.getByText("Report this coach"));
    expect((screen.getByText("Send report") as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole("radio", { name: "Inappropriate" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  asked for cash first  " } });
    fireEvent.click(screen.getByText("Send report"));
    expect((await screen.findByRole("status")).textContent).toBe(REPORT_THANKS);
    expect(calls).toEqual([{ fn: "report_content", args: { p_kind: "coach", p_target: C, p_reason: "inappropriate", p_note: "asked for cash first" } }]);
  });

  it("a safety concern shows the emergency sentence before sending", () => {
    render(<CoachReport coachId={C} name={null} />);
    fireEvent.click(screen.getByText("Report this coach"));
    fireEvent.click(screen.getByRole("radio", { name: "Threat or danger" }));
    expect(screen.getByRole("note").textContent).toBe(REPORT_DANGER);
  });

  it("a refusal is shown in plain words, nothing marked sent", async () => {
    answer = { data: null, error: { message: "bad_target" } };
    render(<CoachReport coachId={C} name="Rami" />);
    fireEvent.click(screen.getByText("Report this coach"));
    fireEvent.click(screen.getByRole("radio", { name: "Spam" }));
    fireEvent.click(screen.getByText("Send report"));
    expect((await screen.findByRole("alert")).textContent).toBe("You can't report or block yourself.");
    expect(screen.queryByRole("status")).toBeNull();
  });
});
