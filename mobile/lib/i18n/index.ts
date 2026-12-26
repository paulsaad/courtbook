import { Children, isValidElement, type ReactNode } from "react";
import * as SecureStore from "expo-secure-store";
import { getLocales } from "expo-localization";
import * as Updates from "expo-updates";
import { agreeNumbers } from "./numbers";
import AR from "./ar.json";
import PLACES from "./ar-places.json";

/**
 * Interface language (Paul, 21 Dec: an Arabic interface is required for the public launch).
 *
 * The language is decided ONCE, when the app starts, and never changes while it runs: switching language stores the
 * choice and restarts the app (lib/direction.ts), because the screen direction itself can only change on a restart.
 * So every string can be translated where it is drawn, with no re-render machinery:
 *  - the English text is the key; the Arabic catalogue (lib/i18n/ar.json) maps it to Arabic;
 *  - a key may hold numbered gaps, "{0} players", filled from the matching parts of the drawn text;
 *  - anything without an Arabic entry is shown in English (never blank, never a key);
 *  - user content (names, chat messages, notes, bios) is drawn with `noTranslate` and never looked up.
 * Choice: the person's own choice (Profile → Language) wins; without one, the phone's first language decides.
 */
export type Lang = "en" | "ar";
export const LANGUAGE_KEY = "matchslot.language.v1";

/**
 * Release control (Paul 22 Dec: the Arabic interface stays behind the agreed release control until he approves it).
 * Arabic is offered only on the STAGING channel (and in development/tests, where there is no channel). The closed-test
 * and production binaries keep the English interface, whatever the phone's language, until this line is changed by a
 * reviewed update. The check runs before any language is read, so a stored "ar" cannot turn it on elsewhere.
 */
export function arabicOffered(channel: string | null = installedChannel()): boolean {
  return channel === null || channel === "staging";
}
function installedChannel(): string | null {
  try { return Updates.channel ?? null; } catch { return null; }
}

export type LangDeps = { read: () => string | null; phone: () => string | null; offered?: boolean };
const liveDeps: LangDeps = {
  offered: arabicOffered(),
  read: () => { try { return SecureStore.getItem(LANGUAGE_KEY); } catch { return null; } },
  phone: () => { try { return getLocales()[0]?.languageCode ?? null; } catch { return null; } },
};

/** The person's stored choice, if it is a language the app has. */
export function storedLanguage(d: LangDeps = liveDeps): Lang | null {
  const v = d.read();
  return v === "en" || v === "ar" ? v : null;
}

export function resolveLanguage(d: LangDeps = liveDeps): Lang {
  if (d.offered === false) return "en";
  return storedLanguage(d) ?? (d.phone() === "ar" ? "ar" : "en");
}

export const LANG: Lang = resolveLanguage();
export const isArabic = LANG === "ar";
/** Profile → Language is shown only where Arabic is offered. */
export const LANGUAGE_CHOICE = liveDeps.offered !== false;

/** Locale for dates shown to people: Arabic month and day names with Western digits (as written in Lebanon). */
export const DISPLAY_LOCALE = isArabic ? "ar-LB-u-nu-latn" : "en-GB";

/** Words that may be translated one by one inside a date; everything else only as a whole entry. */
export const CALENDAR: ReadonlySet<string> = new Set([
  "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  "January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December",
  "Today", "Tomorrow", "Yesterday", "Su", "Mo", "Tu", "We", "Th", "Fr", "Sa",
]);

// ---- lookup ----------------------------------------------------------------------------------------------------------

type Catalogue = Record<string, string>;
type Pattern = { re: RegExp; ar: string; order: string[]; short: boolean };

export function makeTranslator(cat: Catalogue) {
  // the same rules as the website's src/lib/i18n/catalogue.ts (Main 5bfee1ae, 22 Dec: two-gap openings, one-word
  // patterns and opening gaps must end Arabic or plain, longest fixed text first, short patterns alone only on values,
  // dates inside value lists); kept line for line so a sentence is translated the same in both
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  for (const [en, ar] of Object.entries(cat)) {
    if (!ar) continue;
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
  function word(s: string): string | undefined { return exact.get(s); }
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
  // and only when nothing else English is left: "1 h" → "1 س", "$15/h" → "$15/س" (the catalogue's own "{0} h before the
  // start" → "{0} س قبل البداية"). Main's website rule (5830a341), line for line.
  function units(v: string): string | undefined {
    if (!/\d h(?![A-Za-z])|\/h(?![A-Za-z])/.test(v)) return undefined;
    const out = v.replace(/(\d+) h(?: (\d+)( min)?)?(?![A-Za-z])/g, (_, h: string, m?: string, mn?: string) =>
      m ? `${h} س ${m}${mn ? " دقيقة" : ""}` : `${h} س`).replace(/\/h(?![A-Za-z])/g, "/س");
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
        // an isolated phone, e-mail or address run (U+2066…U+2069) is a value whatever its letters (app: "Call {0}" with an
        // isolated e-mail; raised with Main for the website)
        const plain = (raw: string) => { const v = raw.replace(/\u2066[^\u2069]*\u2069/g, "0"); return !/[A-Za-z]{2}/.test(v) || (!/(^|[^A-Za-z])[a-z]+(?![A-Za-z])/.test(v) && !/, | · |[‹›+]/.test(v)); };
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
  return { translate, word, size: exact.size + patterns.length };
}

// M4 (26 Dec): place names (governorates, districts, seeded towns; generated from the database seed, shared with the
// website, which loads this same file) read in Arabic wherever they are drawn on their own or fill a sentence's gap. No
// key is also an interface key (the website's test checks it); the interface catalogue would win if one were.
const active = isArabic ? makeTranslator({ ...(PLACES as Catalogue), ...(AR as Catalogue) }) : null;

/** The Arabic for this interface text, or the text itself (English, or no entry yet). */
export function tr(s: string): string {
  return active ? isolateRuns(agreeNumbers(active.translate(s))) : s;
}

/**
 * Arabic only: a time range ("17:00–18:30"), a number range ("2–4"), a dollar amount ("$1,250.50") or a price range
 * ("$15–99", "$15–$99"; Main 23 Dec, found on the website's club header) is kept
 * left to right as one unit. Without this, the right-to-left paragraph reorders it ("18:30–17:00", "15$").
 * Text already isolated (ltr()) is left as it is.
 */
const RUN = /(\$\d[\d,]*(?:\.\d+)?(?:[\u2060 ]?–[\u2060 ]?\$?\d[\d,]*(?:\.\d+)?)?|\d{1,2}(?::\d{2})?[\u2060 ]?–[\u2060 ]?\d{1,2}(?::\d{2})?(?![\d:]))/g;
export function isolateRuns(s: string): string {
  if (!RUN.test(s)) return s;
  RUN.lastIndex = 0;
  return s.split(/(\u2066[^\u2069]*\u2069)/).map((part) => (part.startsWith("\u2066") ? part : part.replace(RUN, (m, _x, at: number, all: string) => (/\d$/.test(all.slice(0, at)) ? m : `\u2066${m}\u2069`)))).join("");
}

/** Short Arabic tab labels where the full word does not fit a five-tab bar. */
const TAB_SHORT_AR: Record<string, string> = { Profile: "حسابي", "Sign in": "الدخول" };
/**
 * WS7 (24 Dec): a " · "-separated line of counts ("3 played · 1 no-show · 2 cancelled") translated part by part. As one
 * sentence it matched a short pattern that swallowed the rest of the line (a count and a word were lost in Arabic).
 * Empty parts are left out.
 */
export function trParts(parts: (string | false | null | undefined)[]): string {
  return parts.filter((p): p is string => !!p).map((p) => tr(p)).join(" · ");
}

export function tabLabel(title: string): string {
  return isArabic && TAB_SHORT_AR[title] ? TAB_SHORT_AR[title] : tr(title);
}

/**
 * Children of a Text, translated: a run of plain strings and numbers ("Week of ", date) is joined and looked up as
 * one sentence ("Week of {0}"), so word order can change; with nested elements, each string part on its own.
 */
export function trChildren(children: ReactNode): ReactNode {
  if (!active) return children;
  if (typeof children === "string") return tr(children);
  if (!Array.isArray(children)) return children;
  const flat = Children.toArray(children);
  if (flat.every((c) => typeof c === "string" || typeof c === "number")) {
    const joined = flat.join("");
    const t = tr(joined);
    if (t !== joined) return t;
  }
  return Children.map(children, (c) => (typeof c === "string" ? tr(c) : isValidElement(c) ? c : c));
}

/** "$30/h" in English, "$30 للساعة" in Arabic: a unit glued to a number cannot be looked up as a whole sentence. */
export function perHour(price: string): string {
  return isArabic ? `${price} للساعة` : `${price}/h`;
}

/**
 * Text that is always read left to right (phone numbers, e-mail addresses, web addresses, codes) is isolated in an
 * Arabic layout, so "+961 3 123 456" never shows as "961 3 123 456+" and an address never breaks around its dots.
 * English is untouched.
 */
export function ltr(s: string): string;
export function ltr(s: string | null): string | null;
export function ltr(s: string | null | undefined): string | null | undefined;
export function ltr(s: string | null | undefined) {
  return isArabic && s ? `\u2066${s}\u2069` : s;
}
