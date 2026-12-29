/**
 * The Arabic catalogue covers the interface (Paul, 22 Dec: full Arabic translation). Every text the app's sources can
 * show (scripts/i18n-extract.js) has an Arabic entry, or is on the reviewed list of things nobody reads
 * (lib/i18n/untranslated.json). A new English sentence without Arabic fails here, so it can't slip into a build.
 */
import { readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import AR from "../lib/i18n/ar.json";
import UNTRANSLATED from "../lib/i18n/untranslated.json";
// eslint-disable-next-line @typescript-eslint/no-require-imports
const { extract } = require("../scripts/i18n-extract.js") as { extract: (files: string[]) => Record<string, string[]> };

const root = join(__dirname, "..");
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) =>
  e.isDirectory() ? walk(join(d, e.name)) : /\.tsx?$/.test(e.name) ? [resolve(d, e.name)] : []);
const files = ["app", "components", "lib", "shared"].flatMap((d) => walk(join(root, d))).filter((f) => !/__tests__|[/\\]lib[/\\]i18n[/\\]/.test(f));
const keys = extract(files);
const ar = AR as Record<string, string>;
const skip = new Set((UNTRANSLATED as { keys: string[] }).keys);

describe("Arabic catalogue", () => {
  it("every interface text has Arabic (or is on the reviewed not-read list)", () => {
    const missing = Object.keys(keys).filter((k) => !(k in ar) && !skip.has(k)).map((k) => `${k}  ← ${keys[k].join(", ")}`);
    expect(missing).toEqual([]);
  });
  it("no entry is empty or still English", () => {
    const bad = Object.entries(ar).filter(([en, a]) => !a.trim() || (/[A-Za-z]{4}/.test(en) && a === en));
    expect(bad).toEqual([]);
  });
  it("every entry is written in Arabic letters (names like MatchSlot, Google, Apple may stay Latin)", () => {
    const bad = Object.entries(ar).filter(([, a]) => !/[\u0600-\u06FF]/.test(a) && !/^[\d\s{}:/.·+\-–]+$/.test(a));
    expect(bad).toEqual([]);
  });
  it("gaps: the Arabic uses only gaps the English has (a plural ending like {1} for 's' may be dropped)", () => {
    const bad = Object.entries(ar).filter(([en, a]) => (a.match(/\{\d+\}/g) ?? []).some((g) => !en.includes(g)));
    expect(bad).toEqual([]);
  });
  it("an English plural ending ('booking{1}' = 's') never reaches the Arabic: such a gap is dropped", () => {
    const plural = ["MatchSlot shows {0} upcoming booking{1}:", "My level uses your {0} level{1}. Games in other sports show every level.", "{0} closure{1} to create{2}."];
    for (const k of plural) expect(ar[k]).not.toContain("{1}");
  });
  it("the not-read list holds no text that is now translated (kept tidy)", () => {
    expect([...skip].filter((k) => k in ar)).toEqual([]);
  });
});
