// @vitest-environment jsdom
/**
 * The website's legal pages against the app's release gate (mobile/scripts/check-legal-pages.mjs).
 *
 * Once a screen links to the legal pages (the deferred links PR), live app builds and updates run that gate in fail
 * mode against every page in mobile/lib/legal.ts. This renders each of those pages as it will be once published
 * (LEGAL_STATUS "final", a date set) and runs the gate's own page check on it, so a page that can never pass is caught
 * here, not at release time. The legal wording itself is not judged here: items still marked for decision or legal
 * review are left to legal.test.tsx while the real status is "draft"; once it is "final", nothing may be left marked.
 */
import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import { pageProblems, readAppLinks } from "../../mobile/scripts/check-legal-pages.mjs";

const PUBLISHED_ON = "1 January 2027";
vi.mock("@/lib/legal", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/legal")>()),
  LEGAL_STATUS: "final",
  LEGAL_UPDATED: PUBLISHED_ON,
}));
vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));

type Meta = { title: string; robots?: { index?: boolean } };
const PAGES: Record<string, () => Promise<{ default: () => React.ReactElement; metadata: Meta }>> = {
  privacy: () => import("./privacy/page"),
  terms: () => import("./terms/page"),
  "delete-account": () => import("./delete-account/page"),
};

const appLinks = readAppLinks(readFileSync(join(process.cwd(), "mobile/lib/legal.ts"), "utf8")) as { pages: { key: string; path: string }[] };

/** The page as the gate fetches it: <title> and robots from the metadata, then the rendered body. */
async function published(key: string) {
  const mod = await PAGES[key]();
  const robots = mod.metadata.robots?.index === false ? '<meta name="robots" content="noindex, nofollow"/>' : "";
  return `<html><head><title>${mod.metadata.title}</title>${robots}</head><body>${renderToStaticMarkup(<mod.default />)}</body></html>`;
}

describe("legal pages pass the app's release gate once published", () => {
  it("the website has a page for every legal link in the app", () => {
    expect(appLinks.pages.length).toBeGreaterThan(0);
    for (const { key, path } of appLinks.pages) {
      expect(PAGES[key], `no page mapped for the app's "${key}" link`).toBeDefined();
      expect(path).toBe(`/${key}`);
    }
  });

  for (const { key, path } of appLinks.pages) {
    it(`${path}: published, it shows its date, no draft notice, and may be indexed`, async () => {
      const html = await published(key);
      expect(html).toContain(`Last updated: ${PUBLISHED_ON}`);
      const url = `https://courtbook.example${path}`;
      const real = await vi.importActual<typeof import("@/lib/legal")>("@/lib/legal");
      const problems = (pageProblems({ url, finalUrl: url, status: 200, headers: {}, html, key }) as string[])
        // While the real status is draft, marked wording is legal.test.tsx's business; once final, none may remain.
        .filter((p) => real.LEGAL_STATUS === "final" || !/marked unfinished item/.test(p));
      expect(problems).toEqual([]);
    });
  }
});
