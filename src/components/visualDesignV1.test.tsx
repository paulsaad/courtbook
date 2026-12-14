// @vitest-environment jsdom
/**
 * Website visual design v1 (approved by Paul, 4 Dec; standards v1.2). The canonical emblem, the identity rules and the
 * corrected wording the review asked for (under-18 retention; Sign out vs destructive).
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import sharp from "sharp";

vi.mock("next/image", () => ({ default: (p: Record<string, unknown>) => { const { priority, ...rest } = p; void priority; return <img {...(rest as object)} />; } }));
vi.mock("next/link", () => ({ default: ({ children, href, ...rest }: { children: React.ReactNode; href: string }) => <a href={href} {...rest}>{children}</a> }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ replace: vi.fn(), refresh: vi.fn() }) }));
vi.mock("@/lib/supabase/client", () => ({ createClient: () => ({ rpc: async () => ({ error: null }) }) }));
afterEach(cleanup);

const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

describe("the canonical standalone emblem (one for light grounds, one for dark; shared with the app)", () => {
  it("is exactly these files", () => {
    expect(sha("public/brand/matchslot-emblem-light.png")).toBe("06235053edea4b369f4d01890391327adc4153c2ef5b6ee100458ef8c2b02b53");
    expect(sha("public/brand/matchslot-emblem-dark.png")).toBe("cca582e3502a4019b86c9ba8709d7be197b874bb6b08de0e061ae2817cf6053b");
    expect(sha("public/brand/matchslot-white-a.png")).toBe("3803863dc110419e247c767eead3431eab7d1bf1cf422fdfccb9395a941464c4");   // 09_Transparent/MatchSlot_White_A.png
  });
  it.each([
    ["public/brand/matchslot-emblem-light.png", "public/brand/matchslot-emerald-b.png", 1069],
    ["public/brand/matchslot-emblem-dark.png", "public/brand/matchslot-white-a.png", 1068],
  ])("%s is the emblem region of %s, every pixel unchanged (no redraw, resize or recolour)", async (emblem, logo, width) => {
    const e = await sharp(emblem).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    expect([e.info.width, e.info.height]).toEqual([width, 906]);
    const region = await sharp(logo).ensureAlpha().extract({ left: 89, top: 35, width, height: 906 }).raw().toBuffer();
    expect(Buffer.compare(e.data, region)).toBe(0);
  });
  it("the interface uses the standalone emblem, never an app icon, tile or rounded square", async () => {
    const { EmblemMark, HomeLockup, BarLockup } = await import("./Brand");
    const { container } = render(<><EmblemMark height={78} tone="light" /><HomeLockup /><BarLockup /></>);
    const imgs = [...container.querySelectorAll("img")];
    // Direction A+ (amendment 6): Home and the desktop bar both carry the light emblem at 64 on the light page
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["/brand/matchslot-emblem-light.png", "/brand/matchslot-emblem-light.png", "/brand/matchslot-emblem-light.png"]);
    expect(imgs.map((i) => [i.getAttribute("width"), i.getAttribute("height")])).toEqual([["92", "78"], ["76", "64"], ["76", "64"]]);   // original proportions
    for (const i of imgs) expect(i.className).not.toMatch(/rounded/);
    expect(container.textContent).toContain("MatchSlot");
    expect(screen.getByText("Find, book, play")).toBeTruthy();   // a11y (WS11): read from visually hidden text, not aria-label on a span
  });
});

describe("18+ and under 18 (corrected retention wording)", () => {
  it("under 18: says the answer is not recorded and that the sign-in account stays until deleted, with the way to delete it", async () => {
    const { default: AgeForm } = await import("@/app/age/AgeForm");
    render(<AgeForm next="/" email="a@b.test" />);
    expect(screen.getByText(/Signed in as/)).toBeTruthy();
    fireEvent.click(screen.getByText("No, I am under 18"));
    expect(screen.getByText(/We did not record this answer\. The account you signed in with \(your email address\) stays until you delete it\./)).toBeTruthy();
    expect(screen.queryByText(/Nothing about you was saved/)).toBeNull();
    expect(screen.getByText("Delete my account").getAttribute("href")).toBe("/profile#account");
    expect(screen.getByText("Sign out").className).toMatch(/btn-signout/);
    expect(screen.getByRole("navigation", { name: "Legal" })).toBeTruthy();
  });
});

describe("red roles (standards v1.2)", () => {
  const css = readFileSync("src/app/globals.css", "utf8");
  it("Sign out: red text and outline on white; destructive: error red; one selected chip style: emerald tint (A+)", () => {
    expect(css).toMatch(/\.btn-signout \{ background: #fff; color: var\(--color-cedar\); border: 1px solid var\(--color-cedar\); \}/);
    expect(css).toMatch(/\.btn-danger \{ background: #fff; color: var\(--color-danger\); border: 1px solid var\(--color-danger\); \}/);
    expect(css).toMatch(/\.chip-on \{ background: var\(--color-turf-soft\); color: var\(--color-turf-ink\);/);
  });
  it("Profile: Sign out is the outlined button; Delete account uses error red with an icon and the word Permanent", () => {
    const form = readFileSync("src/app/profile/ProfileForm.tsx", "utf8"), del = readFileSync("src/app/profile/DeleteAccount.tsx", "utf8");
    expect(form).toMatch(/<button className="btn btn-signout[^"]*">Sign out<\/button>/);
    expect(form).toMatch(/<section id="account"/);
    expect(del).toMatch(/text-danger">Delete account<\/h3>/);
    expect(del).toMatch(/>Permanent</);
    expect(del).not.toMatch(/bg-cedar/);
  });
});
