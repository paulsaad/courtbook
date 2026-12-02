// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import DeleteAccountInfo from "./page";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

describe("public account-deletion page (M2)", () => {
  it("does not promise a confirmation email (none is sent until the CourtBook sender exists)", () => {
    const { container } = render(<DeleteAccountInfo />);
    expect(container.textContent).not.toMatch(/email you|we will email|confirmation email/i);
  });
  it("no deletion screen promises an email either", () => {
    for (const f of ["src/app/profile/DeleteAccount.tsx", "mobile/components/DeleteAccount.tsx"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/email you/i);
    }
  });
  it("explains both ways to ask and what is kept", () => {
    const { container } = render(<DeleteAccountInfo />);
    expect(container.textContent).toMatch(/Delete my account/);
    expect(container.textContent).toMatch(/courtbook\.contact@gmail\.com/);
    expect(container.textContent).toMatch(/Kept without your name/);
  });
});

/** The page and its metadata with LEGAL_STATUS forced to one state (the real value is not assumed). */
async function pageIn(status: "draft" | "final") {
  vi.resetModules();
  vi.doMock("@/lib/legal", async (importOriginal) => ({
    ...(await importOriginal<typeof import("@/lib/legal")>()),
    LEGAL_STATUS: status,
    LEGAL_UPDATED: status === "final" ? "1 January 2027" : null,
  }));
  const mod = await import("./page");
  vi.doUnmock("@/lib/legal");
  return mod;
}

describe("deletion page: same draft/final behaviour as /privacy and /terms", () => {
  it("draft: draft notice at the top, items marked, not indexed, no date", async () => {
    const { default: Page, metadata } = await pageIn("draft");
    const { container } = render(<Page />);
    const notice = container.querySelector('aside[aria-label="Draft notice"]');
    expect(notice?.textContent).toMatch(/Draft for review — not yet in force\./);
    expect(notice?.textContent).toMatch(/Highlighted items are not final/);
    expect(container.querySelector("h1")?.nextElementSibling).toBe(notice);
    expect(container.querySelectorAll('mark[data-pending="legal"]').length).toBeGreaterThan(0);
    expect(metadata.robots).toEqual({ index: false, follow: false });
    expect(container.textContent).not.toMatch(/Last updated/);
  });

  it("final: no draft notice, the date instead, indexable", async () => {
    const { default: Page, metadata } = await pageIn("final");
    const { container } = render(<Page />);
    expect(container.querySelector('aside[aria-label="Draft notice"]')).toBeNull();
    expect(container.querySelector("h1")?.nextElementSibling?.textContent).toBe("Last updated: 1 January 2027");
    expect(metadata.robots).toBeUndefined();
  });

  it("the draft notice is the same element and wording as on /privacy and /terms (one shared component)", () => {
    const src = readFileSync("src/app/delete-account/page.tsx", "utf8");
    expect(src).toMatch(/<LegalStatusNotice \/>/);
    expect(src).not.toMatch(/Draft for review|Last updated/);
  });

  it("stays public: reads no session, cookie or database, and nothing redirects it", () => {
    for (const f of ["src/app/delete-account/page.tsx", "src/components/legal.tsx", "src/lib/legal.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/supabase|getUser|cookies\(|headers\(|redirect\(|"use client"|useEffect|fetch\(/);
    }
    expect(readFileSync("src/proxy.ts", "utf8")).not.toMatch(/NextResponse\.(?:redirect|rewrite)|\bredirect\(/);
  });
});
