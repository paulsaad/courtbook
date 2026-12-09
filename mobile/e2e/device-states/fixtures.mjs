// Device fixture manifest (fixtures.json): write or check. Aux owns the files; Main's staging workflow (#378) consumes
// the staging set from a pinned native commit and accepts each file only if its sha256 matches.
//   node e2e/device-states/fixtures.mjs check [--main <path to Main's fixture-ids.sql>] [--manifest <path>]
//   node e2e/device-states/fixtures.mjs write          (maintainers only: refresh the sha256 list after a reviewed edit)
//   node e2e/device-states/fixtures.mjs version        (prints the version for the loader's session mark)
// check refuses: an unknown manifest format, a version the SQL files do not carry, a file whose sha256 differs, a file
// in the folder that the manifest does not list, a staging scenario that is local-only, and id/email pairs that
// differ from 00-common.sql or (with --main) from Main's fixture-ids.sql.
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const mode = args[0];
const opt = (k) => { const i = args.indexOf(k); return i > 0 ? args[i + 1] : undefined; };
const manifestPath = opt("--manifest") ?? join(here, "fixtures.json");
const FORMAT = 1;
const die = (m) => { console.error(`refusing: ${m}`); process.exit(1); };
const sha = (f) => createHash("sha256").update(readFileSync(join(here, f))).digest("hex");
const sqlFiles = () => readdirSync(here).filter((f) => f.endsWith(".sql")).sort();
// every distinct id/email pair written in a file (an id written with two different emails yields two pairs, so it never matches)
const pairsIn = (text) => [...new Set([...text.matchAll(/'(de00000[a-e]-0000-4000-8000-0000000000d[a-e])'(?:::uuid)?,\s*'([^']*@[^']*)'/g)].map((m) => `${m[1]} ${m[2]}`))].map((x) => x.split(' '));
const same = (a, b) => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

let m;
try { m = JSON.parse(readFileSync(manifestPath, "utf8")); } catch { die(`${manifestPath} cannot be read as JSON`); }
if (m.format !== FORMAT) die(`manifest format ${m.format} is not supported (this checker reads format ${FORMAT})`);

if (mode === "version") { console.log(m.version); process.exit(0); }
if (mode === "write") {
  m.files = Object.fromEntries(sqlFiles().map((f) => [f, sha(f)]));
  writeFileSync(manifestPath, JSON.stringify(m, null, 2) + "\n");
  console.log(`wrote ${Object.keys(m.files).length} sha256 values to ${manifestPath}`);
  process.exit(0);
}
if (mode !== "check") die("mode must be check, write or version");

const common = readFileSync(join(here, "00-common.sql"), "utf8");
const v = /want constant text := '([^']+)'/.exec(common)?.[1];
if (v !== m.version) die(`00-common.sql carries version ${v}, the manifest says ${m.version}`);
for (const f of sqlFiles()) {
  if (!(f in m.files)) die(`${f} is not in the manifest`);
  if (sha(f) !== m.files[f]) die(`${f} sha256 ${sha(f)} is not the reviewed ${m.files[f]}`);
}
for (const f of Object.keys(m.files)) if (!sqlFiles().includes(f)) die(`the manifest lists ${f}, which is missing`);
for (const s of m.scenarios.staging) {
  if (m.scenarios.local_only.includes(s)) die(`${s} is both a staging and a local-only scenario`);
  if (!(`${s}.sql` in m.files)) die(`staging scenario ${s} has no file`);
}
const ids = Object.entries(m.accounts);
if (!same(ids, pairsIn(common))) die("the id/email pairs differ between fixtures.json and 00-common.sql");
if (new Set(ids.map(([, e]) => e.toLowerCase())).size !== ids.length) die("two accounts share an email");
for (const [id, e] of ids) {
  if (!/^de00000[a-e]-0000-4000-8000-0000000000d[a-e]$/.test(id)) die(`${id} is not a fixture id`);
  if (!/^device\.[a-z]+@courtbook\.test$/.test(e)) die(`${e} is not a fixture email`);
}
const main = opt("--main");
if (main && !same(ids, pairsIn(readFileSync(main, "utf8")))) die(`the id/email pairs differ from Main's ${main}`);
console.log(`fixtures ${m.version}: ${Object.keys(m.files).length} files match, ${ids.length} id/email pairs${main ? " (equal to Main's)" : ""}, staging scenarios: ${m.scenarios.staging.join(" ")}`);
