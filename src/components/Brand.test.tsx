// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { render } from "@testing-library/react";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

vi.mock("next/image", () => ({ default: (p: Record<string, unknown>) => { const { priority, ...rest } = p; void priority; return <img {...(rest as object)} />; } }));
const { BrandBanner, BrandLogoLight, Emblem, Wordmark } = await import("./Brand");
const sha = (f: string) => createHash("sha256").update(readFileSync(f)).digest("hex");

/**
 * #190: the website uses the approved MatchSlot package (3 Dec) as it is. The marks are the package's own files, byte
 * for byte (the hashes of the approved originals); the palette and background match the app's (mobile/lib/theme.ts).
 */
describe("MatchSlot brand on the website (approved package)", () => {
  it("the marks and favicons are the approved files, unaltered", () => {
    expect(sha("public/brand/matchslot-website-a.png")).toBe("e901cd27476c0a9b11340cb2cf6358aad7129781e321a998eb12f0cfc6a62b74");   // 06_Website/MatchSlot_Website_A.png
    expect(sha("public/brand/matchslot-emblem.png")).toBe("970ad062c86eabf99f39c9b096c492368dc0cc9f62cd953eeff71b4ff36ead22");      // 07_Compact/MatchSlot_Emblem.png
    expect(sha("public/brand/matchslot-wordmark.png")).toBe("5c1bf1e62deaa69efa2f024e0edd919516f736fae3fc269191b245ab284d3290");     // 07_Compact/MatchSlot_Wordmark.png
    expect(sha("public/brand/matchslot-emerald-b.png")).toBe("6a8530aec6cc46c1016fd781553b28f277f8f38a2385958c3ea06171623f0df6");   // 09_Transparent/MatchSlot_Emerald_B.png
    expect(sha("public/brand/matchslot-profile-square.png")).toBe("b81b7756dd23f0f1642fbd43760462b500e89aa9dfde9e75148e5bde3934b96b"); // 11_Social/MatchSlot_Profile_Square.png
    expect(sha("src/app/favicon.ico")).toBe("45c6fca5b1cec524152b10491c3d6a98d8b773f3d734bd39198dad4d658386ce");                    // 08_Favicon/MatchSlot_Favicon_A.ico
    expect(sha("src/app/icon.png")).toBe("c027d3ff5d8f6d90a7c53045ad00b87efc37c43636caad4943566081680e0e57");                       // 08_Favicon/MatchSlot_Favicon_A_64.png
  });
  it("the lettering is the approved image, never set as text; the marks sit on the dark emerald of their own background", () => {
    const { container } = render(<><Wordmark size={20} /><BrandBanner /><Emblem /></>);
    const imgs = [...container.querySelectorAll("img")];
    expect(imgs.map((i) => i.getAttribute("src"))).toEqual(["/brand/matchslot-emblem.png", "/brand/matchslot-wordmark.png", "/brand/matchslot-website-a.png", "/brand/matchslot-emblem.png"]);
    expect(imgs.map((i) => i.getAttribute("alt"))).toEqual(["", "MatchSlot", "MatchSlot: Find, Book, Play", ""]);
    expect(container.querySelector(".bg-night")).toBeTruthy();
    expect(container.textContent).toBe("");
  });
  it("sign-in: the transparent emerald logo (the app's sign-in logo), as an image with the product name as its text", () => {
    const { container } = render(<BrandLogoLight />);
    const img = container.querySelector("img")!;
    expect(img.getAttribute("src")).toBe("/brand/matchslot-emerald-b.png");
    expect(img.getAttribute("alt")).toBe("MatchSlot: Find, Book, Play");
  });
  it("palette: Direction A+ (Paul, 13 Dec: amendments 1 and 3), shared with the app; emerald theme colour", () => {
    const css = readFileSync("src/app/globals.css", "utf8");
    for (const [k, v] of [["paper", "#f0f3f2"], ["turf", "#063d30"], ["night", "#002a19"], ["cedar", "#d9252a"], ["signature", "#ff0000"], ["ink", "#141e19"], ["muted", "#4b5752"], ["subtle", "#626e69"], ["grid", "#e1e7e4"], ["action", "#063d30"]]) {
      expect(css).toMatch(new RegExp(`--color-${k}: ${v};`));
    }
    expect(readFileSync("src/app/manifest.ts", "utf8")).toMatch(/background_color: "#f0f3f2"[\s\S]*theme_color: "#063d30"/);
    expect(readFileSync("src/app/layout.tsx", "utf8")).toMatch(/themeColor: "#063d30"/);
  });
  it("no CourtBook mark is left (the cedar drawing)", () => {
    for (const f of ["src/components/Brand.tsx", "src/app/page.tsx", "src/app/login/LoginForm.tsx", "src/components/TabBar.tsx", "src/components/WorkNav.tsx"]) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/<Cedar\b|function Cedar/);
    }
  });
});
