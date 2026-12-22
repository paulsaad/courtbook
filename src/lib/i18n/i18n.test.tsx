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

// H2: one Arabic vocabulary for the website and the app. The website's own catalogue (ar-web.json) holds only text the
// app's catalogue (mobile/lib/i18n/ar.json, Aux) lacks; navigation words equal the app's.
import { makeTranslator } from "./catalogue";
import { translateTree } from "./DomTranslator";
import APP from "../../../mobile/lib/i18n/ar.json";
import WEB from "./ar-web.json";
describe("shared catalogue", () => {
  const app = APP as Record<string, string>, web = WEB as Record<string, string>;
  it("no website entry repeats or contradicts an app entry; navigation words equal the app's", () => {
    expect(Object.keys(web).filter((k) => k in app)).toEqual([]);
    for (const [en, key] of [["Home", "nav.home"], ["Courts", "nav.courts"], ["Games", "nav.games"], ["Bookings", "nav.bookings"],
      ["Profile", "nav.profile"], ["Notifications", "nav.notifications"], ["Messages", "nav.messages"]] as const) expect(ar[key]).toBe(app[en]);
  });
  it("every entry keeps its {gaps}; no Latin words left in an Arabic text except brand and service names", () => {
    for (const [en, a] of Object.entries(web)) {
      expect((a.match(/\{\d+\}/g) ?? []).sort()).toEqual((en.match(/\{\d+\}/g) ?? []).sort());
      expect(a.replace(/MatchSlot|Google Maps|Google|WhatsApp|Instagram|CSV|Enter|English|\/bookings\/|\{\d+\}/g, "")).not.toMatch(/[A-Za-z]{3,}/);
    }
  });
  it("the page is translated in place: text and labels, gaps filled, user content (translate=no) and form values untouched", () => {
    const t = makeTranslator(web, app);
    document.body.innerHTML = `<main><h1>Find your playing level</h1><p>Free cancellation until Fri 14:00</p>
      <input placeholder="Search" value="Search"><div translate="no">Search</div><p data-no-translate>Retry</p><p>Unknown words stay</p></main>`;
    const textBefore = document.querySelector("h1")!.firstChild;
    translateTree(document.body, t);
    expect(document.querySelector("h1")!.textContent).toBe(web["Find your playing level"]);
    expect(document.querySelector("h1")!.firstChild).toBe(textBefore);                       // the same node, changed in place
    expect(document.querySelector("main p")!.textContent).toBe("إلغاء مجاني حتى الجمعة 14:00".replace("الجمعة", app["Fri"] ?? "Fri"));
    expect(document.querySelector("input")!.getAttribute("placeholder")).toBe(web["Search"] ?? app["Search"]);
    expect((document.querySelector("input") as HTMLInputElement).value).toBe("Search");
    expect(document.querySelector("[translate=no]")!.textContent).toBe("Search");
    expect(document.querySelector("[data-no-translate]")!.textContent).toBe("Retry");
    expect([...document.querySelectorAll("main p")].pop()!.textContent).toBe("Unknown words stay");
  });
  it("a text box: its placeholder and label are translated, what the person typed is not", () => {
    const t = makeTranslator(web, app);
    document.body.innerHTML = `<form><textarea placeholder="Message" aria-label="Message">Reason</textarea><div translate="no"><textarea placeholder="Message"></textarea></div></form>`;
    translateTree(document.body, t);
    const [a, b] = document.querySelectorAll("textarea");
    expect(a.getAttribute("placeholder")).toBe(app["Message"]);
    expect(a.getAttribute("aria-label")).toBe(app["Message"]);
    expect(a.textContent).toBe("Reason");
    expect(b.getAttribute("placeholder")).toBe("Message");
  });
});
describe("patterns never half-translate a sentence", () => {
  it("a short connective pattern is not used, and a gap never holds a sentence", () => {
    const t = makeTranslator({ "{0} and {1}": "{0} و{1}", "Pay {0} at the club": "ادفع {0} في النادي", "Back to {0}": "عودة إلى {0}" });
    expect(t.translate("Fill your courts, keep the desk in one calendar, and bring your players with you.")).toBe("Fill your courts, keep the desk in one calendar, and bring your players with you.");
    expect(t.translate("Back to home")).toBe("Back to home");
    expect(t.translate("Pay $30 at the club")).toBe("ادفع $30 في النادي");
    expect(t.translate("Pay the court price you agreed with the owner at the club")).toBe("Pay the court price you agreed with the owner at the club");
  });
});
describe("a pattern whose gaps split words", () => {
  it("'{0} {1}{2} free' does not turn 'Independent, and free' into half Arabic", () => {
    const t = makeTranslator({ "{0} {1}{2} free": "{0} {1}{2} متاحة" });
    expect(t.translate("Independent, and free")).toBe("Independent, and free");
    expect(t.translate("Court 12 free")).toBe("Court 12 متاحة");
  });
});
describe("gaps translated in turn (app parity, Aux a5f4c1be)", () => {
  const t = makeTranslator({ "Withdrawn{0}{1}": "مسحوبة{0}{1}", "by {0}": "بواسطة {0}", "Padel": "بادل", "{0} courts open": "ملاعب {0} مفتوحة", "Call {0} now": "اتصل بـ {0} الآن" });
  it("a gap holding a fragment is translated by a short pattern; the short pattern alone is never used", () => {
    expect(t.translate("Withdrawn by Rana")).toBe("مسحوبة بواسطة Rana");
    expect(t.translate("by Rana")).toBe("by Rana");
  });
  it("a lower-case sport in a gap finds its capitalised entry", () => {
    expect(t.translate("padel courts open")).toBe("ملاعب بادل مفتوحة");
  });
  it("an isolated phone or e-mail run is a value, not English", () => {
    expect(t.translate("Call \u2066rana@example.com\u2069 now")).toBe("اتصل بـ \u2066rana@example.com\u2069 الآن");
  });
});

describe("place names (ar-places.json, from the database seed: governorates, districts, seeded towns)", () => {
  it("whole names only, never a key of the app or website catalogue, every value Arabic", async () => {
    const places = (await import("./ar-places.json")).default as Record<string, string>;
    const app = (await import("../../../mobile/lib/i18n/ar.json")).default as Record<string, string>;
    const web = (await import("./ar-web.json")).default as Record<string, string>;
    expect(Object.keys(places).length).toBeGreaterThan(2700);
    expect(Object.keys(places).filter((k) => k in app || k in web)).toEqual([]);
    expect(Object.entries(places).filter(([k, v]) => /\{\d+\}/.test(k) || !/[\u0600-\u06FF]/.test(v))).toEqual([]);
    expect(places["Mount Lebanon"]).toBe("جبل لبنان");
    expect(places["Minieh–Danniyeh"]).toBe("المنية - الضنية");
  });
});

describe("patterns that would take part of another sentence (22 Dec, Arabic page scan)", () => {
  const t = makeTranslator({ "{0}{1} booking{2}{3}{4}": "{0}{1} حجز{3}{4}", "{0} game": "مباراة {0}", "{0} paid": "دُفع {0}",
    "{0} spots left": "بقي {0} أماكن", "{0} {1} left": "بقي {0} {1}", "Padel": "بادل", "spots": "أماكن", "Add booking {0}": "أضف حجزاً {0}" });
  it("a pattern that starts with two gaps side by side is not used on its own", () => {
    expect(t.translate("Add booking Padel 1 08:00")).toBe("أضف حجزاً Padel 1 08:00");
  });
  it("a one-word pattern needs its gap in Arabic or a plain value", () => {
    expect(t.translate("Padel game")).toBe("مباراة بادل");
    expect(t.translate("‹ Find a game")).toBe("‹ Find a game");
    expect(t.translate("Rana paid")).toBe("دُفع Rana");
  });
  it("a gap that opens the pattern does not take a list of fields", () => {
    expect(t.translate("3 spots left")).toBe("بقي 3 أماكن");
    expect(t.translate("Padel, Wednesday 30 December, 09:00, 3 spots left")).toBe("Padel, Wednesday 30 December, 09:00, 3 spots left");
  });
  it("the longest fixed text wins, not the pattern with the most gaps", () => {
    expect(t.translate("Add booking Tennis 2 10:30")).toBe("أضف حجزاً Tennis 2 10:30");
  });
});

describe("a sentence drawn in pieces, translated whole when a pattern fits", () => {
  it("'{sport} level' drawn as 'Padel' + ' level' reads مستوى بادل", () => {
    const app = APP as Record<string, string>, web = WEB as Record<string, string>;
    const t = makeTranslator(web, app);
    document.body.innerHTML = "<h2></h2>";
    const h = document.querySelector("h2")!; h.append("Padel", " level");
    translateTree(document.body, t);
    expect(h.textContent).toBe(app["{0} level"].replace("{0}", app["Padel"]));
  });
});
