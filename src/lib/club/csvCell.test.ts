import { describe, expect, it } from "vitest";
import { csvCell } from "./portal";

// WS17 (11 Dec): every text cell of a club export is safe to open in a spreadsheet.
describe("csvCell", () => {
  it("never lets a spreadsheet read text as a formula", () => {
    for (const s of ["=1+1", "+1", "-1+1", "@SUM(A1)", "\t=1", "\r=1", '=HYPERLINK("http://x","y")']) {
      const c = csvCell(s);
      expect(c.startsWith(`"'`)).toBe(true);          // quoted, then a leading apostrophe: text, never a formula
    }
  });
  it("quotes commas, quotes and newlines, keeps Arabic and other UTF-8 text as it is", () => {
    expect(csvCell('Court, "A"')).toBe('"Court, ""A"""');
    expect(csvCell("line1\nline2")).toBe('"line1\nline2"');
    expect(csvCell("ملعب ١")).toBe('"ملعب ١"');
  });
  it("writes numbers as numbers and nothing for empty values", () => {
    expect(csvCell(12.5)).toBe("12.5");
    expect(csvCell(-3)).toBe("-3");
    expect(csvCell(null)).toBe("");
    expect(csvCell(undefined)).toBe("");
    expect(csvCell(Number.NaN)).toBe('"NaN"');
  });
});
