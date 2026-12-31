// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, render, within } from "@testing-library/react";
import { readFileSync } from "node:fs";
import SupportPage, { metadata } from "./page";
import { CONTACT_EMAIL, LEGAL_LINKS } from "@/lib/legal";
import { oldHostRedirect } from "@/lib/hostRedirect";
import { legalSurfaceTarget } from "@/lib/siteSurface";

vi.mock("next/link", () => ({ default: ({ href, children, ...p }: { href: string; children: React.ReactNode }) => <a href={href} {...p}>{children}</a> }));
afterEach(cleanup);

describe("public support page (App Store Support URL)", () => {
  it("gives the existing contact address as a mail link", () => {
    const { container } = render(<SupportPage />);
    expect(container.querySelectorAll("h1")).toHaveLength(1);
    const mail = within(container).getByRole("link", { name: CONTACT_EMAIL });
    expect(mail.getAttribute("href")).toBe(`mailto:${CONTACT_EMAIL}`);
  });

  it("links to Privacy, Terms and Account Deletion", () => {
    const { container } = render(<SupportPage />);
    const nav = within(container.querySelector('nav[aria-label="Legal"]') as HTMLElement);
    expect(LEGAL_LINKS.map((l) => l.href)).toEqual(["/privacy", "/terms", "/delete-account"]);
    for (const l of LEGAL_LINKS) expect(nav.getByRole("link", { name: l.label }).getAttribute("href")).toBe(l.href);
  });

  it("invents nothing: no other link, address, phone number or response time", () => {
    const { container } = render(<SupportPage />);
    const hrefs = [...container.querySelectorAll("a")].map((a) => a.getAttribute("href"));
    expect(new Set(hrefs)).toEqual(new Set(["/", `mailto:${CONTACT_EMAIL}`, ...LEGAL_LINKS.map((l) => l.href)]));
    // text nodes joined with spaces, so adjacent elements' words do not run together
    const w = document.createTreeWalker(container, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    while (w.nextNode()) parts.push(w.currentNode.textContent ?? "");
    const text = parts.join(" ");
    expect(text.match(/[\w.+-]+@[\w-]+\.[\w.]+/g)).toEqual([CONTACT_EMAIL]);
    expect(text).not.toMatch(/\+?\d[\d\s-]{6,}/);
    expect(text).not.toMatch(/\b\d+\s*(?:minutes?|hours?|days?|weeks?|business)\b|within|respond|reply|24\/7/i);
  });

  it("is public and indexable: reads no session, cookie or database", () => {
    expect(metadata.title).toBe("Support · MatchSlot");
    expect("robots" in metadata).toBe(false);
    for (const f of ["src/app/support/page.tsx", "src/components/legal.tsx", "src/lib/legal.ts"]) {
      expect(readFileSync(f, "utf8")).not.toMatch(/supabase|getUser|cookies\(|headers\(|redirect\(|"use client"|useEffect|fetch\(/);
    }
    // the proxy's only redirect is the rebrand's old-address move (lib/hostRedirect.ts): never on the site's own address
    const proxy = readFileSync("src/proxy.ts", "utf8");
    // two redirects: the rebrand's old-address move, and the legal-only surface (WS8), which never moves this page
    expect(proxy.match(/NextResponse\.(?:redirect|rewrite)|\bredirect\(/g)).toEqual(["NextResponse.redirect", "NextResponse.redirect"]);
    expect(proxy).toMatch(/return to \? NextResponse\.redirect\(new URL\(to, request\.url\), 307\) : NextResponse\.next\(\);/);
    expect(legalSurfaceTarget("/support")).toBeNull();
    expect(proxy).toMatch(/if \(moved\) return NextResponse\.redirect\(moved, 308\);/);
    const env = { CANONICAL_ORIGIN: "https://matchslot.app", OLD_HOSTS: "courtbook-three.vercel.app" };
    for (const host of ["matchslot.app", "staging.matchslot.app"]) {
      expect(oldHostRedirect({ method: "GET", host, pathname: "/support", search: "" }, env)).toBeNull();
    }
  });

  it("no accessibility violations (axe-core)", async () => {
    render(<SupportPage />);
    const axe = (await import("axe-core")).default;
    const r = await axe.run(document.body, { rules: { "color-contrast": { enabled: false } } });
    expect(r.violations.map((v) => `${v.id}: ${v.nodes.length}`)).toEqual([]);
  });
});
