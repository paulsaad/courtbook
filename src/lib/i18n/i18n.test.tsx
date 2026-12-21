// @vitest-environment jsdom
// H2 (Paul 21 Dec: Arabic interface required for the public launch): the language foundation.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }), usePathname: () => "/" }));
import { dirOf, enabledLocales, pickLocale } from "./config";
import { en } from "./messages/en";
import { ar } from "./messages/ar";
import { translator } from "./messages";
import { LocaleProvider } from "./I18nProvider";
import LanguageSwitch from "./LanguageSwitch";
afterEach(() => { cleanup(); refresh.mockReset(); document.cookie = "ms_lang=; max-age=0; path=/"; });

describe("languages offered", () => {
  it("English only unless NEXT_PUBLIC_LOCALES names Arabic; unknown names ignored; English always first", () => {
    expect(enabledLocales(undefined)).toEqual(["en"]);
    expect(enabledLocales("")).toEqual(["en"]);
    expect(enabledLocales("ar")).toEqual(["en", "ar"]);
    expect(enabledLocales("en,ar,fr")).toEqual(["en", "ar"]);
  });
  it("the cookie is used only for an offered language", () => {
    expect(pickLocale("ar", ["en"])).toBe("en");
    expect(pickLocale("ar", ["en", "ar"])).toBe("ar");
    expect(pickLocale("xx", ["en", "ar"])).toBe("en");
    expect(pickLocale(undefined, ["en", "ar"])).toBe("en");
  });
  it("Arabic is right to left", () => { expect(dirOf("ar")).toBe("rtl"); expect(dirOf("en")).toBe("ltr"); });
});

describe("messages", () => {
  it("Arabic has every English key, none empty, the same {placeholders}", () => {
    expect(Object.keys(ar).sort()).toEqual(Object.keys(en).sort());
    for (const [k, v] of Object.entries(en)) {
      expect(ar[k as keyof typeof en].trim()).not.toBe("");
      expect((ar[k as keyof typeof en].match(/\{\w+\}/g) ?? []).sort()).toEqual((v.match(/\{\w+\}/g) ?? []).sort());
    }
  });
  it("t fills placeholders", () => {
    expect(translator("en")("nav.unread", { label: "Messages", n: 3 })).toBe("Messages, 3 unread");
    expect(translator("ar")("nav.unread", { label: "الرسائل", n: 3 })).toBe("الرسائل، 3 غير مقروءة");
  });
});

describe("language switch", () => {
  it("nothing shown where only English is offered (production today)", () => {
    const { container } = render(<LocaleProvider locale="en"><LanguageSwitch offered={["en"]} className="x" /></LocaleProvider>);
    expect(container.innerHTML).toBe("");
  });
  it("choosing Arabic stores the choice, turns the page right to left and reloads the server parts", () => {
    render(<LocaleProvider locale="en"><LanguageSwitch offered={["en", "ar"]} /></LocaleProvider>);
    expect(screen.getByRole("button", { name: "English" }).getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(screen.getByRole("button", { name: "العربية" }));
    expect(document.cookie).toContain("ms_lang=ar");
    expect(document.documentElement.dir).toBe("rtl");
    expect(document.documentElement.lang).toBe("ar");
    expect(refresh).toHaveBeenCalledTimes(1);
  });
});

// Right-to-left layout: the website uses logical spacing and position classes, so the same markup mirrors itself.
// A physical left/right class would stay on the wrong side in Arabic. Centering (left-1/2, -translate-x-1/2) is allowed.
describe("layout classes are direction-neutral", () => {
  const files: string[] = [];
  const walk = (d: string) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) walk(p); else if (/\.tsx$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
  walk("src");
  const PHYSICAL = /(?<![\w/-])(?:[a-z0-9-]+:)*-?(?:m[lr]|p[lr]|border-[lr]|rounded-[lr])-[\w[.]|(?<![\w/-])(?:[a-z0-9-]+:)*text-(?:left|right)\b|(?<![\w/-])(?:[a-z0-9-]+:)*-?(?:left|right)-(?!1\/2)[\d[]/;
  it("no physical left/right spacing, alignment or position class in any component", () => {
    const hits = files.flatMap((f) => readFileSync(f, "utf8").split("\n").map((l, i) => [f, i + 1, l] as const)
      .filter(([, , l]) => /className|class=|"|`/.test(l) && PHYSICAL.test(l)).map(([f, n, l]) => `${f}:${n}: ${l.trim().slice(0, 120)}`));
    expect(hits).toEqual([]);
  });
});
