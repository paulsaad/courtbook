/**
 * The Arabic catalogue engine (H2). Same model as the app (mobile/lib/i18n/index.ts, Aux): the English interface text
 * is the key; "{0}" gaps match the variable parts of a drawn text ("{0} players"), so word order can change; anything
 * without an entry stays English (never blank, never a key). The website uses the app's catalogue first
 * (mobile/lib/i18n/ar.json: one vocabulary for both) and its own entries for website-only text (ar-web.json).
 * A key in both must have the same Arabic (i18n.test.ts), so the two never drift apart.
 */
import { DURATION_SOURCE, durationWords } from "./durations";

export type Catalogue = Record<string, string>;
const WHOLE_DURATION = new RegExp(`^${DURATION_SOURCE}$`);

const CALENDAR: ReadonlySet<string> = new Set([
  "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  "January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December",
  "Today", "Tomorrow", "Yesterday",
]);
type Pattern = { re: RegExp; ar: string; order: string[]; short: boolean };

export function makeTranslator(...cats: Catalogue[]) {
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  for (const cat of cats) for (const [en, ar] of Object.entries(cat)) {
    if (!ar || exact.has(en)) continue;
    if (/\{\d+\}/.test(en)) {
      const literal = en.replace(/\{\d+\}/g, "");
      // a pattern must carry a real word of its own: "{0} and {1}" or "Back to {0}" would capture parts of any sentence.
      // A shorter word ("by {0}") is used only inside another sentence's gap, where the context is fixed (app rule,
      // Aux a5f4c1be: "Withdrawn by Rana" → مسحوبة بواسطة Rana)
      if (!/[A-Za-z]{2}/.test(literal)) continue;
      // a pattern that starts with two gaps side by side ("{0}{1} booking{2}{3}{4}", from the app's plural
      // endings) has no fixed edge: it would take "Add booking Padel 1" as {0}{1} and give "Add حجزPadel 1". It is used
      // only inside another sentence's gap, like a short pattern (22 Dec, Arabic page scan)
      const short = !/[A-Za-z]{4}/.test(literal) || /^\{\d+\}\{\d+\}/.test(en);
      const order: string[] = [];
      const src = en.split(/(\{\d+\})/).map((p) => {
        if (/^\{\d+\}$/.test(p)) { order.push(p.slice(1, -1)); return "([\\s\\S]+?)"; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      patterns.push({ re: new RegExp(`^${src}$`), ar, order, short });
    } else exact.set(en, ar);
  }
  // the longest fixed text first ("Add booking {0} {1}" before "{0} booking"), then the fewest gaps; not the longest
  // regular expression, which put the patterns with the most gaps first
  const fixed = (p: Pattern) => p.re.source.replace(/\(\[\\s\\S\]\+\?\)/g, "").length;
  patterns.sort((a, b) => fixed(b) - fixed(a) || a.order.length - b.order.length);
  const cache = new Map<string, string>();
  const word = (s: string) => exact.get(s);
  function calendar(s: string): string | undefined {
    let hit = false;
    const out = s.replace(/[A-Za-z]+/g, (w) => { const a = CALENDAR.has(w) ? exact.get(w) : undefined; if (a) { hit = true; return a; } return w; });
    return hit && !/[A-Za-z]{2}/.test(out.replace(/\b(am|pm)\b/gi, "")) ? out : undefined;
  }
  // a date inside a list of values ("Batroun Club, Padel 1, Wed 30 Dec, 09:00–10:00"): the day and month names next to a
  // number become Arabic; the names around them are values and stay as written. Used only when everything else Latin
  // in the text is a plain value (capitalised names, no lower-case word)
  const DATE = /\b((?:Sun|Mon|Tue|Wed|Thu|Fri|Sat)(?:day|nesday|urday|sday|rsday)?\s+)?\d{1,2}\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\b/g;
  function dated(s: string): string | undefined {
    if (!DATE.test(s)) return undefined;
    DATE.lastIndex = 0;
    const out = s.replace(DATE, (d) => d.replace(/[A-Za-z]+/g, (w) => (CALENDAR.has(w) ? exact.get(w) ?? w : w)));
    const rest = out.replace(/\u2066[^\u2069]*\u2069/g, "");
    return out !== s && !/(^|[^A-Za-z])[a-z]{2,}(?![A-Za-z])/.test(rest) ? out : undefined;
  }
  // 24 Dec (WS10, seen on the rendered Arabic pages at 320 px): hours are drawn "1 h", "1 h 30", "1 h 30 min" and prices
  // "$15–99/h". "h" is one letter, so no catalogue pattern can carry it ("{0} h" has no word of its own). Converted here,
  // and only when nothing else English is left: "$15/h" → "$15/س" (durations: in words, below) (the catalogue's own "{0} h before the
  // start" → "{0} س قبل البداية").
  // 28 Dec (Paul, after the iPhone C2 check; the app's aux-130): a duration is written in words — "1 h 30" → ساعة ونصف,
  // "2 h" → ساعتان, "1 h 15" → ساعة و15 دقيقة (durations.ts, the app's function). Prices per hour keep "/س".
  function units(v: string): string | undefined {
    if (!/\d h(?![A-Za-z])|\/h(?![A-Za-z])/.test(v)) return undefined;
    const out = v.replace(new RegExp(DURATION_SOURCE, "g"), (_, h: string, m?: string) => durationWords(h, m)).replace(/\/h(?![A-Za-z])/g, "/س");
    return /[A-Za-z]{2}|(^|[^A-Za-z])h(?![A-Za-z])/.test(out) ? undefined : out;
  }
  function translate(s: string, inGap = false): string {
    const lead = /^\s*/.exec(s)![0];
    const trail = /\s*$/.exec(s)![0];
    const core = s.slice(lead.length, s.length - trail.length).replace(/\s+/g, " ");
    if (!core || !/[A-Za-z]/.test(core)) return s;
    const hit = inGap ? undefined : cache.get(core);
    if (hit !== undefined) return lead + hit + trail;
    let out = word(core);
    // a whole text that is one duration ("1 h 30 min") is the words, before any catalogue pattern ("{0} h {1} min")
    const whole = out === undefined ? WHOLE_DURATION.exec(core) : null;
    if (whole) out = durationWords(whole[1], whole[2]);
    if (out === undefined) {
      for (const p of patterns) {
        const m = p.re.exec(core);
        if (!m) continue;
        const g: Record<string, string> = {};
        p.order.forEach((n, k) => { g[n] = m[k + 1] ?? ""; });
        // a short pattern ("Pay {0}", "{0} day", "(rev. {0})") is used on its own only when its gaps hold no letters
        // (an amount, a number); otherwise only inside another sentence's gap
        if (p.short && !inGap && Object.values(g).some((v) => /[A-Za-z]/.test(units(v) ?? v))) continue;
        // a gap holds a value (a name, a time, a price), never a sentence: four or more English words mean this pattern
        // only happened to fit, and a half-translated sentence is worse than the English one
        if (Object.values(g).some((v) => (v.match(/(^|[^A-Za-z])[a-z]{2,}(?![A-Za-z])/g) ?? []).length >= 4)) continue;   // lower-case words: a long club name is a value
        const filled: Record<string, string> = {};
        // a gap's own words: a whole entry, the same entry capitalised (a sport written "padel"), or, when shorter than
        // the sentence, translated in turn as a fragment (app rule, Aux a5f4c1be)
        for (const [k, v] of Object.entries(g)) {
          const w = v.trim();
          filled[k] = word(w) ?? word(w.charAt(0).toUpperCase() + w.slice(1)) ?? calendar(v) ?? dated(v) ?? units(v) ?? (v.length < core.length ? translate(v, true) : v);
        }
        // a pattern with one fixed word ("{0} game", "{0} paid", "{0} {1} left": noun phrases such as "Padel game",
        // "3 spots left") easily takes part of another sentence ("‹ Find a game", "Padel, Wednesday 30 December, 09:00,
        // 3 spots left"). Each gap must have become Arabic or be a plain value: a name, a number, a time (no lower-case
        // word, no list separator, no arrow or plus sign). Inside another gap the context is fixed (22 Dec, page scan)
        const oneWord = (p.re.source.replace(/\(\[\\s\\S\]\+\?\)/g, "").match(/[A-Za-z]+/g) ?? []).length === 1;
        const plain = (v: string) => !/[A-Za-z]{2}/.test(v) || (!/(^|[^A-Za-z])[a-z]+(?![A-Za-z])/.test(v) && !/, | · |[‹›+]/.test(v));
        if (!inGap && oneWord && !Object.values(filled).every(plain)) continue;
        // the same for a gap that opens the pattern ("{0} spots left"): it has no fixed word before it, so it can take
        // the start of any sentence; a gap inside fixed words ("Your booking at {0} is confirmed") may hold a list
        if (!inGap && p.re.source.startsWith("^([") && !plain(filled[p.order[0]] ?? "")) continue;
        const candidate = p.ar.replace(/\{(\d+)\}/g, (_, i: string) => filled[i] ?? "");
        // an untranslated ordinary word in a gap ("Back to home") would leave the sentence half English: names are
        // written with capitals, so a lower-case English word of three letters or more means "not a value";
        // isolated phone, e-mail and address runs (U+2066…U+2069) are values, not English
        if (/(^|[^A-Za-z])[a-z]{3,}(?![A-Za-z])/.test(candidate.replace(/\u2066[^\u2069]*\u2069/g, ""))) continue;   // judged on the whole result, not gap by gap
        out = candidate;
        break;
      }
    }
    if (out === undefined) out = calendar(core) ?? dated(core) ?? units(core) ?? core;
    if (!inGap) { if (cache.size > 4000) cache.clear(); cache.set(core, out); }
    return lead + out + trail;
  }
  return { translate, has: (s: string) => exact.has(s), size: exact.size + patterns.length };
}
export type Translator = ReturnType<typeof makeTranslator>;

/**
 * Arabic only (23 Dec; the app's rule, Aux 86e87b9b, mobile/lib/i18n/index.ts isolateRuns): a time range
 * ("17:00–18:30"), a number range ("2–4"), a dollar amount ("$1,250.50") or a price range ("$15–99", "$15–$99")
 * is kept left to right as one unit. Without
 * this, the right-to-left paragraph shows "18:30–17:00", "4–2" and "21.00$" (measured in Chrome). Text already isolated
 * (phone numbers, e-mail addresses) is left as it is; so are years and dates. The pattern is the app's, character for
 * character (i18n.test.tsx checks it), so both draw the same.
 */
const RUN = /(\$\d[\d,]*(?:\.\d+)?(?:[\u2060 ]?–[\u2060 ]?\$?\d[\d,]*(?:\.\d+)?)?|\d{1,2}(?::\d{2})?[\u2060 ]?–[\u2060 ]?\d{1,2}(?::\d{2})?(?![\d:]))/g;
export const RUN_SOURCE = RUN.source;
/** Where isolateRuns would put its marks in s: [start, end) of each run, skipping runs already isolated. */
export function runSpans(s: string): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let depth = 0;
  const inside: boolean[] = [];
  for (const ch of s) { if (ch === "\u2066") depth++; inside.push(depth > 0); if (ch === "\u2069" && depth > 0) depth--; }
  for (const m of s.matchAll(RUN)) {
    const at = m.index ?? 0;
    if (inside[at] || /\d$/.test(s.slice(0, at))) continue;
    out.push([at, at + m[0].length]);
  }
  return out;
}
export function isolateRuns(s: string): string {
  if (!RUN.test(s)) return s;
  RUN.lastIndex = 0;
  return s.split(/(\u2066[^\u2069]*\u2069)/).map((part) => (part.startsWith("\u2066") ? part : part.replace(RUN, (m, _x, at: number, all: string) => (/\d$/.test(all.slice(0, at)) ? m : `\u2066${m}\u2069`)))).join("");
}
