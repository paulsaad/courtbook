/**
 * 0.9.0: a distributed build or an OTA update is allowed only when every database change this release needs is a
 * NUMBERED migration, listed completely, in order, ending with the final permission hardening.
 *
 * Final review (11 Dec, item 2) and overnight WS13 (12 Dec). Refused:
 *  - a 0.9.0-or-later release without backend stage metadata;
 *  - numbered not exactly true (drafts in supabase/drafts cannot be matched to any database by a number);
 *  - a listed file that is not supabase/migrations/NNNN_name.sql, or is at or below the numbered base;
 *  - a listed file that does not exist in the repository (an invented name), when the repository is available;
 *  - the same number twice, or numbers not strictly increasing (wrong order);
 *  - an incomplete inventory: a migration in the repository above the base and up to the last listed one that is not
 *    listed (a gap), or a missing number in the sequence;
 *  - a stage whose last migration is not the final permission hardening (backend.stage.finalHardening, e.g.
 *    "internal_helper_grants": 0144's role in s8), unless (since s9, 16 Dec: Main's rule, agreed on #510) the
 *    migrations after the hardening are exactly backend.stage.afterHardening and each carries its own strict closing
 *    grants check (an `added` client list and an `internal` helper list): the 0149 rule extended to what each later
 *    migration adds. The app may then call a function from the hardening's client list or from a later migration's
 *    `added` list, never one that a later migration makes internal.
 * Called by config/buildGuard.js (inside every distributed EAS build), scripts/ota-guard.mjs (before every publish or
 * check), scripts/release-manifest.mjs (verify: the database must reach the stage's last migration) and
 * scripts/release-doctor.mjs.
 */
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");

class BackendStageError extends Error {}
const MIG = /^supabase\/migrations\/(\d{4})_[a-z0-9_]+\.sql$/;

function versionAtLeast(v, min) {
  const a = String(v ?? "").split(".").map(Number), b = min.split(".").map(Number);
  for (let i = 0; i < 3; i++) { if ((a[i] ?? 0) !== b[i]) return (a[i] ?? 0) > b[i]; }
  return true;
}

/** The numbered migration files of the repository (relative paths), or null when there is no repository here. */
function repoMigrations(repoRoot) {
  if (!repoRoot) return null;
  const dir = path.join(repoRoot, "supabase", "migrations");
  try { return fs.readdirSync(dir).filter((f) => /^\d{4}_.*\.sql$/.test(f)).sort().map((f) => `supabase/migrations/${f}`); } catch { return null; }
}

/**
 * @param {any} req release/requirements.json
 * @param {{ migrations?: string[] | null }} [opts] the repository's numbered migration files, when known
 */
function checkBackendStage(req, opts = {}) {
  const b = req?.backend;
  if (!b || !/^\d{4}$/.test(String(b.minMigration ?? ""))) throw new BackendStageError("release/requirements.json names no numbered minimum migration (backend.minMigration).");
  const st = b.stage;
  if (st === undefined || st === null) {
    if (versionAtLeast(req.version, "0.9.0")) throw new BackendStageError(`release ${req.version} has no backend stage metadata (backend.stage): which database changes it needs is unknown.`);
    return { minMigration: b.minMigration, stage: null };
  }
  if (st.numbered !== true) {
    throw new BackendStageError(`the database stage ${st.name ?? "?"} this release needs is not numbered yet (${Array.isArray(st.drafts) ? st.drafts.length : "?"} drafts in supabase/drafts); no build or update may ship until Main numbers them (release/requirements.json backend.stage.numbered).`);
  }
  const files = Array.isArray(st.drafts) ? st.drafts.map(String) : [];
  if (!files.length) throw new BackendStageError(`stage ${st.name ?? "?"} lists no migrations.`);
  const nums = [];
  for (const f of files) {
    const m = MIG.exec(f);
    if (!m) throw new BackendStageError(`stage ${st.name ?? "?"} says numbered, but ${f} is not a numbered migration file.`);
    if (Number(m[1]) <= Number(b.minMigration)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} is not above the numbered base ${b.minMigration}.`);
    nums.push(Number(m[1]));
  }
  if (new Set(nums).size !== nums.length) throw new BackendStageError(`stage ${st.name ?? "?"} lists the same migration number twice.`);
  for (let i = 1; i < nums.length; i++) if (nums[i] <= nums[i - 1]) throw new BackendStageError(`stage ${st.name ?? "?"}: migrations are not in order (${files[i]} after ${files[i - 1]}).`);
  for (let i = 0; i < nums.length; i++) {
    const want = Number(b.minMigration) + 1 + i;
    if (nums[i] !== want) throw new BackendStageError(`stage ${st.name ?? "?"}: the inventory is incomplete: migration ${String(want).padStart(4, "0")} is missing.`);
  }
  const fin = st.finalHardening;
  if (typeof fin !== "string" || !fin) throw new BackendStageError(`stage ${st.name ?? "?"} names no final permission hardening (backend.stage.finalHardening).`);
  const after = Array.isArray(st.afterHardening) ? st.afterHardening.map(String) : [];
  const hi = files.findIndex((f) => f.includes(fin));
  const tail = hi < 0 ? null : files.slice(hi + 1);
  if (!tail || JSON.stringify(tail) !== JSON.stringify(after)) {
    throw new BackendStageError(after.length && tail
      ? `stage ${st.name ?? "?"}: after the final permission hardening (${fin}) the stage has ${tail.join(", ") || "nothing"}; the review says ${after.join(", ")}.`
      : `stage ${st.name ?? "?"} does not end with the final permission hardening (${fin}): ${files[files.length - 1]} is last.`);
  }
  const repo = opts.migrations ?? null;
  if (opts.requireRepo && !repo) throw new BackendStageError(`stage ${st.name ?? "?"}: the repository's supabase/migrations folder is not available, so the listed migrations cannot be checked.`);
  if (repo) {
    // (the reviewed sha256 and hardening checks below read the files themselves)
    const have = new Set(repo);
    for (const f of files) if (!have.has(f)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} does not exist in supabase/migrations (an invented or renamed migration).`);
    const top = nums[nums.length - 1];
    for (const f of repo) {
      const n = Number(MIG.exec(f)?.[1]);
      if (n > Number(b.minMigration) && n <= top && !files.includes(f)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} is in the repository but not in the stage (incomplete inventory).`);
    }
  }
  checkReviewed(st, b, files, { ...opts, functions: b.functions });
  return { minMigration: b.minMigration, stage: st.name ?? null, top: String(nums[nums.length - 1]).padStart(4, "0") };
}

const sha256 = (buf) => crypto.createHash("sha256").update(buf).digest("hex");
const SIG = /^[a-z_][a-z0-9_]*\([^()]*\)$/;
const nameOf = (sig) => sig.slice(0, sig.indexOf("("));

/**
 * 12 Dec (Paul, item 7): a numbered stage must be EXACTLY the reviewed migration inventory (Main's promotion proposal:
 * the draft each file came from, its migration name, its sha256, in the reviewed order) and must end with the final
 * permission hardening whose contract is recorded too:
 *  - stage.reviewed.files[i].migration === stage.drafts[i] for every i, same length (no extra, no missing, same order);
 *  - the repository file's sha256 === the reviewed sha256 (any edit after review is refused), when the repository is here;
 *  - stage.hardening.migration is the last file; its revokes are exactly stage.hardening.internal, each "from public,
 *    anon, authenticated" and re-granted to service_role only; it grants nothing to public, anon or authenticated; it
 *    carries the strict closing check (the reviewed internal and client lists);
 *  - no function this app calls (backend.functions) is one of the internal helpers, and each is in the hardening's
 *    client list (the app would break after hardening otherwise).
 */
function checkReviewed(st, b, files, opts) {
  const n = st.name ?? "?";
  const rv = st.reviewed, hd = st.hardening;
  if (!rv || !Array.isArray(rv.files) || !rv.files.length) throw new BackendStageError(`stage ${n} has no reviewed migration inventory (backend.stage.reviewed).`);
  if (!hd || typeof hd.migration !== "string" || !Array.isArray(hd.internal) || !hd.internal.length) throw new BackendStageError(`stage ${n} has no final-hardening contract (backend.stage.hardening).`);
  const want = rv.files.map((f) => String(f.migration));
  if (want.length !== files.length || want.some((m, i) => m !== files[i])) {
    const i = want.findIndex((m, k) => m !== files[k]);
    throw new BackendStageError(`stage ${n} is not the reviewed inventory: position ${i + 1} is ${files[i] ?? "missing"}, the review says ${want[i] ?? "nothing"}.`);
  }
  for (const f of rv.files) if (!/^[0-9a-f]{64}$/.test(String(f.sha256 ?? ""))) throw new BackendStageError(`stage ${n}: the reviewed inventory has no valid sha256 for ${f.migration}.`);
  const afterHd = Array.isArray(st.afterHardening) ? st.afterHardening.map(String) : [];
  if (hd.migration !== files[files.length - 1 - afterHd.length]) throw new BackendStageError(`stage ${n}: the final hardening ${hd.migration} is not the last migration before ${afterHd.length ? afterHd.join(", ") : "the end"} (${files[files.length - 1 - afterHd.length]} is).`);
  const internal = hd.internal.map(String);
  for (const g of internal) if (!SIG.test(g)) throw new BackendStageError(`stage ${n}: hardening entry ${g} is not a function signature.`);
  const app = Array.isArray(opts.functions) ? opts.functions.map(String) : [];
  const internalNames = new Set(internal.map(nameOf));
  const clash = app.filter((f) => internalNames.has(f) && !laterAdded(st, opts).has(f));
  if (clash.length) throw new BackendStageError(`stage ${n}: the app calls ${clash.join(", ")}, which the final hardening makes internal.`);
  const root = opts.repoRoot ?? null;
  if (!root) { if (opts.requireRepo) throw new BackendStageError(`stage ${n}: the repository is not available, so the reviewed sha256 values cannot be checked.`); return; }
  for (const f of rv.files) {
    let buf;
    try { buf = fs.readFileSync(path.join(root, f.migration)); } catch { throw new BackendStageError(`stage ${n}: ${f.migration} cannot be read.`); }
    const h = sha256(buf);
    if (h !== f.sha256) throw new BackendStageError(`stage ${n}: ${f.migration} is not the reviewed file (sha256 ${h.slice(0, 12)}…, reviewed ${String(f.sha256).slice(0, 12)}…).`);
  }
  const text = fs.readFileSync(path.join(root, hd.migration), "utf8");
  // s9: a function the app calls may come from a later migration's own client list instead of the hardening's
  const later = (Array.isArray(st.afterHardening) ? st.afterHardening : []).map((f) => checkClosingText(fs.readFileSync(path.join(root, f), "utf8"), f, n));
  const added = new Set(later.flatMap((x) => x.added)), madeInternal = new Set(later.flatMap((x) => x.internal));
  const lateClash = app.filter((f) => madeInternal.has(f));
  if (lateClash.length) throw new BackendStageError(`stage ${n}: the app calls ${lateClash.join(", ")}, which a migration after the hardening makes internal.`);
  checkHardeningText(text, internal, app.filter((f) => !added.has(f)), n);
}

/** The `added` client lists of the migrations after the hardening, when the repository is here (else none). */
function laterAdded(st, opts) {
  const root = opts.repoRoot ?? null, out = new Set();
  if (!root) return out;
  for (const f of Array.isArray(st.afterHardening) ? st.afterHardening : []) {
    try { for (const a of checkClosingText(fs.readFileSync(path.join(root, f), "utf8"), f).added) out.add(a); } catch { /* reported below */ }
  }
  return out;
}

/** A migration after the hardening: its own strict closing check (client list `added`, helper list `internal`). */
function checkClosingText(text, f, n = "?") {
  const sql = text.replace(/--[^\n]*/g, "");
  const own = sql.replace(/\$\$[\s\S]*?\$\$/g, "");
  if (/^\s*(begin|commit|rollback|start\s+transaction)\s*;/im.test(own)) throw new BackendStageError(`stage ${n}: ${f} opens or commits its own transaction.`);
  const list = (name) => {
    const m = new RegExp(name + "\\s+text\\[\\]\\s*:=\\s*array\\[([\\s\\S]*?)\\]\\s*;", "i").exec(sql);
    return m ? [...m[1].matchAll(/'([a-z_][a-z0-9_]*)\(/g)].map((x) => x[1]) : null;
  };
  const added = list("added"), internal = list("internal");
  if (!added || !internal || !/raise\s+exception/i.test(sql)) throw new BackendStageError(`stage ${n}: ${f} comes after the final permission hardening without its own closing grants check (added and internal lists).`);
  return { added, internal };
}

/** The hardening file's own text against the recorded contract (exported for tests). */
function checkHardeningText(text, internal, app, n = "?") {
  const sql = text.replace(/--[^\n]*/g, "");
  // #439 WS23: staging-db applies each file and its record in ONE transaction (psql -1); a file that begins or commits
  // its own transaction breaks that (the record could be written without the change, or the reverse)
  const own = sql.replace(/\$\$[\s\S]*?\$\$/g, "");
  if (/^\s*(begin|commit|rollback|start\s+transaction)\s*;/im.test(own)) throw new BackendStageError(`stage ${n}: the hardening opens or commits its own transaction (it must run inside the applier's single transaction).`);
  const revokes = [...sql.matchAll(/revoke\s+execute\s+on\s+function\s+([a-z_][a-z0-9_]*\([^()]*\))\s+from\s+([a-z_,\s]+?);/gi)].map((m) => ({ sig: m[1].replace(/\s+/g, " "), from: m[2].split(",").map((x) => x.trim().toLowerCase()).sort().join(",") }));
  const got = new Set(revokes.map((r) => r.sig)), exp = new Set(internal);
  const missing = internal.filter((g) => !got.has(g)), extra = [...got].filter((g) => !exp.has(g));
  if (missing.length || extra.length) throw new BackendStageError(`stage ${n}: the hardening revokes ${missing.length ? `not ${missing.join(", ")}` : ""}${missing.length && extra.length ? "; " : ""}${extra.length ? `also ${extra.join(", ")}` : ""} (contract: exactly ${internal.length} helpers).`);
  const weak = revokes.filter((r) => r.from !== "anon,authenticated,public");
  if (weak.length) throw new BackendStageError(`stage ${n}: the hardening does not revoke ${weak[0].sig} from all of public, anon and authenticated.`);
  const grants = [...sql.matchAll(/grant\s+execute\s+on\s+function\s+([a-z_][a-z0-9_]*\([^()]*\))\s+to\s+([a-z_,\s]+?);/gi)];
  const bad = grants.filter((m) => m[2].split(",").some((r) => r.trim().toLowerCase() !== "service_role"));
  if (bad.length) throw new BackendStageError(`stage ${n}: the hardening grants ${bad[0][1]} to ${bad[0][2].trim()} (only service_role is allowed).`);
  if (!/internal\s+text\[\]\s*:=\s*array\[/i.test(sql) || !/kept\s+text\[\]\s*:=\s*array\[/i.test(sql)) throw new BackendStageError(`stage ${n}: the hardening has no strict closing check (internal and client lists).`);
  // the list ends at "]::text[]" (a signature such as lock_courts(uuid[]) contains "]" itself)
  const km = /kept\s+text\[\]\s*:=\s*array\[([\s\S]*?)\]::text\[\]/i.exec(sql);
  if (!km) throw new BackendStageError(`stage ${n}: the hardening's client list cannot be read.`);
  const kept = new Set([...km[1].matchAll(/'([a-z_][a-z0-9_]*)\(/g)].map((m) => m[1]));
  const lost = (app ?? []).filter((f) => !kept.has(f));
  if (lost.length) throw new BackendStageError(`stage ${n}: after the hardening a client could no longer call ${lost.join(", ")} (not in its client list).`);
}
module.exports = { checkBackendStage, BackendStageError, repoMigrations, versionAtLeast, checkHardeningText, checkClosingText, sha256 };
