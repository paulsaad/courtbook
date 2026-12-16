// Lists every Supabase call the app makes (supabase.rpc("name", {args}) and .from("table")) with the argument names it
// sends, from the TypeScript source (not tests). Output: JSON [{kind, name, args|null, file, line}] — args null = not a
// literal object (checked by hand). Usage: node scripts/audit/rpc-calls.mjs > calls.json   (run in mobile/)
import ts from "typescript";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join, relative } from "node:path";
const roots = ["app", "lib", "components", "shared"].filter((d) => { try { return statSync(d).isDirectory(); } catch { return false; } });
const files = [];
const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (statSync(p).isDirectory()) { if (!/__tests__|__mocks__|node_modules/.test(p)) walk(p); } else if (/\.(ts|tsx)$/.test(f) && !/\.test\./.test(f)) files.push(p); } };
roots.forEach(walk);
const out = [];
for (const file of files) {
  const src = ts.createSourceFile(file, readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const visit = (n) => {
    if (ts.isCallExpression(n) && ts.isPropertyAccessExpression(n.expression)) {
      const m = n.expression.name.text, a0 = n.arguments[0];
      if ((m === "rpc" || m === "from") && a0 && (ts.isStringLiteral(a0) || ts.isNoSubstitutionTemplateLiteral(a0))) {
        let args = null; const a1 = n.arguments[1];
        if (m === "rpc") {
          if (!a1) args = [];
          else if (ts.isObjectLiteralExpression(a1)) args = a1.properties.map((p) => p.name ? p.name.getText(src).replace(/["']/g, "") : (ts.isSpreadAssignment(p) ? "..." : "?"));
        }
        out.push({ kind: m, name: a0.text, args, file: relative(".", file), line: src.getLineAndCharacterOfPosition(n.getStart()).line + 1 });
      } else if (m === "rpc" && a0) out.push({ kind: "rpc", name: null, expr: a0.getText(src), file: relative(".", file), line: src.getLineAndCharacterOfPosition(n.getStart()).line + 1 });
    }
    ts.forEachChild(n, visit);
  };
  visit(src);
}
process.stdout.write(JSON.stringify(out, null, 1));
