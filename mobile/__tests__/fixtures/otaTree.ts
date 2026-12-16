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
  // s9: the stand-in stage ends with its hardening (no later migrations); the real afterHardening rule is tested on the real tree
  req.backend.stage = { ...req.backend.stage, afterHardening: [], numbered: true, drafts: req.backend.stage.drafts.map((_f: string, i: number) => `supabase/migrations/${String(136 + i).padStart(4, "0")}_${i === n - 1 ? "internal_helper_grants" : `numbered_${i}`}.sql`) };
  // WS13 / 12 Dec item 7: the guard checks the listed migrations against the repository (names, reviewed sha256, the
  // final hardening's text), so the copy carries stand-in files that satisfy the contract, with the app's functions
  // in the hardening's client list
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const { writeStage } = require("./numberedStage.cjs");
  req.backend.stage = writeStage(top, req.backend.stage, { kept: (req.backend.functions ?? []).map((f: string) => `${f}()`) });
  writeFileSync(join(root, "release/requirements.json"), JSON.stringify(req));
  return join(root, "scripts/ota-guard.mjs");
}
