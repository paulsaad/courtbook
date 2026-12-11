/**
 * Final review item 2: a copy of the OTA guard with its configuration in a temporary tree, where release/requirements.json
 * says the database changes ARE numbered. The real tree refuses every update until Main numbers the drafts; this copy
 * lets the other guard properties (channels, databases, switches, runtime) be tested on their own. Nothing else changes.
 */
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

export function numberedGuard(): string {
  const src = join(__dirname, "..", "..");
  const top = mkdtempSync(join(tmpdir(), "ota-num-")), root = join(top, "mobile");
  for (const d of ["scripts", "config", "release"]) mkdirSync(join(root, d), { recursive: true });
  for (const f of ["scripts/ota-guard.mjs", "config/buildGuard.js", "config/releaseRuntime.js", "config/backendStage.js", "eas.json", "app.json"]) copyFileSync(join(src, f), join(root, f));
  const req = JSON.parse(readFileSync(join(src, "release/requirements.json"), "utf8"));
  const n = req.backend.stage.drafts.length;
  req.backend.stage = { ...req.backend.stage, numbered: true, drafts: req.backend.stage.drafts.map((_f: string, i: number) => `supabase/migrations/${String(136 + i).padStart(4, "0")}_${i === n - 1 ? "internal_helper_grants" : `numbered_${i}`}.sql`) };
  writeFileSync(join(root, "release/requirements.json"), JSON.stringify(req));
  // WS13: the guard checks the listed migrations against the repository, so the copy carries them too
  mkdirSync(join(top, "supabase", "migrations"), { recursive: true });
  for (const f of req.backend.stage.drafts) writeFileSync(join(top, f), "-- stand-in\n");
  return join(root, "scripts/ota-guard.mjs");
}
