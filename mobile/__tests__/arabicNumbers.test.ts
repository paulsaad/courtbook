/** Arabic number agreement (Paul, 23 Dec: "21 درساً"). */
import { agreeNumbers } from "../lib/i18n/numbers";
import { makeTranslator } from "../lib/i18n";

const AR = require("../lib/i18n/ar.json") as Record<string, string>;
const real = makeTranslator(AR);
const say = (s: string) => agreeNumbers(real.translate(s));

describe("the counted noun follows the number", () => {
  it.each([
    ["1 درس", "درس واحد"], ["2 درس", "درسين"], ["3 درس", "3 دروس"], ["10 درس", "10 دروس"], ["11 درس", "11 درساً"],
    ["21 درس", "21 درساً"], ["99 درس", "99 درساً"], ["100 درس", "100 درس"], ["102 درس", "102 درس"], ["103 دروس", "103 دروس"],
    ["111 درس", "111 درساً"], ["0 درس", "0 دروس"], ["1 دفعة", "دفعة واحدة"], ["2 دقيقة", "دقيقتين"], ["15 دقيقة", "15 دقيقة"], ["15 دقيقةً", "15 دقيقة"],
    ["5 ساعة", "5 ساعات"], ["24 ساعة", "24 ساعة"], ["24 ساعةً", "24 ساعة"], ["12 أندية", "12 نادياً"], ["4 نادياً", "4 أندية"], ["31 يوماً", "31 يوماً"],
    ["7 يوماً", "7 أيام"], ["93 يوم", "93 يوماً"], ["500 حرف", "500 حرف"], ["280 حرف", "280 حرفاً"],
  ])("%s → %s", (a, b) => expect(agreeNumbers(a)).toBe(b));

  // Paul, 28 Dec: durations carry no tanween; other counted nouns keep theirs
  it.each(["15 دقيقة", "30 دقيقة", "11 ساعة", "ساعة و15 دقيقة", "ساعتان و45 دقيقة", "ساعة ونصف", "45 ثانية"])("a duration stays as written: %s", (s) => expect(agreeNumbers(s)).toBe(s));

  it("an adjective right after the noun follows too", () => {
    expect(agreeNumbers("1 ملاعب متاحة")).toBe("ملعب واحد متاح");
    expect(agreeNumbers("2 ملاعب متاحة")).toBe("ملعبان متاحان");   // Paul 26 Dec: opening count + adjective = nominative dual
    expect(agreeNumbers("3 ملاعب متاحة")).toBe("3 ملاعب متاحة");
    expect(agreeNumbers("11 ملاعب متاحة")).toBe("11 ملعباً متاحاً");
    expect(agreeNumbers("21 دفعة غير مؤكدة")).toBe("21 دفعةً غير مؤكدةً");
    expect(agreeNumbers("1 دفعة غير مؤكدة")).toBe("دفعة واحدة غير مؤكدة");
  });

  it("leaves times, ranges, amounts, dates, years and other words alone", () => {
    for (const s of ["17:00 درس", "30–60 دقيقة", "$21 دولار", "23 كانون الأول", "2026 درس الأول", "1.5 ساعة", "21 درسهم", "21 ملعبي"])
      expect(agreeNumbers(s)).toBe(s);
  });

  it("whole sentences from the catalogue", () => {
    expect(say("21 lessons, cancelled lessons not counted. Figures from MatchSlot's records of what you entered.").startsWith("21 درساً،")).toBe(true);
    expect(say("Book up to 3 days ahead")).toBe("احجز حتى 3 أيام مسبقاً");
    expect(say("Book up to 14 days ahead")).toBe("احجز حتى 14 يوماً مسبقاً");
    expect(say("11 courts free")).toBe("11 ملعباً متاحاً");
    expect(say("1 spots left")).toBe("مكان واحد متاح");
    // Paul, 26 Dec: a count opening the text with its adjective takes the nominative dual
    expect(say("2 spots left")).toBe("مكانان متاحان");
    expect(say("5 spots left")).toBe("5 أماكن متاحة");
    expect(say("12 spots left")).toBe("12 مكاناً متاحاً");
    expect(say("2 courts free")).toBe("ملعبان متاحان");
    expect(agreeNumbers("2 ساعة متاحة")).toBe("ساعتان متاحتان");
    expect(agreeNumbers("في 2 ملعب متاح")).toBe("في ملعبين متاحين");   // not at the start: unchanged (genitive)
    expect(say("Updated 2 minutes ago")).toBe("حُدّث منذ دقيقتين");
    expect(say("Updated 25 minutes ago")).toBe("حُدّث منذ 25 دقيقة");
  });
});
