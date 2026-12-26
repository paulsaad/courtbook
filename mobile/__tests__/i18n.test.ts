/**
 * Arabic interface (Paul 21-22 Dec): lookup, language choice and its persistence, switching with one restart, and
 * English kept whole when switching back.
 */
import { arabicOffered, makeTranslator, resolveLanguage, storedLanguage, CALENDAR } from "../lib/i18n";
import { switchLanguage, type SwitchDeps } from "../lib/i18n/switch";

const AR = {
  "Book a court": "احجز ملعباً",
  "Week of {0}": "أسبوع {0}",
  "{0} players": "{0} لاعبين",
  "{0} players waiting": "{0} لاعبين بانتظار القبول",
  "Cancel {0}?": "إلغاء {0}؟",
  "Padel": "بادل",
  "Sat": "السبت",
  "Dec": "كانون الأول",
  "December": "كانون الأول",
  "Today": "اليوم",
  "{0} · {1}": "should never be used: no words of its own",
  "{0} {1}{2} free": "{0} {1}{2} متاحة",
  "{0} {1} courts free": "{0} ملاعب {1} متاحة",
  "Call {0}": "اتصل بـ{0}",
  "Withdrawn{0}{1}": "مسحوبة{0}{1}",
  "by {0}": "بواسطة {0}",
};

describe("lookup", () => {
  const t = makeTranslator(AR);
  it("a whole entry, keeping the spaces around it", () => {
    expect(t.translate("Book a court")).toBe("احجز ملعباً");
    expect(t.translate("  Book a court ")).toBe("  احجز ملعباً ");
  });
  it("a sentence with gaps: Arabic word order, the gaps' own values kept", () => {
    expect(t.translate("Week of 21 Dec")).toBe("أسبوع 21 كانون الأول");
    expect(t.translate("4 players")).toBe("4 لاعبين");
  });
  it("the longest matching sentence wins", () => {
    expect(t.translate("4 players waiting")).toBe("4 لاعبين بانتظار القبول");
  });
  it("a gap that is itself an entry is translated (a sport, a day)", () => {
    expect(t.translate("Cancel Padel?")).toBe("إلغاء بادل؟");
  });
  it("dates: day and month names one by one, digits kept", () => {
    expect(t.translate("Sat 12 Dec")).toBe("السبت 12 كانون الأول");
    expect(t.translate("December 2026")).toBe("كانون الأول 2026");
  });
  it("a sentence with no Arabic entry stays English, whole (never half-translated, never a key)", () => {
    expect(t.translate("Something new on the screen")).toBe("Something new on the screen");
    expect(t.translate("Sat with friends")).toBe("Sat with friends");   // a day name inside an English sentence
  });
  it("a template with no words of its own is never used (it would capture anything)", () => {
    expect(t.translate("Rana · Padel")).not.toContain("should never be used");
    expect(t.translate("Rana Haddad")).toBe("Rana Haddad");
  });
  it("a line joined with ' · ' is translated part by part; a name stays as written (26 Dec, the Home game cards)", () => {
    expect(t.translate("Rana · Padel")).toBe("Rana · بادل");
    expect(t.translate("Padel · Padel")).toBe("بادل · بادل");
    expect(t.translate("Rana · tennis courts")).toBe("Rana · tennis courts");   // an English word would be left: refused
  });
  it("a pattern that matched English it was not written for is refused (Main's case: 'Independent, and free')", () => {
    expect(t.translate("Independent, and free")).toBe("Independent, and free");
    expect(t.translate("3 courts free")).toBe("3 courts free");   // 'courts' is an English word left in the result
  });
  it("a lower-case sport name in a gap is found by its capitalised entry ('3 padel courts free')", () => {
    expect(t.translate("3 padel courts free")).toBe("3 ملاعب بادل متاحة");
  });
  it("a gap holding a translatable fragment is translated in turn ('Withdrawn by Rana')", () => {
    expect(t.translate("Withdrawn by Rana")).toBe("مسحوبة بواسطة Rana");
  });
  it("an isolated phone number or e-mail inside a gap is not taken for English", () => {
    expect(t.translate("Call \u2066+961 3 123 456\u2069")).toBe("اتصل بـ\u2066+961 3 123 456\u2069");
    expect(t.translate("Call \u2066rana@example.com\u2069")).toBe("اتصل بـ\u2066rana@example.com\u2069");
  });
  it("numbers, symbols and empty text are returned as they are", () => {
    expect(t.translate("12:30")).toBe("12:30");
    expect(t.translate("")).toBe("");
    expect(t.translate(" · ")).toBe(" · ");
  });
  it("the calendar words are only day/month names and today/tomorrow/yesterday", () => {
    for (const w of CALENDAR) expect(w).toMatch(/^[A-Z][a-z]+$/);
  });
});

describe("release control (Arabic not yet approved for the closed test or production)", () => {
  it("offered on the staging channel and in development only", () => {
    expect(arabicOffered("staging")).toBe(true);
    expect(arabicOffered(null)).toBe(true);
    expect(arabicOffered("closedtest")).toBe(false);
    expect(arabicOffered("production")).toBe(false);
    expect(arabicOffered("anything-else")).toBe(false);
  });
  it("where not offered: English, even with a stored Arabic choice on an Arabic phone", () => {
    expect(resolveLanguage({ read: () => "ar", phone: () => "ar", offered: false })).toBe("en");
  });
});

describe("language choice", () => {
  it("the person's stored choice wins over the phone", () => {
    expect(resolveLanguage({ read: () => "en", phone: () => "ar" })).toBe("en");
    expect(resolveLanguage({ read: () => "ar", phone: () => "en" })).toBe("ar");
  });
  it("without a choice, the phone's first language decides; anything but Arabic is English", () => {
    expect(resolveLanguage({ read: () => null, phone: () => "ar" })).toBe("ar");
    expect(resolveLanguage({ read: () => null, phone: () => "fr" })).toBe("en");
    expect(resolveLanguage({ read: () => null, phone: () => null })).toBe("en");
  });
  it("a damaged stored value is ignored", () => {
    expect(storedLanguage({ read: () => "xx", phone: () => "ar" })).toBeNull();
    expect(resolveLanguage({ read: () => "xx", phone: () => "en" })).toBe("en");
  });
});

function switcher(current: "en" | "ar", opts: { lose?: boolean; throwOnWrite?: boolean; directionRestarts?: boolean } = {}) {
  const log: string[] = [];
  let stored: string | null = current;
  const d: SwitchDeps = {
    current,
    write: (v) => { if (opts.throwOnWrite) throw new Error("full"); log.push(`write ${v}`); if (!opts.lose) stored = v; },
    read: () => stored,
    settle: (rtl) => { log.push(`direction ${rtl ? "rtl" : "ltr"}`); return opts.directionRestarts === false ? { draw: true } : { draw: false, restarting: Promise.resolve().then(() => { log.push("restart"); }) }; },
    restart: async () => { log.push("restart (words)"); },
  };
  return { d, log, stored: () => stored };
}

describe("switching language", () => {
  it("English → Arabic: stored first, then right to left and one restart", async () => {
    const s = switcher("en");
    expect(await switchLanguage("ar", s.d)).toBe("restarting");
    expect(s.log).toEqual(["write ar", "direction rtl", "restart"]);
    expect(s.stored()).toBe("ar");
  });
  it("Arabic → English (back): stored, left to right, one restart; English comes back whole", async () => {
    const s = switcher("ar");
    expect(await switchLanguage("en", s.d)).toBe("restarting");
    expect(s.log).toEqual(["write en", "direction ltr", "restart"]);
    expect(s.stored()).toBe("en");
    expect(resolveLanguage({ read: s.stored, phone: () => "ar" })).toBe("en");   // even on an Arabic phone
  });
  it("choosing the current language does nothing", async () => {
    const s = switcher("ar");
    expect(await switchLanguage("ar", s.d)).toBe("same");
    expect(s.log).toEqual([]);
  });
  it("a choice that is not stored never restarts (no loop, nothing half-changed)", async () => {
    const lost = switcher("en", { lose: true });
    expect(await switchLanguage("ar", lost.d)).toBe("not-saved");
    expect(lost.log).toEqual(["write ar"]);
    const full = switcher("en", { throwOnWrite: true });
    expect(await switchLanguage("ar", full.d)).toBe("not-saved");
    expect(full.log).toEqual([]);
  });
  it("if the direction was already right (a guard drew the app), the words still need one restart", async () => {
    const s = switcher("en", { directionRestarts: false });
    expect(await switchLanguage("ar", s.d)).toBe("restarting");
    expect(s.log).toEqual(["write ar", "direction rtl", "restart (words)"]);
  });
});

describe("left-to-right values inside Arabic", () => {
  it("English start: phone numbers and addresses are untouched", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { ltr } = require("../lib/i18n") as typeof import("../lib/i18n");
    expect(ltr("+961 3 123 456")).toBe("+961 3 123 456");
    expect(ltr(null)).toBeNull();
  });
});

describe("the website's pattern rules, on the app's own catalogue (Main 5bfee1ae, 22 Dec)", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const real = makeTranslator(require("../lib/i18n/ar.json") as Record<string, string>);
  it("a pattern opening with two gaps never takes part of a sentence alone ('Add حجزPadel 1')", () => {
    expect(real.translate("Add booking Padel 1 08:00")).not.toMatch(/[\u0600-\u06FF]/);
    expect(real.translate("Show courts")).not.toMatch(/[\u0600-\u06FF]/);
  });
  it("a one-word pattern or an opening gap ends Arabic or a plain value, never half a sentence", () => {
    for (const s of ["‹ Find a game", "+ New lesson", "Padel, Wednesday 30 December, 09:00, 3 spots left"]) expect(real.translate(s)).toBe(s);
  });
  it("still: fragments in gaps, whole plural sentences, isolated values, dates inside a list of values", () => {
    expect(real.translate("Withdrawn by Rana")).toBe("مسحوبة بواسطة Rana");
    expect(real.translate("3 courts free")).toBe("3 ملاعب متاحة");
    expect(real.translate("Batroun Club, Padel 1, Wed 30 Dec, 09:00–10:00")).toBe("Batroun Club, Padel 1, الأربعاء 30 كانون الأول, 09:00–10:00");
    expect(real.translate("Independent, and free")).toBe("Independent, and free");
  });
  it("Thursday inside a list of values (Main 23 Dec: the day rule allowed day/nesday/urday/sday, not rsday)", () => {
    expect(real.translate("Batroun Club, Padel 1, Thursday 31 Dec, 09:00–10:00")).toBe("Batroun Club, Padel 1, الخميس 31 كانون الأول, 09:00–10:00");
    expect(real.translate("Batroun Club, Padel 1, Thu 31 Dec, 09:00–10:00")).toBe("Batroun Club, Padel 1, الخميس 31 كانون الأول, 09:00–10:00");
    for (const [en, ar] of [["Sunday", "الأحد"], ["Monday", "الإثنين"], ["Tuesday", "الثلاثاء"], ["Wednesday", "الأربعاء"], ["Friday", "الجمعة"], ["Saturday", "السبت"]])
      expect(real.translate(`Padel 1, ${en} 3 Jan, 09:00`)).toBe(`Padel 1, ${ar} 3 كانون الثاني, 09:00`);
  });
});

describe("Arabic review on the web build (23 Dec): sentences that stayed English", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const real = makeTranslator(require("../lib/i18n/ar.json") as Record<string, string>);
  it("the coach's money summary is a whole sentence in each form", () => {
    expect(real.translate("Still owed $165")).toBe("المتبقي للتحصيل $165");
    expect(real.translate("Still owed $165 · 1 payment")).toBe("المتبقي للتحصيل $165 · دفعة واحدة");
    expect(real.translate("Still owed $165 · 6 payments")).toBe("المتبقي للتحصيل $165 · عدد الدفعات: 6");
  });
  it("an isolated e-mail address no longer blocks its sentence", () => {
    expect(real.translate("Signed in as \u2066coach@courtbook.test\u2069")).toBe("مسجّل الدخول باسم \u2066coach@courtbook.test\u2069");
    expect(real.translate("Signed in as coach@courtbook.test")).toBe("Signed in as coach@courtbook.test");   // why the address is isolated
  });
  it("minutes, methods and 'with' have whole entries", () => {
    expect(real.translate("60 min")).toBe("60 دقيقة");
    expect(real.translate("Cash")).toBe("نقداً");
    expect(real.translate("with {0}")).toBe("مع {0}");
    expect(real.translate("from {0}")).toBe("من {0}");
  });
});

describe("Arabic display units (Paul, 23 Dec): ranges and amounts stay left to right; chevrons rely on bidi mirroring", () => {
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { isolateRuns } = require("../lib/i18n") as typeof import("../lib/i18n");
  const L = "\u2066", R = "\u2069";
  it("time ranges, number ranges and dollar amounts are isolated", () => {
    expect(isolateRuns("17:00–18:30")).toBe(`${L}17:00–18:30${R}`);
    expect(isolateRuns("17:00\u2060–\u206018:30 · بادل")).toBe(`${L}17:00\u2060–\u206018:30${R} · بادل`);
    expect(isolateRuns("المستويات 2–4")).toBe(`المستويات ${L}2–4${R}`);
    expect(isolateRuns("من $15 للساعة")).toBe(`من ${L}$15${R} للساعة`);
    expect(isolateRuns("$1,250.50 غير مدفوع")).toBe(`${L}$1,250.50${R} غير مدفوع`);
  });
  it("a price range is one unit (Main 23 Dec: '$15–99/h' was isolated as '$15' only and read backwards)", () => {
    expect(isolateRuns("من $15–99/h")).toBe(`من ${L}$15–99${R}/h`);
    expect(isolateRuns("$15–$99")).toBe(`${L}$15–$99${R}`);
    expect(isolateRuns("$15\u2060–\u2060$99 للساعة")).toBe(`${L}$15\u2060–\u2060$99${R} للساعة`);
    expect(isolateRuns("$1,250.50 · 17:00–18:30")).toBe(`${L}$1,250.50${R} · ${L}17:00–18:30${R}`);
  });
  it("leaves what is already isolated, years, and dates alone", () => {
    expect(isolateRuns(`${L}+961 70 000 000${R}`)).toBe(`${L}+961 70 000 000${R}`);
    expect(isolateRuns(`${L}17:00–18:30${R}`)).toBe(`${L}17:00–18:30${R}`);
    expect(isolateRuns("2024–2026")).toBe("2024–2026");
    expect(isolateRuns("23 كانون الأول")).toBe("23 كانون الأول");
  });
  it("the Arabic week chevrons keep the English characters (the renderer mirrors them in right-to-left text)", () => {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const ar = require("../lib/i18n/ar.json") as Record<string, string>;
    expect(ar["‹ Previous"]).toBe("‹ السابق");
    expect(ar["Next ›"]).toBe("التالي ›");
  });
});
