#!/usr/bin/env node
// The app-side step after Main promotes the 0.9.0 drafts to numbered migrations (14 Dec, WS15/WS17).
// Rewrites release/requirements.json backend.stage: drafts := the reviewed table's "migration" names, in order;
// numbered := true. It refuses unless every listed migration exists with exactly the reviewed sha256 (so it cannot be
// run before Main's promotion commit is in this tree, nor after any change to a reviewed file). Prints the diff summary.
//   node scripts/release/number-stage.mjs [--check]     (--check: say what would change, write nothing)
import fs from "node:fs";
import path from "node:path";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const repo = path.resolve(mobile, "..");
const file = path.join(mobile, "release/requirements.json");
const req = JSON.parse(fs.readFileSync(file, "utf8"));
const st = req.backend?.stage;
const rows = st?.reviewed?.files;
if (!Array.isArray(rows) || rows.length !== 14) { console.error("refused: requirements.json has no reviewed table of 14 files"); process.exit(1); }
const bad = [];
for (const r of rows) {
  const p = path.join(repo, r.migration);
  if (!fs.existsSync(p)) { bad.push(`missing ${r.migration}`); continue; }
  const h = createHash("sha256").update(fs.readFileSync(p)).digest("hex");
  if (h !== r.sha256) bad.push(`${r.migration} sha256 ${h.slice(0, 12)} ≠ reviewed ${r.sha256.slice(0, 12)}`);
}
if (bad.length) { console.error(`refused: the numbered migrations are not the reviewed files:\n  ${bad.join("\n  ")}`); process.exit(1); }
const next = rows.map((r) => r.migration);
if (st.numbered === true && JSON.stringify(st.drafts) === JSON.stringify(next)) { console.log("already numbered: nothing to change"); process.exit(0); }
console.log(`stage ${st.name}: ${st.drafts.length} drafts → ${next.length} numbered migrations, ${next[0].slice(20, 24)}–${next.at(-1).slice(20, 24)}, last ${path.basename(next.at(-1))}`);
if (process.argv.includes("--check")) process.exit(0);
st.drafts = next; st.numbered = true;
fs.writeFileSync(file, JSON.stringify(req, null, 2) + "\n");
console.log("written: release/requirements.json (review the diff; then run the release checks and the preflight faults)");
