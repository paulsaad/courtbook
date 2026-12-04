/**
 * Product owner, 4 Dec: no em dashes in customer-facing MatchSlot text; natural sentences and ordinary punctuation.
 * Every string and JSX text in app/, components/ and lib/ is checked (comments ignored). The website's shared copies
 * (mobile/shared, kept identical to src/lib by check:shared) are the website's to change and are checked there.
 * Exceptions, with their reason, are listed; each line of an exception must still be internal.
 */
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const ROOT = join(__dirname, "..");
const ALLOWED: Record<string, RegExp> = {
  // a developer warning in the console when the build's Supabase URL has a path; never shown in the app
  "lib/supabase.ts": /EXPO_PUBLIC_SUPABASE_URL should be just/,
};
const sources = (dir: string): string[] => readdirSync(join(ROOT, dir)).flatMap((f) => {
  const p = join(dir, f);
  return statSync(join(ROOT, p)).isDirectory() ? sources(p) : /\.tsx?$/.test(f) ? [p] : [];
});
const code = (p: string) => readFileSync(join(ROOT, p), "utf8")
  .replace(/\{\/\*[\s\S]*?\*\/\}/g, "").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");

it("no em dash in text the app can show", () => {
  const offenders = ["app", "components", "lib"].flatMap(sources).flatMap((p) =>
    code(p).split("\n").filter((l) => l.includes("—") && !ALLOWED[p]?.test(l)).map((l) => `${p}: ${l.trim().slice(0, 120)}`));
  expect(offenders).toEqual([]);
});
