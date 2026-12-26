/**
 * Rendered-text Arabic audit (26 Dec; Paul: "verify rendered values using controlled test data").
 *
 * Runs the whole jest suite in English, as it always runs, and records every interface text that reaches tr(),
 * trChildren() or caps() together with what the Arabic catalogue makes of it. A text whose Arabic still has no Arabic
 * letters, or still has an English word in lower case, is written to $AUDIT_AR. Values (isolated runs, quoted text) are
 * not counted. Nothing in the app changes: this file is only loaded by scripts/arabic-audit/run.sh.
 *
 * Why it exists: the earlier audits listed the string literals in the source. Texts built at run time (plurals, lists
 * joined with " · ", upper-cased labels, dates, database names, status marks, "…" variants) never appeared there.
 */
import "../../jest.setup-after";

jest.mock("../../lib/i18n", () => {
  const actual = jest.requireActual("../../lib/i18n");
  const out = process.env.AUDIT_AR;
  const { appendFileSync } = require("node:fs") as typeof import("node:fs");
  if (!out || actual.isArabic) return actual;
  const ar = actual.makeTranslator({ ...jest.requireActual("../../lib/i18n/ar-places.json"), ...jest.requireActual("../../lib/i18n/ar.json") });
  const englishLeft = (t: string) => {
    const v = t.replace(/\u2066[^\u2069]*\u2069/g, "").replace(/“[^”]*”|«[^»]*»/g, "");
    return !/[\u0600-\u06FF]/.test(v) && /[A-Za-z]{2}/.test(v) || /(^|[^A-Za-z])[a-z]{3,}(?![A-Za-z])/.test(v);
  };
  const rec = (s: unknown, via: string) => {
    if (typeof s !== "string" || !/[A-Za-z]{2}/.test(s)) return;
    const t = ar.translate(s);
    if (englishLeft(t)) appendFileSync(out, JSON.stringify({ s, t, via, test: expect.getState().testPath?.split("/").pop() }) + "\n");
  };
  const flat = (c: unknown): string | null => {
    if (typeof c === "string" || typeof c === "number") return String(c);
    if (Array.isArray(c) && c.every((x) => typeof x === "string" || typeof x === "number")) return c.join("");
    return null;
  };
  return {
    ...actual,
    tr: (s: string) => { rec(s, "tr"); return actual.tr(s); },
    trChildren: (c: unknown) => { const f = flat(c); if (f !== null) rec(f, "text"); return actual.trChildren(c); },
    caps: (s: string) => { rec(s, "caps"); return actual.caps(s); },
    trList: (items: string[], sep?: string) => { items.forEach((i) => rec(i, "list")); return actual.trList(items, sep); },
  };
});
