// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render } from "@testing-library/react";
import { readFileSync } from "node:fs";
import DeleteAccountInfo from "./page";
import { oldHostRedirect } from "@/lib/hostRedirect";
import { legalSurfaceTarget } from "@/lib/siteSurface";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

describe("public account-deletion page (M2)", () => {
  it("does not promise a confirmation email (none is sent until the MatchSlot sender exists)", () => {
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
    expect(container.textContent).toMatch(/matchslot\.contact@gmail\.com/);
    expect(container.textContent).toMatch(/Kept without your name/);
  });
});

describe("on the legal-only site (Paul, 16 Dec)", () => {
  it("offers no profile link (there is no sign-in there); it points to the app and to e-mail", () => {
    const prev = process.env.NEXT_PUBLIC_SITE_SURFACE;
    process.env.NEXT_PUBLIC_SITE_SURFACE = "legal";
    try {
      const { container, getByTestId } = render(<DeleteAccountInfo />);
      expect(container.querySelector('a[href="/profile"]')).toBeNull();
      expect(getByTestId("legal-only-delete").textContent).toMatch(/MatchSlot app/);
      expect(container.textContent).toMatch(/matchslot\.contact@gmail\.com/);
    } finally { if (prev === undefined) delete process.env.NEXT_PUBLIC_SITE_SURFACE; else process.env.NEXT_PUBLIC_SITE_SURFACE = prev; }
    cleanup();
    const { container } = render(<DeleteAccountInfo />);
    expect(container.querySelector('a[href="/profile"]')).not.toBeNull();   // the normal website keeps the link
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
    expect(notice?.textContent).toMatch(/Draft for review, not yet in force\./);
    expect(notice?.textContent).toMatch(/Highlighted items are not final/);
    expect(container.querySelector("h1")?.nextElementSibling).toBe(notice);
    // 19 Dec interim: the deletion page has no marked item left; the draft notice alone says it is not in force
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
    // the proxy's only redirect is the rebrand's old-address move (lib/hostRedirect.ts): never on the site's own address
    const proxy = readFileSync("src/proxy.ts", "utf8");
    // two redirects: the rebrand's old-address move, and the legal-only surface (WS8), which never moves this page
    expect(proxy.match(/NextResponse\.(?:redirect|rewrite)|\bredirect\(/g)).toEqual(["NextResponse.redirect", "NextResponse.redirect"]);
    expect(proxy).toMatch(/return to \? NextResponse\.redirect\(new URL\(to, request\.url\), 307\) : NextResponse\.next\(\);/);
    expect(legalSurfaceTarget("/delete-account")).toBeNull();
    expect(proxy).toMatch(/if \(moved\) return NextResponse\.redirect\(moved, 308\);/);
    const env = { CANONICAL_ORIGIN: "https://matchslot.app", OLD_HOSTS: "courtbook-three.vercel.app" };
    for (const host of ["matchslot.app", "staging.matchslot.app"]) {
      expect(oldHostRedirect({ method: "GET", host, pathname: "/delete-account", search: "" }, env)).toBeNull();
    }
  });
});
