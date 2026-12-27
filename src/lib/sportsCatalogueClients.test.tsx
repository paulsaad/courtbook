// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { readFileSync } from "node:fs";

vi.mock("next/link", () => ({ default: ({ children, href }: { children: React.ReactNode; href: string }) => <a href={href}>{children}</a> }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ error: null }) }) }));
const { GENERIC_GUIDE, GUIDE, guideFor } = await import("@/lib/levels");
const LevelSheet = (await import("@/components/LevelSheet")).default;
afterEach(cleanup);

/** Sports catalogue (F15), 5 Dec review: a sport an admin adds later must work in every client with no code change. */
describe("a sport added later by an admin", () => {
  it("gets the generic level guide: ten levels, each with a description, in the right groups", () => {
    const g = guideFor("pickleball");
    expect(g).toBe(GENERIC_GUIDE);
    expect(g.levels.map((l) => l.level)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    for (const l of g.levels) expect(l.text.length).toBeGreaterThan(20);
    expect(g.intro).not.toMatch(/padel|tennis|football|squash/i);   // nothing sport-specific
  });

  it("a sport with its own guide keeps it (the eight initial sports)", () => {
    for (const code of ["badminton", "basketball", "football", "padel", "squash", "table_tennis", "tennis", "volleyball"]) {
      expect(guideFor(code), code).toBe(GUIDE[code]);
      expect(guideFor(code).levels).toHaveLength(10);
    }
  });

  it("no code at all still gives a guide, never nothing", () => {
    expect(guideFor(null)).toBe(GENERIC_GUIDE);
    expect(guideFor(undefined)).toBe(GENERIC_GUIDE);
  });

  it("the level sheet shows descriptions for it (before: ten blank rows)", () => {
    render(<LevelSheet sport="pickleball" sportName="Pickleball" current={null} onClose={() => {}} onSaved={() => {}} />);
    const radios = screen.getAllByRole("radio");
    expect(radios).toHaveLength(10);
    expect(radios[0].textContent).toContain(GENERIC_GUIDE.levels[0].text);
    expect(radios[9].textContent).toContain(GENERIC_GUIDE.levels[9].text);
  });
});

describe("the same choices on the website as in the app", () => {
  it("the profile's sport choices leave out 'Other' (a court type, not a player's sport), like the app's choosable()", () => {
    const page = readFileSync("src/app/profile/page.tsx", "utf8");
    expect(page).toMatch(/from\("sports"\)\.select\("code, name_en"\)\.eq\("active", true\)\.neq\("code", "other"\)/);
    const app = readFileSync("mobile/lib/sports.ts", "utf8");
    expect(app).toMatch(/r\.code !== "other"/);
  });

  it("the coach's sport choices leave out 'Other' too", () => {
    expect(readFileSync("src/app/coach/page.tsx", "utf8")).toMatch(/lessonSports\(ref\.sports\)\.filter\(\(s: \{ code: string \}\) => s\.code !== "other"\)/);   // M11: coaching activities only
  });

  it("the levels page lists every active sport but 'Other', each with a guide", () => {
    const page = readFileSync("src/app/levels/page.tsx", "utf8");
    expect(page).toContain('.filter((c) => c !== "other")');
    expect(page).not.toMatch(/GUIDE\[c\]/);
  });

  it("the app's shared copy of the levels is identical (check:shared)", () => {
    expect(readFileSync("mobile/shared/levels.ts", "utf8")).toBe(readFileSync("src/lib/levels.ts", "utf8"));
  });
});
