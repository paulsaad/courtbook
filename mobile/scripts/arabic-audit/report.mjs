// node scripts/arabic-audit/report.mjs <audit.jsonl> [allowlist.txt]
// Groups the recorded texts (numbers → N), drops the allow-listed ones (names, data and test-only controls: one
// regular expression per line), prints the rest and exits 1 if any remain.
import { readFileSync, existsSync } from "node:fs";
const [file, allowFile = new URL("./allowlist.txt", import.meta.url).pathname] = process.argv.slice(2);
const rows = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l)) : [];
const allow = existsSync(allowFile) ? readFileSync(allowFile, "utf8").split("\n").filter((l) => l.trim() && !l.startsWith("#")).map((l) => new RegExp(l)) : [];
const seen = new Map();
for (const r of rows) {
  const key = r.s.trim().replace(/\d+/g, "N");
  if (allow.some((re) => re.test(r.s.trim()))) continue;
  if (!seen.has(key)) seen.set(key, r);
}
for (const [k, r] of [...seen].sort()) console.log(`${k}\t[${r.via}, ${r.test}]`);
console.log(`\n${seen.size} interface text(s) without Arabic (${rows.length} records)`);
process.exit(seen.size ? 1 : 0);
