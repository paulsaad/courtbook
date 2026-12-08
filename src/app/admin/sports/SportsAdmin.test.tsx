// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));
type Call = { op: string; values?: unknown; eq?: [string, unknown] };
let calls: Call[] = [];
let answer: { error: { message: string; code?: string } | null } = { error: null };
vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    from: (t: string) => {
      expect(t).toBe("sports");
      return {
        insert: async (values: unknown) => { calls.push({ op: "insert", values }); return answer; },
        update: (values: unknown) => ({ eq: async (c: string, v: unknown) => { calls.push({ op: "update", values, eq: [c, v] }); return answer; } }),
      };
    },
  }),
}));
const { default: SportsAdmin, codeFromName, parseAliases, sportError, CODE_RULE, UNCERTAIN } = await import("./SportsAdmin");

const rows = [
  { code: "padel", name_en: "Padel", name_ar: "بادل", aliases: [], active: true },
  { code: "table_tennis", name_en: "Table tennis", name_ar: null, aliases: ["ping pong"], active: false },
  { code: "other", name_en: "Other", name_ar: "أخرى", aliases: [], active: true },
];
beforeEach(() => { calls = []; answer = { error: null }; refresh.mockClear(); });
afterEach(cleanup);

describe("admin Sports (F15)", () => {
  it("codes from names follow the database's rule", () => {
    expect(codeFromName("Beach volleyball")).toBe("beach_volleyball");
    expect(codeFromName("  Pétanque ")).toBe("petanque");
    expect(codeFromName("3x3 Basketball")).toBe("x3_basketball");
    expect(codeFromName("Ping-Pong!")).toBe("ping_pong");
    for (const n of ["Beach volleyball", "Pétanque", "Ping-Pong!", "Football 5-a-side"]) expect(CODE_RULE.test(codeFromName(n))).toBe(true);
    expect(codeFromName("x".repeat(60)).length).toBe(31);
  });
  it("aliases: trimmed, empty and repeated ones dropped", () => {
    expect(parseAliases("ping pong, Ping Pong , ,tt")).toEqual(["ping pong", "tt"]);
    expect(parseAliases("")).toEqual([]);
  });
  it("the database's refusals in words (nothing changed); anything else is uncertain; never raw text", () => {
    expect(sportError({ message: 'duplicate key value violates unique constraint "sports_name_en_unique"', code: "23505" })).toEqual({ text: expect.stringMatching(/English name.*Nothing was changed/), uncertain: false });
    expect(sportError({ message: 'duplicate key value violates unique constraint "sports_pkey"', code: "23505" }).text).toMatch(/code already exists/);
    expect(sportError({ message: "sport_code_permanent" }).text).toMatch(/can't be changed/);
    expect(sportError({ message: 'new row violates row-level security policy for table "sports"', code: "42501" }).text).toMatch(/Only admins/);
    for (const e of [{ message: "TypeError: fetch failed" }, { message: "", code: "PGRST000" }, { message: "upstream timeout", code: "57014" }, null]) {
      expect(sportError(e)).toEqual({ text: UNCERTAIN, uncertain: true });
    }
    expect(sportError({ message: "something with Jana in it" }).text).not.toContain("Jana");
    expect(UNCERTAIN).not.toMatch(/nothing (was )?changed/i);
  });
  it("an uncertain answer (lost, time-out, server error): says so and reloads the list; never 'nothing was changed'", async () => {
    answer = { error: { message: "TypeError: fetch failed" } };
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Turn on" })[0]);
    expect((await screen.findByRole("alert")).textContent).toBe(UNCERTAIN);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("…the same when adding and when editing", async () => {
    answer = { error: { message: "", code: "PGRST000" } };
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a sport" }));
    fireEvent.change(screen.getByPlaceholderText(/English name/), { target: { value: "Cricket" } });
    fireEvent.click(screen.getByRole("button", { name: "Add sport" }));
    expect((await screen.findByRole("alert")).textContent).toBe(UNCERTAIN);
    expect(refresh).toHaveBeenCalledTimes(1);
    cleanup(); refresh.mockClear();
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toBe(UNCERTAIN);
    expect(refresh).toHaveBeenCalledTimes(1);
  });
  it("D9: the list shows English names and an On/Off chip only: no Arabic, no internal code, no aliases", () => {
    render(<SportsAdmin rows={rows} />);
    expect(screen.getByTestId("sport-status-padel").textContent).toBe("On");
    expect(screen.getByTestId("sport-status-table_tennis").textContent).toBe("Off");
    const list = screen.getByTestId("sport-padel").closest("ul")!.textContent!;
    expect(list).not.toMatch(/[\u0600-\u06FF]/);   // no Arabic script anywhere in the list
    expect(list).not.toContain("table_tennis");
    expect(list).not.toContain("code");
    expect(list).not.toContain("ping pong");
  });
  it("D9: Edit shows the code (read-only), the Arabic name and the aliases under Advanced; saving keeps name_ar unless edited", async () => {
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    const form = screen.getByRole("form", { name: "Edit Padel" });
    expect(form.textContent).toContain("Advanced");
    expect(screen.getByTestId("sport-code").textContent).toBe("padel");
    expect(screen.queryByDisplayValue("padel")).toBeNull();   // the code is not an input
    expect(screen.getByDisplayValue("بادل")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(calls.length).toBe(1));
    expect(calls[0]).toEqual({ op: "update", values: { name_en: "Padel", name_ar: "بادل", aliases: [] }, eq: ["code", "padel"] });
  });
  it("turning a sport on or off changes only its active flag", async () => {
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Turn on" })[0]);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls).toEqual([{ op: "update", values: { active: true }, eq: ["code", "table_tennis"] }]);
  });
  it("a new sport is added OFF, with its code, names and aliases", async () => {
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a sport" }));
    fireEvent.change(screen.getByPlaceholderText(/English name/), { target: { value: "Beach volleyball" } });
    expect((screen.getByLabelText("Code") as HTMLInputElement).value).toBe("beach_volleyball");
    fireEvent.change(screen.getByLabelText("Other names"), { target: { value: "beach volley, " } });
    fireEvent.click(screen.getByRole("button", { name: "Add sport" }));
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    expect(calls).toEqual([{ op: "insert", values: { code: "beach_volleyball", name_en: "Beach volleyball", name_ar: null, aliases: ["beach volley"], active: false } }]);
  });
  it("an invalid code is refused before anything is sent", async () => {
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getByRole("button", { name: "Add a sport" }));
    fireEvent.change(screen.getByPlaceholderText(/English name/), { target: { value: "Cricket" } });
    fireEvent.change(screen.getByLabelText("Code"), { target: { value: "Cricket!" } });
    fireEvent.click(screen.getByRole("button", { name: "Add sport" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/isn't allowed/);
    expect(calls).toEqual([]);
  });
  it("editing never sends the code as a change; a refusal is shown and nothing refreshes", async () => {
    answer = { error: { message: 'duplicate key value violates unique constraint "sports_name_en_unique"', code: "23505" } };
    render(<SportsAdmin rows={rows} />);
    fireEvent.click(screen.getAllByRole("button", { name: "Edit" })[0]);
    const form = screen.getByRole("form", { name: "Edit Padel" });
    fireEvent.change(form.querySelector("input")!, { target: { value: " Tennis " } });
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/English name/);
    expect(calls).toEqual([{ op: "update", values: { name_en: "Tennis", name_ar: "بادل", aliases: [] }, eq: ["code", "padel"] }]);
    expect(refresh).not.toHaveBeenCalled();
  });
  it("never offers to delete a sport", () => {
    render(<SportsAdmin rows={rows} />);
    expect(screen.queryByRole("button", { name: /delete|remove/i })).toBeNull();
  });
});
