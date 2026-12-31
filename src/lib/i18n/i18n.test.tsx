// @vitest-environment jsdom
// H2 (Paul 21 Dec: Arabic interface required for the public launch): the language foundation.
import { afterEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { existsSync, readFileSync, readdirSync, statSync } from "node:fs";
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
import { isolateRuns, makeTranslator, RUN_SOURCE, runSpans } from "./catalogue";
import { agreeNumbers } from "./numbers";
import { arabicDuration } from "./durations";
import { translateTree } from "./DomTranslator";
import APP from "../../../mobile/lib/i18n/ar.json";
import WEB from "./ar-web.json";
describe("shared catalogue", () => {
  const app = APP as Record<string, string>, web = WEB as Record<string, string>;
  it("no website entry repeats or contradicts an app entry; navigation words equal the app's", () => {
    expect(Object.keys(web).filter((k) => k in app)).toEqual([]);
    for (const [en, key] of [["Home", "nav.home"], ["Courts", "nav.courts"], ["Games", "nav.games"], ["Bookings", "nav.bookings"],
      ["Notifications", "nav.notifications"], ["Messages", "nav.messages"]] as const) expect(ar[key]).toBe(app[en]);
    // the Profile tab uses the app's short tab word (Aux 86e87b9b: "الملف الشخصي" was cut in a five-tab bar)
    const appTabs = readFileSync(join(process.cwd(), "mobile/lib/i18n/index.ts"), "utf8");
    expect(appTabs).toMatch(/TAB_SHORT_AR[^=]*=\s*\{\s*Profile:\s*"حسابي"/);
    expect(ar["nav.profile"]).toBe("حسابي");
  });
  it("every entry keeps its {gaps}; no Latin words left in an Arabic text except brand and service names", () => {
    for (const [en, a] of Object.entries(web)) {
      expect((a.match(/\{\d+\}/g) ?? []).sort()).toEqual((en.match(/\{\d+\}/g) ?? []).sort());
      expect(a.replace(/MatchSlot|Apple|Google Maps|Google|WhatsApp|Instagram|CSV|Enter|English|\/bookings\/|\{\d+\}/g, "")).not.toMatch(/[A-Za-z]{3,}/);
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
    const places = (await import("../../../mobile/lib/i18n/ar-places.json")).default as Record<string, string>;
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

describe("times, ranges and amounts read left to right in Arabic (23 Dec; the app's rule, Aux 86e87b9b)", () => {
  const L = "\u2066", R = "\u2069";
  it("the website's pattern is the app's, character for character", () => {
    const appSrc = readFileSync(join(process.cwd(), "mobile/lib/i18n/index.ts"), "utf8");
    const m = /const RUN = \/(.+)\/g;/.exec(appSrc);
    expect(m && m[1]).toBe(RUN_SOURCE);
  });
  it("time ranges, number ranges and dollar amounts are isolated; years, dates and isolated runs are not", () => {
    expect(isolateRuns("الأربعاء 17:00–18:30")).toBe(`الأربعاء ${L}17:00–18:30${R}`);
    expect(isolateRuns("المستويات 2–4")).toBe(`المستويات ${L}2–4${R}`);
    expect(isolateRuns("ادفع $1,250.50")).toBe(`ادفع ${L}$1,250.50${R}`);
    expect(isolateRuns("(08:00–23:00)")).toBe(`(${L}08:00–23:00${R})`);
    expect(isolateRuns("من $15–99/h")).toBe(`من ${L}$15–99${R}/h`);                   // a price range is one run
    expect(isolateRuns("$15–$99")).toBe(`${L}$15–$99${R}`);
    expect(isolateRuns("2026–2027")).toBe("2026–2027");
    expect(isolateRuns("الأربعاء 30 كانون الأول")).toBe("الأربعاء 30 كانون الأول");
    expect(isolateRuns(`${L}+961 3 123–456${R}`)).toBe(`${L}+961 3 123–456${R}`);
    const once = isolateRuns("17:00–18:30, $5"); expect(isolateRuns(once)).toBe(once);   // idempotent
  });
  it("in the page: a bare time range is isolated, a translated sentence too, user content never", () => {
    const t = makeTranslator(WEB as Record<string, string>, APP as Record<string, string>);
    document.body.innerHTML = `<main><span id="a">17:00–18:30</span><p id="b">$21.00</p><p id="c" translate="no">17:00–18:30</p></main>`;
    translateTree(document.body, t);
    expect(document.getElementById("a")!.textContent).toBe(`${L}17:00–18:30${R}`);
    expect(document.getElementById("b")!.textContent).toBe(`${L}$21.00${R}`);
    expect(document.getElementById("c")!.textContent).toBe("17:00–18:30");
    const before = document.body.innerHTML; translateTree(document.body, t); expect(document.body.innerHTML).toBe(before);
  });
  it("a range React draws as separate text nodes ({open}–{close}) is marked at its first and last character", () => {
    const t = makeTranslator(WEB as Record<string, string>, APP as Record<string, string>);
    document.body.innerHTML = "<p id=r></p><p id=s></p>";
    const r = document.getElementById("r")!; r.append("Batroun · ", "08:00", "–", "23:00", " · ", "$15");
    const nodes = Array.from(r.childNodes);
    translateTree(document.body, t);
    expect(Array.from(r.childNodes)).toEqual(nodes);                                         // the same nodes, changed in place
    expect(r.textContent).toBe(`Batroun · ${L}08:00–23:00${R} · ${L}$15${R}`);
    expect(nodes[1].nodeValue).toBe(`${L}08:00`); expect(nodes[3].nodeValue).toBe(`23:00${R}`);
    const s2 = document.getElementById("s")!; s2.append("08:00", document.createElement("br"), "–23:00");
    translateTree(document.body, t);
    expect(s2.textContent).toBe("08:00–23:00");                                              // an element between breaks the run
    const again = document.body.innerHTML; translateTree(document.body, t); expect(document.body.innerHTML).toBe(again);
    expect(runSpans(`${L}08:00–23:00${R} and 09:00–10:00`)).toEqual([[18, 29]]);
  });
  it("an amount drawn after its label (\" · fee $\" + \"1.50\") is translated first, then marked", () => {
    const t = makeTranslator(WEB as Record<string, string>, APP as Record<string, string>);
    document.body.innerHTML = "<div id=f></div>";
    const f = document.getElementById("f")!; f.append("2 courts", " · fee $", "1.50");
    translateTree(document.body, t);
    expect(f.textContent).toBe(`${agreeNumbers(t.translate("2 courts"))} · ${(WEB as Record<string, string>)["· fee $"].replace(/^· /, "").replace(/\$$/, "")}${L}$1.50${R}`);
  });
  it("Thursday is a day name inside a list of values, like the others", () => {
    const t = makeTranslator(WEB as Record<string, string>, APP as Record<string, string>);
    const app = APP as Record<string, string>;
    expect(t.translate("Padel 1, Thursday 31 Dec, 09:00–10:00")).toBe(`Padel 1, ${app["Thursday"]} 31 ${app["Dec"]}, 09:00–10:00`);
  });
});

describe("Arabic typography (23 Dec, Paul: IBM Plex Sans Arabic for website and app; Inter for English and the brand)", () => {
  const css = readFileSync(join(process.cwd(), "src/app/globals.css"), "utf8");
  const layout = readFileSync(join(process.cwd(), "src/app/layout.tsx"), "utf8");
  it("Arabic pages use IBM Plex Sans Arabic first (the four weights), self-hosted; English pages keep Inter first", () => {
    for (const w of [400, 500, 600, 700]) expect(layout).toContain(`import "@fontsource/ibm-plex-sans-arabic/${w}.css";`);
    expect(css).toMatch(/html\[lang="ar"\]\s*\{\s*--font-sans:\s*"IBM Plex Sans Arabic", "Inter Variable"/);
    expect(css + layout).not.toMatch(/noto-sans-arabic|Noto Sans Arabic/);
    expect(css).toMatch(/--font-sans:\s*"Inter Variable",/);
    expect(css + layout).not.toMatch(/fonts\.googleapis|fonts\.gstatic/);
  });
  it("letter spacing is off on Arabic pages; the brand mark keeps Inter and reads left to right", () => {
    expect(css).toMatch(/html\[lang="ar"\] body :not\(\.font-brand, \.font-brand \*\) \{ letter-spacing: normal; \}/);
    const brand = readFileSync(join(process.cwd(), "src/components/Brand.tsx"), "utf8");
    expect((brand.match(/font-brand[^"`]*font-\[700\][^>]*>MatchSlot/g) ?? []).length).toBe(3);
    expect(brand).toMatch(/<span dir="ltr" className=\{`font-brand whitespace-nowrap font-semibold uppercase/);
  });
});

describe("financial words, website and app (Paul, 23 Dec; the app's test holds the same rules for its catalogue)", () => {
  const web = WEB as Record<string, string>, app = APP as Record<string, string>;
  it("the website's sentences name the amounts with Paul's words: إجمالي الإيرادات, المحصّل, المتبقي للتحصيل, الصندوق", () => {
    const off: string[] = [];
    for (const [en, ar] of Object.entries(web)) {
      if (/\b(still owed|outstanding)\b/i.test(en) && !/what is owed|owes/i.test(en) && !/متبقية? للتحصيل/.test(ar)) off.push(`still owed: ${en}`);
      if (/\b(cash|card) received\b/i.test(en) && !ar.includes("المحصّل")) off.push(`received: ${en}`);
      if (/^Earned|: earned |“Earned”/.test(en) && !ar.includes("إجمالي")) off.push(`earned: ${en}`);
      if (/\bdrawer/i.test(en) && !/صندوق/.test(ar)) off.push(`drawer: ${en}`);
      if (/\brefund/i.test(en) && !/ست[ُ]?رد/.test(ar)) off.push(`refund: ${en}`);
    }
    expect(off).toEqual([]);
  });
  it("never المكسب, المقبوض, المستلم, ما زال مستحقاً or the other spelling المحصَّل; the drawer is never درج (website)", () => {
    const all = Object.values(web).join("\n");
    expect(all).not.toMatch(/مكسب|يُكسب|المستلم|المقبوض|ما زال مستحقاً|المحصَّل/);
    expect(all).not.toMatch(/(?<![\u0621-\u064A\u064B-\u0652])(لل|ال)?درج(ي|ك|ه|اً)?(?![\u0621-\u064A])/);
  });
  it("the shared labels the website shows from the app's catalogue are Paul's", () => {
    expect([app["Earned"], app["Collected"], app["Still owed"], app["My cash drawer"], app["Money"]]).toEqual(["إجمالي الإيرادات", "المحصّل", "المتبقي للتحصيل", "صندوقي", "المالية"]);
    expect(web["Your cash drawer"]).toBe("صندوقك");
    expect(web["to collect {0}"]).toBe("المتبقي للتحصيل {0}");
  });
  it("the admin's payout column is not a customer's debt: 'Not yet paid out', not the app's 'Outstanding'", () => {
    const src = readFileSync(join(process.cwd(), "src/components/PaymentsDashboard.tsx"), "utf8");
    expect(src).not.toMatch(/>Outstanding</);
    expect(web["Not yet paid out"]).toBe("لم يُدفع للنادي بعد");
  });
});

describe("Arabic number agreement on the website (Paul, 23 Dec: \"21 درساً\"): the app's own module", () => {
  const L = "\u2066", R = "\u2069";
  it("the website's numbers.ts is the app's file, byte for byte", () => {
    expect(existsSync(join(process.cwd(), "src/lib/i18n/numbers.ts"))).toBe(true);
    expect(readFileSync(join(process.cwd(), "src/lib/i18n/numbers.ts"), "utf8")).toBe(readFileSync(join(process.cwd(), "mobile/lib/i18n/numbers.ts"), "utf8"));
  });
  it("in the page: counts agree, times and amounts are left alone and still read left to right", () => {
    const t = makeTranslator(WEB as Record<string, string>, APP as Record<string, string>);
    document.body.innerHTML = `<p id=a>21 درس</p><p id=b>2 ملعب</p><p id=c>1 حجز</p><p id=d>$21 · 17:00–18:30</p><button id=e aria-label="11 ملعب متاح"></button>`;
    translateTree(document.body, t);
    const tx = (id: string) => document.getElementById(id)!.textContent;
    expect([tx("a"), tx("b"), tx("c")]).toEqual(["21 درساً", "ملعبين", "حجز واحد"]);
    expect(tx("d")).toBe(`${L}$21${R} · ${L}17:00–18:30${R}`);
    const before = document.body.innerHTML; translateTree(document.body, t); expect(document.body.innerHTML).toBe(before);
  });
});

describe("hours and per-hour prices (24 Dec, WS10; durations in words 28 Dec, Paul after the iPhone C2 check)", () => {
  const app = APP as Record<string, string>, web = WEB as Record<string, string>;
  const t = makeTranslator(web, app);
  it("durations drawn '1 h', '1 h 30', '1 h 30 min' read in words; prices '$15–99/h' keep '/س'", () => {
    expect(t.translate("1 h")).toBe("ساعة");
    expect(t.translate("1 h 30")).toBe("ساعة ونصف");
    expect(t.translate("1 h 30 min")).toBe("ساعة ونصف");   // before the catalogue's "{0} h {1} min"
    expect(t.translate("2 h")).toBe("ساعتان");
    expect(t.translate("2 h 15 min")).toBe("ساعتان و15 دقيقة");
    expect(t.translate("3 h")).toBe("3 ساعات");
    expect(t.translate("$15–99/h")).toBe("$15–99/س");
    for (const s of ["1 h", "1 h 30", "2 h 30", "3 h 30", "11 h", "1 h 15", "1 h 10"]) expect(t.translate(s)).not.toMatch(/[A-Za-z]|س(?![\u0600-\u06FF])/);
  });
  it("inside a sentence's gap: '1 h to 3 h' reads ساعة إلى 3 ساعات", () => {
    expect(t.translate("1 h to 3 h")).toBe("ساعة إلى 3 ساعات");
  });
  it("never touches a word that merely contains h, or English left around it", () => {
    expect(t.translate("Ahmad h")).toBe("Ahmad h");
    expect(t.translate("1 h of fun")).toBe("1 h of fun");
    expect(t.translate("hh")).toBe("hh");
  });
  it("in the page, the same words as the app draws them (its number agreement runs on both)", () => {
    document.body.innerHTML = `<p id=a>1 h 30</p><p id=b>1 h 15</p><p id=c>11 h</p><p id=d>2 h</p><p id=e>30 min</p>`;
    translateTree(document.body, t);
    const tx = (id: string) => document.getElementById(id)!.textContent;
    // no tanween on a duration (Paul, 28 Dec)
    expect([tx("a"), tx("b"), tx("c"), tx("d"), tx("e")]).toEqual(["ساعة ونصف", "ساعة و15 دقيقة", "11 ساعة", "ساعتان", "30 دقيقة"]);
  });
});

describe("arabicDuration: the app's function and Paul's words (aux-130 c706521a)", () => {
  // the app's own table (mobile/__tests__/arBookingSummary130.test.tsx), unchanged
  it.each([
    [60, "ساعة"], [90, "ساعة ونصف"], [120, "ساعتان"], [150, "ساعتان ونصف"], [180, "3 ساعات"], [210, "3 ساعات ونصف"],
    [240, "4 ساعات"], [480, "8 ساعات"], [600, "10 ساعات"], [660, "11 ساعة"],
    [75, "ساعة و15 دقيقة"], [105, "ساعة و45 دقيقة"], [135, "ساعتان و15 دقيقة"], [70, "ساعة و10 دقائق"],
    [30, "30 دقيقة"], [45, "45 دقيقة"], [10, "10 دقائق"], [2, "دقيقتان"], [1, "دقيقة"],
  ])("%i minutes → %s", (m, want) => { expect(arabicDuration(m)).toBe(want); });
  it("word for word the app's function, once the app has it (mobile/lib/courts.ts)", () => {
    const body = (src: string) => /export function arabicDuration[\s\S]*?\n\}/.exec(src)?.[0];
    const app = body(readFileSync(join(process.cwd(), "mobile/lib/courts.ts"), "utf8"));
    const mine = body(readFileSync(join(process.cwd(), "src/lib/i18n/durations.ts"), "utf8"));
    expect(mine).toBeTruthy();
    if (app) expect(mine).toBe(app);   // before aux-130 is integrated the app still has A10's letters: nothing to compare
  });
});

describe("desk 'free right now' panel (24 Dec, scan at 1280 px while the club is open)", () => {
  const app = APP as Record<string, string>, web = WEB as Record<string, string>;
  const t = makeTranslator(web, app);
  it("the count, the explanation and each court's state are Arabic", () => {
    expect(t.translate("2 of 3 courts free right now")).toBe("الملاعب المتاحة الآن: 2 من 3");
    expect(t.translate("1 of 1 court free right now")).toBe("الملاعب المتاحة الآن: 1 من 1");
    expect(t.translate(" · free")).toBe(" · متاح");
    expect(t.translate(" · free 14:30")).toBe(" · متاح من 14:30");
    expect(t.translate(" · free later")).toBe(" · متاح لاحقاً");
    expect(t.translate("Right this minute: a court counts as busy if it has a booking, a booking still being paid for, or a block.")).not.toMatch(/[A-Za-z]/);
  });
});

describe("M19: sports an admin adds later read in Arabic from the catalogue's own Arabic name", () => {
  it("name_en → name_ar, blanks skipped; shipped entries win for known sports", async () => {
    const { sportsCatalogue } = await import("./DomTranslator");
    const { makeTranslator } = await import("./catalogue");
    const sports = sportsCatalogue([
      { name_en: "Yoga", name_ar: "اليوغا" }, { name_en: "Swimming", name_ar: "السباحة" },
      { name_en: "Skiing", name_ar: "التزلج" }, { name_en: "Personal training", name_ar: "التدريب الشخصي" },
      { name_en: "Padel", name_ar: "بادل (admin)" }, { name_en: "Darts", name_ar: null }, { name_en: " ", name_ar: "x" },
    ]);
    expect(sports).toEqual({ Yoga: "اليوغا", Swimming: "السباحة", Skiing: "التزلج", "Personal training": "التدريب الشخصي", Padel: "بادل (admin)" });
    const t = makeTranslator({ Padel: "بادل" }, sports);
    expect(t.translate("Yoga")).toBe("اليوغا");
    expect(t.translate("Personal training")).toBe("التدريب الشخصي");
    expect(t.translate("Padel")).toBe("بادل");      // the shipped catalogue wins
    expect(t.translate("Darts")).toBe("Darts");     // no Arabic name: stays English, never blank
  });
});
