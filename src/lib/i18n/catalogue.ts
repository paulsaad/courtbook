/**
 * The Arabic catalogue engine (H2). Same model as the app (mobile/lib/i18n/index.ts, Aux): the English interface text
 * is the key; "{0}" gaps match the variable parts of a drawn text ("{0} players"), so word order can change; anything
 * without an entry stays English (never blank, never a key). The website uses the app's catalogue first
 * (mobile/lib/i18n/ar.json: one vocabulary for both) and its own entries for website-only text (ar-web.json).
 * A key in both must have the same Arabic (i18n.test.ts), so the two never drift apart.
 */
export type Catalogue = Record<string, string>;

const CALENDAR: ReadonlySet<string> = new Set([
  "Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday",
  "Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  "January", "February", "March", "April", "June", "July", "August", "September", "October", "November", "December",
  "Today", "Tomorrow", "Yesterday",
]);
type Pattern = { re: RegExp; ar: string; order: string[] };

export function makeTranslator(...cats: Catalogue[]) {
  const exact = new Map<string, string>();
  const patterns: Pattern[] = [];
  for (const cat of cats) for (const [en, ar] of Object.entries(cat)) {
    if (!ar || exact.has(en)) continue;
    if (/\{\d+\}/.test(en)) {
      const literal = en.replace(/\{\d+\}/g, "");
      // a pattern must carry a real word of its own: "{0} and {1}" or "Back to {0}" would capture parts of any sentence
      if (!/[A-Za-z]{4}/.test(literal)) continue;
      const order: string[] = [];
      const src = en.split(/(\{\d+\})/).map((p) => {
        if (/^\{\d+\}$/.test(p)) { order.push(p.slice(1, -1)); return "([\\s\\S]+?)"; }
        return p.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      }).join("");
      patterns.push({ re: new RegExp(`^${src}$`), ar, order });
    } else exact.set(en, ar);
  }
  patterns.sort((a, b) => b.re.source.length - a.re.source.length);
  const cache = new Map<string, string>();
  const word = (s: string) => exact.get(s);
  function calendar(s: string): string | undefined {
    let hit = false;
    const out = s.replace(/[A-Za-z]+/g, (w) => { const a = CALENDAR.has(w) ? exact.get(w) : undefined; if (a) { hit = true; return a; } return w; });
    return hit && !/[A-Za-z]{2}/.test(out.replace(/\b(am|pm)\b/gi, "")) ? out : undefined;
  }
  function translate(s: string): string {
    const lead = /^\s*/.exec(s)![0];
    const trail = /\s*$/.exec(s)![0];
    const core = s.slice(lead.length, s.length - trail.length).replace(/\s+/g, " ");
    if (!core || !/[A-Za-z]/.test(core)) return s;
    const hit = cache.get(core);
    if (hit !== undefined) return lead + hit + trail;
    let out = word(core);
    if (out === undefined) {
      for (const p of patterns) {
        const m = p.re.exec(core);
        if (!m) continue;
        const g: Record<string, string> = {};
        p.order.forEach((n, k) => { g[n] = m[k + 1] ?? ""; });
        // a gap holds a value (a name, a time, a price), never a sentence: four or more English words mean this pattern
        // only happened to fit, and a half-translated sentence is worse than the English one
        if (Object.values(g).some((v) => (v.match(/[A-Za-z]{2,}/g) ?? []).length >= 4)) continue;
        const filled: Record<string, string> = {};
        for (const [k, v] of Object.entries(g)) filled[k] = word(v.trim()) ?? calendar(v) ?? v;
        // an untranslated ordinary word in a gap ("Back to home") would leave the sentence half English: names are
        // written with capitals, so a lower-case English word of three letters or more means "not a value"
        const candidate = p.ar.replace(/\{(\d+)\}/g, (_, i: string) => filled[i] ?? "");
        if (/(^|[^A-Za-z])[a-z]{3,}(?![A-Za-z])/.test(candidate)) continue;   // judged on the whole result, not gap by gap
        out = candidate;
        break;
      }
    }
    if (out === undefined) out = calendar(core) ?? core;
    if (cache.size > 4000) cache.clear();
    cache.set(core, out);
    return lead + out + trail;
  }
  return { translate, has: (s: string) => exact.has(s), size: exact.size + patterns.length };
}
export type Translator = ReturnType<typeof makeTranslator>;
