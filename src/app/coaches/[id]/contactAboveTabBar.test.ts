import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// 13 Dec (journey audit, phone 390 px): the fixed "Message on WhatsApp" button sat under the phone tab bar (TabBar:
// fixed, z-20, h-16 + 1px border + safe area, hidden from lg) and could not be tapped. It must sit above the bar on
// phones and at the bottom from lg, above the page content.
describe("coach page contact button", () => {
  const src = readFileSync(new URL("./page.tsx", import.meta.url), "utf8");
  const tab = readFileSync(new URL("../../../components/TabBar.tsx", import.meta.url), "utf8");
  it("is offset by the tab bar's height on phones and at the bottom from lg", () => {
    expect(src).toContain("bottom-[calc(4rem+1px+env(safe-area-inset-bottom))]");
    expect(src).toContain("lg:bottom-0");
    expect(src).toMatch(/fixed inset-x-0 bottom-\[calc[^"]*z-10/);
  });
  it("the offset matches the tab bar it clears (h-16, a 1px top border, safe area, hidden from lg)", () => {
    expect(tab).toContain("h-16");
    expect(tab).toMatch(/fixed inset-x-0 bottom-0 z-20 border-t[^"]*lg:hidden/);
    expect(tab).toContain('paddingBottom: "env(safe-area-inset-bottom)"');
  });
  it("the name and the price wrap instead of touching (320 px with the largest text, browser journey coach_contact C7)", () => {
    expect(src).toContain('flex flex-wrap items-baseline justify-between gap-x-3"><h1');
  });
});
