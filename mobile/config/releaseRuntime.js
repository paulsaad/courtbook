/**
 * 0.9.0 runtime separation (pilot review item 3, 11 Dec). An update reaches only binaries whose runtime version equals
 * its own. With runtimeVersion policy "appVersion" the runtime IS the app version, so a release must:
 *   1. keep the policy "appVersion" (a fixed string or "fingerprint" could match an older binary's runtime);
 *   2. carry the version release/requirements.json names (stale or mismatched release metadata is refused);
 *   3. never carry a version an installed, superseded release used (release/requirements.json "supersedes").
 * Used by the OTA guard (scripts/ota-guard.mjs) on every update, and by tests; config/buildGuard.js checks 1–2 for builds.
 */
class RuntimeError extends Error {}
function checkReleaseRuntime(appJson, req) {
  const expo = appJson?.expo ?? {};
  const v = expo.version;
  if (typeof v !== "string" || !/^\d+\.\d+\.\d+$/.test(v)) throw new RuntimeError(`app.json has no usable version (${JSON.stringify(v)}).`);
  const rv = expo.runtimeVersion;
  if (!(rv && typeof rv === "object" && rv.policy === "appVersion")) throw new RuntimeError("the runtime must follow the app version (runtimeVersion policy \"appVersion\").");
  if (typeof req?.version !== "string") throw new RuntimeError("release/requirements.json names no version.");
  if (v !== req.version) throw new RuntimeError(`the app version is ${v} but this release is ${req.version} (release/requirements.json): stale or mismatched release metadata.`);
  const old = Array.isArray(req.supersedes) ? req.supersedes : [];
  if (old.includes(v)) throw new RuntimeError(`version ${v} is a superseded release's runtime: an update with it would reach those installed binaries.`);
  return { runtime: v };
}
module.exports = { checkReleaseRuntime, RuntimeError };
