/**
 * 12 Dec (item 7): test stand-ins for a NUMBERED stage that satisfies the reviewed-inventory and final-hardening
 * contract (config/backendStage.js). `withReview` adds the contract to a stage whose files are not read (no repository);
 * `writeStage` also writes the files into a temporary repository so the sha256 and the hardening text are checked.
 */
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");

const INTERNAL = ["helper_one(uuid)", "helper_two()"];
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
function hardeningSql(internal = INTERNAL, kept = []) {
  const lines = internal.map((g) => `revoke execute on function ${g} from public, anon, authenticated; grant execute on function ${g} to service_role;`);
  const arr = (xs) => `array[${xs.map((x) => `'${x}'`).join(", ")}]::text[]`;
  return `-- stand-in hardening (no transaction of its own: the applier runs psql -1)\n${lines.join("\n")}\ndo $$\ndeclare internal text[] := ${arr(internal)};\n        kept text[] := ${arr(kept)};\nbegin perform 1; end $$;\n`;
}
const bodyOf = (f, i) => `-- stand-in migration ${i} ${f}\nselect 1;\n`;
function withReview(stage, { internal = INTERNAL } = {}) {
  const files = stage.drafts;
  return { ...stage, reviewed: { source: "test", files: files.map((f, i) => ({ draft: `supabase/drafts/x${i}.sql`, migration: f, sha256: sha(bodyOf(f, i)) })) },
    hardening: { migration: files[files.length - 1], internal } };
}
/** Writes the stage's files under <root>/supabase/migrations; returns the stage with real sha256 values. */
function writeStage(root, stage, { internal = INTERNAL, kept = [], extra = [] } = {}) {
  fs.mkdirSync(path.join(root, "supabase", "migrations"), { recursive: true });
  for (const f of extra) fs.writeFileSync(path.join(root, f), "-- older\n");
  const files = stage.drafts;
  const reviewed = files.map((f, i) => {
    const body = i === files.length - 1 ? hardeningSql(internal, kept) : bodyOf(f, i);
    fs.writeFileSync(path.join(root, f), body);
    return { draft: `supabase/drafts/x${i}.sql`, migration: f, sha256: sha(body) };
  });
  return { ...stage, reviewed: { source: "test", files: reviewed }, hardening: { migration: files[files.length - 1], internal } };
}
const tmpRoot = () => fs.mkdtempSync(path.join(os.tmpdir(), "stage-"));
module.exports = { INTERNAL, hardeningSql, withReview, writeStage, tmpRoot, sha };
