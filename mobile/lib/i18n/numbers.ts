/**
 * Arabic number agreement (Paul, 23 Dec: "21 درساً", not "21 درس"). The catalogue writes one form per sentence
 * ("{0} درس"); the form the noun takes depends on the number:
 *   1        → the noun, then واحد / واحدة       (درس واحد)
 *   2        → the dual, no digit                  (درسين)
 *   3–10     → the plural                          (5 دروس)
 *   11–99    → the singular, accusative            (21 درساً)   (also 111–199 etc.: by the last two digits)
 *              — except the units of a duration, ساعة, دقيقة and ثانية, which stay plain (30 دقيقة, 11 ساعة; Paul, 28 Dec,
 *                Main's duration wording without tanween); a text written with the tanween is matched and written plain
 *   0, 100…  → the singular                        (100 درس); 0 takes the plural (0 دروس)
 * An adjective right after the noun follows it (متاح, مشغول, معلّق, مؤكد, مدفوع, with or without غير).
 * Only whole numbers written right before a known noun are touched: not times, ranges ("30–60 دقيقة"), amounts
 * ("$21"), digits inside other numbers, or numbers of 1000 and more (years).
 */
type Noun = { s: string; du: string; pl: string; acc: string; f?: boolean; also?: string };
const NOUNS: Noun[] = [
  { s: "درس", du: "درسين", pl: "دروس", acc: "درساً" },
  { s: "حجز", du: "حجزين", pl: "حجوزات", acc: "حجزاً" },
  { s: "ملعب", du: "ملعبين", pl: "ملاعب", acc: "ملعباً" },
  { s: "نادٍ", du: "ناديين", pl: "أندية", acc: "نادياً" },
  { s: "مدرّب", du: "مدرّبَين", pl: "مدرّبين", acc: "مدرّباً" },
  { s: "لاعب", du: "لاعبَين", pl: "لاعبين", acc: "لاعباً" },
  { s: "يوم", du: "يومين", pl: "أيام", acc: "يوماً" },
  { s: "أسبوع", du: "أسبوعين", pl: "أسابيع", acc: "أسبوعاً" },
  { s: "شهر", du: "شهرين", pl: "أشهر", acc: "شهراً" },
  { s: "ساعة", du: "ساعتين", pl: "ساعات", acc: "ساعة", f: true, also: "ساعةً" },
  { s: "دقيقة", du: "دقيقتين", pl: "دقائق", acc: "دقيقة", f: true, also: "دقيقةً" },
  { s: "ثانية", du: "ثانيتين", pl: "ثوانٍ", acc: "ثانية", f: true, also: "ثانيةً" },
  { s: "حرف", du: "حرفين", pl: "أحرف", acc: "حرفاً" },
  { s: "دفعة", du: "دفعتين", pl: "دفعات", acc: "دفعةً", f: true },
  { s: "مكان", du: "مكانين", pl: "أماكن", acc: "مكاناً" },
  { s: "إغلاق", du: "إغلاقين", pl: "إغلاقات", acc: "إغلاقاً" },
  { s: "طلب", du: "طلبين", pl: "طلبات", acc: "طلباً" },
  { s: "منطقة", du: "منطقتين", pl: "مناطق", acc: "منطقةً", f: true },
  { s: "تاريخ", du: "تاريخين", pl: "تواريخ", acc: "تاريخاً" },
  { s: "كيلومتر", du: "كيلومترين", pl: "كيلومترات", acc: "كيلومتراً" },
  { s: "دولار", du: "دولارين", pl: "دولارات", acc: "دولاراً" },
  { s: "مباراة", du: "مباراتين", pl: "مباريات", acc: "مباراةً", f: true },
];
const ADJ = ["متاح", "مشغول", "معلّق", "مؤكد", "مدفوع", "محجوز"];
const AR = "\u0621-\u064A\u0670\u064B-\u0652";
const byForm = new Map<string, Noun>();
for (const n of NOUNS) for (const form of [n.s, n.pl, n.acc, n.s === "نادٍ" ? "نادي" : n.s, ...(n.also ? [n.also] : [])]) byForm.set(form, n);
const forms = [...byForm.keys()].sort((a, b) => b.length - a.length).map((f) => f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"));
const adjForms = ADJ.flatMap((a) => [a, `${a}ة`, `${a}اً`, `${a}ةً`, `${a}ين`, `${a}تين`]).sort((a, b) => b.length - a.length);
const PATTERN = new RegExp(
  `(?<![\\d.,:$\\u2013\\-])(\\d+)\\s+(${forms.join("|")})(?![${AR}])(\\s+(?:غير\\s+)?(?:${adjForms.join("|")})(?![${AR}]))?`,
  "g",
);

/** The nominative dual: ـين → ـان (also ـَين), ـتين → ـتان. */
function dualNominative(w: string): string {
  return w.replace(/تين$/, "تان").replace(/َين$/, "ان").replace(/ين$/, "ان");
}

function adjective(base: string, n: number, f: boolean): string {
  const tail = n % 100;
  if (n === 2) return f ? `${base}تين` : `${base}ين`;
  if (n >= 3 && n <= 10) return `${base}ة`;
  if (tail >= 11 && tail <= 99 && n !== 0) return f ? `${base}ةً` : `${base}اً`;
  return f ? `${base}ة` : base;
}

export function agreeNumbers(s: string): string {
  if (!/\d/.test(s)) return s;
  return s.replace(PATTERN, (_m, digits: string, form: string, adj: string | undefined, at: number) => {
    const noun = byForm.get(form)!;
    const n = Number(digits);
    if (n >= 1000) return _m; // a year ("2026"), not a count
    const tail = n % 100;
    let out: string;
    // Paul, 26 Dec ("مكانان متاحان", not "بقي مكانين"): a count opening the text with its adjective is the subject, so
    // the dual is nominative (ـان / ـتان); elsewhere it stays as written (ـين / ـتين).
    const nominative = n === 2 && !!adj && /^[\s\u2066-\u2069\u200f\u200e]*$/.test(s.slice(0, at));
    if (n === 1) out = `${noun.s === "نادٍ" ? "نادٍ" : noun.s} ${noun.f ? "واحدة" : "واحد"}`;
    else if (n === 2) out = nominative ? dualNominative(noun.du) : noun.du;
    else if (n === 0 || (n >= 3 && n <= 10)) out = `${digits} ${noun.pl}`;
    else if (tail >= 11 && tail <= 99) out = `${digits} ${noun.acc}`;
    else if (tail >= 3 && tail <= 10) out = `${digits} ${noun.pl}`;
    else out = `${digits} ${noun.s}`;
    if (adj) {
      const m = /^(\s+)(غير\s+)?(.+)$/.exec(adj)!;
      const base = ADJ.find((a) => m[3].startsWith(a))!;
      const a = adjective(base, n, !!noun.f);
      out += `${m[1]}${m[2] ?? ""}${nominative ? dualNominative(a) : a}`;
    }
    return out;
  });
}
