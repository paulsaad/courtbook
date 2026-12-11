/**
 * 0.9.0 final review (11 Dec, item 2): a distributed build or an OTA update is allowed only when every database change
 * this release needs is a NUMBERED migration. Drafts (supabase/drafts) cannot be shown to exist on any database by a
 * migration number, so while release/requirements.json backend.stage lists drafts, or says numbered: false, both the
 * build guard (config/buildGuard.js, inside the EAS build) and the OTA guard (scripts/ota-guard.mjs, before publishing)
 * REFUSE. The same rule as release-manifest verify and the release doctor, on the paths that actually ship code.
 *   numbered must be exactly true, and then every listed file must be supabase/migrations/NNNN_name.sql with NNNN
 *   above the numbered base (minMigration) — flipping the flag without promoting the files is refused too.
 */
class BackendStageError extends Error {}
function checkBackendStage(req) {
  const b = req?.backend;
  if (!b || !/^\d{4}$/.test(String(b.minMigration ?? ""))) throw new BackendStageError("release/requirements.json names no numbered minimum migration (backend.minMigration).");
  const st = b.stage;
  if (st === undefined || st === null) return { minMigration: b.minMigration, stage: null };
  if (st.numbered !== true) {
    throw new BackendStageError(`the database stage ${st.name ?? "?"} this release needs is not numbered yet (${Array.isArray(st.drafts) ? st.drafts.length : "?"} drafts in supabase/drafts); no build or update may ship until Main numbers them (release/requirements.json backend.stage.numbered).`);
  }
  const files = Array.isArray(st.drafts) ? st.drafts : [];
  if (!files.length) throw new BackendStageError(`stage ${st.name ?? "?"} lists no migrations.`);
  for (const f of files) {
    const m = /^supabase\/migrations\/(\d{4})_[a-z0-9_]+\.sql$/.exec(String(f));
    if (!m) throw new BackendStageError(`stage ${st.name ?? "?"} says numbered, but ${f} is not a numbered migration file.`);
    if (Number(m[1]) <= Number(b.minMigration)) throw new BackendStageError(`stage ${st.name ?? "?"}: ${f} is not above the numbered base ${b.minMigration}.`);
  }
  return { minMigration: b.minMigration, stage: st.name ?? null };
}
module.exports = { checkBackendStage, BackendStageError };
