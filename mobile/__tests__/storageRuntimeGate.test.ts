/**
 * 28 Dec (Paul, aux-129): storage format 2 ships only at a runtime no earlier code ran at (config/releaseRuntime.js),
 * for updates (scripts/ota-guard.mjs) and builds (config/buildGuard.js). This branch is at 0.9.0 — the installed
 * runtime — so it is refused for both until the version moves to the declared minRuntime.
 */
const { checkReleaseRuntime, checkStorageRuntime, storageFormatOfTree, RuntimeError } = require("../config/releaseRuntime");
const { checkResolvedConfig, BuildGuardError } = require("../config/buildGuard");
const appJson = require("../app.json");
const req = require("../release/requirements.json");

const app = (v: string) => ({ expo: { ...appJson.expo, version: v, runtimeVersion: { policy: "appVersion" } } });
const req10 = { ...req, version: "0.10.0", supersedes: [...(req.supersedes ?? []), "0.9.0"], storageFormat: { version: 2, minRuntime: "0.10.0" } };

it("the tree writes storage format 2 and declares minRuntime 0.10.0", () => {
  expect(storageFormatOfTree()).toBe(2);
  expect(req.storageFormat).toEqual({ version: 2, minRuntime: "0.10.0" });
});
it("this tree at the installed runtime 0.9.0 is refused for an update", () => {
  expect(() => checkReleaseRuntime(appJson, req)).toThrow(/storage format 2, which ships only at runtime 0\.10\.0 or later; this is 0\.9\.0/);
});
it("…and for a distributed build", () => {
  const cfg = { version: "0.9.0", runtimeVersion: { policy: "appVersion" }, ios: { bundleIdentifier: "app.matchslot.mobile.staging" }, android: { package: "app.matchslot.mobile.staging" } };
  expect(() => checkResolvedConfig(cfg, { EAS_BUILD: "true", EAS_BUILD_PROFILE: "staging" }, "0.9.0", { ...req, backend: [] })).toThrow(/storage format 2/);
  void BuildGuardError;
});
it("at a fresh runtime 0.10.0 (0.9.0 superseded) it is allowed", () => {
  expect(checkReleaseRuntime(app("0.10.0"), req10)).toEqual({ runtime: "0.10.0" });
});
it.each([
  ["no declaration", { ...req10, storageFormat: undefined }, /must name it/],
  ["a declaration for another format", { ...req10, storageFormat: { version: 3, minRuntime: "0.10.0" } }, /must name it/],
  ["minRuntime at a superseded runtime", { ...req10, storageFormat: { version: 2, minRuntime: "0.9.0" }, supersedes: ["0.8.0", "0.9.0"] }, /not above 0\.9\.0/],
  ["minRuntime below a superseded runtime", { ...req10, storageFormat: { version: 2, minRuntime: "0.8.5" } }, /not above 0\.9\.0/],
])("refused: %s", (_w, r, re) => {
  expect(() => checkStorageRuntime("0.10.0", r, 2)).toThrow(re);
  expect(() => checkStorageRuntime("0.10.0", r, 2)).toThrow(RuntimeError);
});
it("format 1 (the released code) needs no declaration", () => {
  expect(() => checkStorageRuntime("0.9.0", { supersedes: ["0.8.0"] }, 1)).not.toThrow();
});
