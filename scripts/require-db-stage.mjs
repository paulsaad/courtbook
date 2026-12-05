// Database-first release rule, enforced at build time (5 Dec). A Vercel build stops unless the database it will talk to
// is at least at this website's newest migration:
//   production (the live website)   → `live`    in .github/tests/website-stage-compat/deployed-stages.txt
//   preview    (staging-web, others) → `staging` in the same file
// The file is updated, in a reviewed change, by the person who applies a migration (docs/ops). It is the same record the
// database-checks workflow reads. Outside Vercel (VERCEL_ENV unset: local builds, CI) this does nothing.
// Conservative on purpose: a website is held back until the database has every migration in its own tree.
import fs from "node:fs";
import path from "node:path";

const root = process.env.REPO_ROOT ?? process.cwd();
const env = process.env.VERCEL_ENV;
if (!env) process.exit(0);
const target = env === "production" ? "live" : "staging";

const stagesFile = path.join(root, ".github/tests/website-stage-compat/deployed-stages.txt");
const stages = Object.fromEntries(fs.readFileSync(stagesFile, "utf8").split("\n")
  .map((l) => /^([a-z]+)=(\d{4})\s*$/.exec(l)).filter(Boolean).map((m) => [m[1], m[2]]));
const newest = fs.readdirSync(path.join(root, "supabase/migrations"))
  .map((f) => /^(\d{4})_.*\.sql$/.exec(f)?.[1]).filter(Boolean).sort().at(-1);

const at = stages[target];
if (!at || !newest) {
  console.error(`database-first guard: cannot read the ${target} stage or the newest migration; refusing to build (${env}).`);
  process.exit(1);
}
if (at < newest) {
  console.error(`database-first guard: this website needs migrations up to ${newest}, but ${target} is recorded at ${at}.` +
    ` Apply ${target}'s migrations first and record them in deployed-stages.txt; refusing to build (${env}).`);
  process.exit(1);
}
console.log(`database-first guard: ${target} at ${at}, newest migration ${newest}: ok (${env}).`);
