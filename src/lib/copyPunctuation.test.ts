// Website copy guard (Paul, 4 Dec; review of #223): customer-facing text has no em dash, and no payment text promises
// that a duplicate charge is impossible. Reads every string literal, template text and JSX text in src/ with the
// TypeScript parser, so comments and identifiers are never matched. Tests themselves are excluded.
import { describe, expect, it } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const ROOT = join(__dirname, "..");
function files(dir: string): string[] {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return files(p);
    return /\.(ts|tsx)$/.test(n) && !/\.test\.(ts|tsx)$/.test(n) ? [p] : [];
  });
}
function texts(path: string): { text: string; line: number }[] {
  const src = readFileSync(path, "utf8");
  const sf = ts.createSourceFile(path, src, ts.ScriptTarget.Latest, true, path.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const out: { text: string; line: number }[] = [];
  const visit = (n: ts.Node) => {
    if (ts.isStringLiteral(n) || ts.isNoSubstitutionTemplateLiteral(n) || ts.isTemplateHead(n) || ts.isTemplateMiddle(n) || ts.isTemplateTail(n) || ts.isJsxText(n))
      out.push({ text: n.text, line: sf.getLineAndCharacterOfPosition(n.getStart()).line + 1 });
    ts.forEachChild(n, visit);
  };
  visit(sf);
  return out;
}
const all = files(ROOT).flatMap((f) => texts(f).map((t) => ({ ...t, file: relative(ROOT, f) })));

describe("website copy", () => {
  it("reads the website's texts", () => { expect(all.length).toBeGreaterThan(1000); });
  it("has no em dash in any string or JSX text", () => {
    expect(all.filter((t) => t.text.includes("—")).map((t) => `${t.file}:${t.line}`)).toEqual([]);
  });
  it("never promises that a duplicate charge is impossible", () => {
    const bad = /(won't|will not|cannot|can't|never) be charged twice|charged twice is impossible/i;
    expect(all.filter((t) => bad.test(t.text)).map((t) => `${t.file}:${t.line}`)).toEqual([]);
  });
  it("control: the parser sees an em dash and a promise when they are there", () => {
    const sf = (code: string) => { const p = "/tmp/x.tsx"; const s = ts.createSourceFile(p, code, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX); const o: string[] = []; const v = (n: ts.Node) => { if (ts.isStringLiteral(n) || ts.isJsxText(n)) o.push(n.text); ts.forEachChild(n, v); }; v(s); return o; };
    expect(sf(`const a = "x — y"; // — in a comment is fine`)).toEqual(["x — y"]);
    expect(sf(`const b = <p>You won't be charged twice</p>;`).join("")).toMatch(/charged twice/);
  });
});
