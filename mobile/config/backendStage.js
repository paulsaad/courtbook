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
 *    "internal_helper_grants": 0144's role in s8).
 * Called by config/buildGuard.js (inside every distributed EAS build), scripts/ota-guard.mjs (before every publish or
 * check), scripts/release-manifest.mjs (verify: the database must reach the stage's last migration) and
 * scripts/release-doctor.mjs.
 */
const fs = require("node:fs");
const path = require("node:path");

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
  if (!files[files.length - 1].includes(fin)) throw new BackendStageError(`stage ${st.name ?? "?"} does not end with the final permission hardening (${fin}): ${files[files.length - 1]} is last.`);
  const repo = opts.migrations ?? null;
  if (opts.requireRepo && !repo) throw new BackendStageError(`stage ${st.name ?? "?"}: the repository's supabase/migrations folder is not available, so the listed migrations cannot be checked.`);
  if (repo) {
    const have = new Set(repo);
    for (const f of files) if (!have.has(f)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} does not exist in supabase/migrations (an invented or renamed migration).`);
    const top = nums[nums.length - 1];
    for (const f of repo) {
      const n = Number(MIG.exec(f)?.[1]);
      if (n > Number(b.minMigration) && n <= top && !files.includes(f)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} is in the repository but not in the stage (incomplete inventory).`);
    }
  }
  return { minMigration: b.minMigration, stage: st.name ?? null, top: String(nums[nums.length - 1]).padStart(4, "0") };
}
module.exports = { checkBackendStage, BackendStageError, repoMigrations, versionAtLeast };
