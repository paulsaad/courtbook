/**
 * 0.9.0 runtime separation (pilot review item 3, 11 Dec). An update reaches only binaries whose runtime version equals
 * its own. With runtimeVersion policy "appVersion" the runtime IS the app version, so a release must:
 *   1. keep the policy "appVersion" (a fixed string or "fingerprint" could match an older binary's runtime);
 *   2. carry the version release/requirements.json names (stale or mismatched release metadata is refused);
 *   3. never carry a version an installed, superseded release used (release/requirements.json "supersedes").
 * Used by the OTA guard (scripts/ota-guard.mjs) on every update, and by tests; config/buildGuard.js checks 1–2 for builds.
 */
class RuntimeError extends Error {}
const fs = require("node:fs");
const path = require("node:path");
/** The storage format the tree's lib/secureStorage.ts writes (export const STORAGE_FORMAT = n); 1 when not declared. */
function storageFormatOfTree(file = path.join(__dirname, "..", "lib", "secureStorage.ts")) {
  let src;
  try { src = fs.readFileSync(file, "utf8"); } catch { throw new RuntimeError("lib/secureStorage.ts could not be read to learn its storage format."); }
  const m = /export const STORAGE_FORMAT = (\d+);/.exec(src);
  return m ? Number(m[1]) : 1;
}
const semver = (v) => v.split(".").map(Number);
const lessThan = (a, b) => { const x = semver(a), y = semver(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
/**
 * 28 Dec (Paul, aux-129): a storage format other code can't read ships only at a runtime that no earlier code ever ran
 * at. An update reaches only binaries of its own runtime, and a rollback (to an earlier update or to the built-in code)
 * stays within that runtime; so if the format starts at a fresh runtime, every code that can ever run on those
 * binaries — every update and the built-in code — reads it. release/requirements.json storageFormat
 * { version, minRuntime } declares it; minRuntime must be above every superseded runtime.
 */
function checkStorageRuntime(v, req, format) {
  if (!(format >= 2)) return;
  const sf = req?.storageFormat;
  if (!sf || sf.version !== format || typeof sf.minRuntime !== "string" || !/^\d+\.\d+\.\d+$/.test(sf.minRuntime)) {
    throw new RuntimeError(`this code writes storage format ${format}; release/requirements.json must name it (storageFormat { version: ${format}, minRuntime }).`);
  }
  const old = Array.isArray(req.supersedes) ? req.supersedes : [];
  const reused = old.filter((o) => typeof o === "string" && !lessThan(o, sf.minRuntime));
  if (reused.length) throw new RuntimeError(`storage format ${format} must start at a runtime no earlier release used; ${sf.minRuntime} is not above ${reused.join(", ")}.`);
  if (lessThan(v, sf.minRuntime)) {
    throw new RuntimeError(`this code writes storage format ${format}, which ships only at runtime ${sf.minRuntime} or later; this is ${v}, where earlier code (an earlier update or the built-in code) could read the stored sign-in and booking records after a rollback.`);
  }
}
function checkReleaseRuntime(appJson, req, format = storageFormatOfTree()) {
  const expo = appJson?.expo ?? {};
  const v = expo.version;
  if (typeof v !== "string" || !/^\d+\.\d+\.\d+$/.test(v)) throw new RuntimeError(`app.json has no usable version (${JSON.stringify(v)}).`);
  const rv = expo.runtimeVersion;
  if (!(rv && typeof rv === "object" && rv.policy === "appVersion")) throw new RuntimeError("the runtime must follow the app version (runtimeVersion policy \"appVersion\").");
  if (typeof req?.version !== "string") throw new RuntimeError("release/requirements.json names no version.");
  if (v !== req.version) throw new RuntimeError(`the app version is ${v} but this release is ${req.version} (release/requirements.json): stale or mismatched release metadata.`);
  const old = Array.isArray(req.supersedes) ? req.supersedes : [];
  if (old.includes(v)) throw new RuntimeError(`version ${v} is a superseded release's runtime: an update with it would reach those installed binaries.`);
  checkStorageRuntime(v, req, format);
  return { runtime: v };
}
module.exports = { checkReleaseRuntime, checkStorageRuntime, storageFormatOfTree, RuntimeError };
