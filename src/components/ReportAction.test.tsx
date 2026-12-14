// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { readFileSync } from "node:fs";
afterEach(cleanup);

const calls: Record<string, unknown>[] = [];
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async (fn: string, a: Record<string, unknown>) => { calls.push({ fn, ...a }); return { data: null, error: null }; } }) }));
const { default: ReportAction } = await import("./ReportAction");

describe("Report this game / coach (A+: a visible row; report_content as the app)", () => {
  it("a game: the row opens the sheet; a reason and a note send kind 'game' with the game's id", async () => {
    render(<ReportAction target={{ kind: "game", id: "m-1" }} />);
    const row = screen.getByTestId("report-game");
    expect(row.textContent).toMatch(/Report this game/);
    expect(row.className).toMatch(/\bcard\b/);   // a full row, not an underlined link
    fireEvent.click(row);
    fireEvent.click(screen.getByRole("radio", { name: "Spam" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "  fake game  " } });
    fireEvent.click(screen.getByText("Send report"));
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    expect(calls.pop()).toEqual({ fn: "report_content", p_kind: "game", p_target: "m-1", p_reason: "spam", p_note: "fake game" });
  });
  it("a coach: the same row and sheet, kind 'coach'", async () => {
    render(<ReportAction target={{ kind: "coach", id: "c-1" }} name="Ali" />);
    fireEvent.click(screen.getByTestId("report-coach"));
    expect(screen.getByRole("dialog", { name: "Report Ali" })).toBeTruthy();
    fireEvent.click(screen.getByRole("radio", { name: "Threat or danger" }));
    fireEvent.click(screen.getByText("Send report"));
    await waitFor(() => expect(screen.getByRole("status")).toBeTruthy());
    expect(calls.pop()).toMatchObject({ p_kind: "coach", p_target: "c-1", p_reason: "danger", p_note: null });
  });
  it("the game page offers it to everyone who can see the game except its organiser", () => {
    const src = readFileSync("src/app/matches/[id]/page.tsx", "utf8");
    expect(src).toMatch(/\{!m\.i_organize && <ReportAction target=\{\{ kind: "game", id \}\} \/>\}/);
  });
});
