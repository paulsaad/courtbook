// Feature scope (WS2, 17 Dec): deliberate failures for builds and updates. node --test scripts/feature-scope.nodetest.mjs
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, writeFileSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import { featureScopeProblem, closedTestPushGateProblem, scopeShapeProblem, buildGuardScopeProblem, appOf } from "./feature-scope.mjs";

const PUSH_STAGING = { approvedFeatures: { push: true }, approvedFeatureApps: { push: ["staging"] } };
const ON = { EXPO_PUBLIC_PUSH: "1" };

test("targets: pilot and live are the live app; anything else is unknown", () => {
  assert.equal(appOf("staging"), "staging"); assert.equal(appOf("pilot"), "live"); assert.equal(appOf("live"), "live");
  assert.equal(appOf("closedtest"), "live");   // the Play closed test ships the live package
  assert.equal(appOf("production"), null); assert.match(featureScopeProblem({}, "preview", PUSH_STAGING), /unknown target/);
});

test("allowed: push approved for staging, on in the staging environment; no switch anywhere", () => {
  assert.equal(featureScopeProblem(ON, "staging", PUSH_STAGING), null);
  for (const t of ["staging", "live", "pilot"]) assert.equal(featureScopeProblem({}, t, PUSH_STAGING), null);
  assert.equal(featureScopeProblem({ EXPO_PUBLIC_PUSH: "" }, "pilot", PUSH_STAGING), null);   // empty = not set
});

test("FAIL: push approved for staging only, set for a pilot or production (live) build", () => {
  for (const t of ["pilot", "live"]) assert.match(featureScopeProblem(ON, t, PUSH_STAGING), /approves push only for: staging/);
});

test("FAIL: approved without naming the apps reaches no app (no default)", () => {
  for (const t of ["staging", "pilot", "live"]) assert.match(featureScopeProblem(ON, t, { approvedFeatures: { push: true } }), /does not say which apps/);
});

test("FAIL: not approved at all (payments, photos), even when another feature is", () => {
  assert.match(featureScopeProblem({ EXPO_PUBLIC_FEE_PAYMENTS: "1" }, "staging", PUSH_STAGING), /does not approve payments/);
  assert.match(featureScopeProblem({ EXPO_PUBLIC_PAYMENT_PAGE_HOSTS: "pay.example.com" }, "staging", PUSH_STAGING), /does not approve payments/);
  assert.match(featureScopeProblem({ EXPO_PUBLIC_PHOTO_UPLOADS: "1" }, "staging", PUSH_STAGING), /does not approve photos/);
  assert.match(featureScopeProblem(ON, "staging", {}), /does not approve push/);
});

test("FAIL: malformed approvals are refused before anything else", () => {
  const bad = [
    { approvedFeatures: { pushh: true } },
    { approvedFeatures: { push: "yes" } },
    { approvedFeatures: { push: true }, approvedFeatureApps: { push: [] } },
    { approvedFeatures: { push: true }, approvedFeatureApps: { push: ["prod"] } },
    { approvedFeatures: { push: true }, approvedFeatureApps: { push: ["staging", "staging"] } },
    { approvedFeatures: { push: true }, approvedFeatureApps: { push: "staging" } },
    { approvedFeatures: { push: true }, approvedFeatureApps: [] },
    { approvedFeatures: { push: false }, approvedFeatureApps: { push: ["staging"] } },
    { approvedFeatureApps: { photos: ["staging"] } },
  ];
  for (const r of bad) { assert.notEqual(scopeShapeProblem(r), null, JSON.stringify(r)); assert.match(featureScopeProblem({}, "staging", r), /requirements\.json/); }
});

test("values are never in the message", () => {
  const m = featureScopeProblem({ EXPO_PUBLIC_PUSH: "1-secret-value" }, "pilot", PUSH_STAGING);
  assert.ok(m && !m.includes("secret-value"));
});

test("the in-build guard: refused without scope support (today's buildGuard.js), allowed with it", () => {
  const today = createRequire(import.meta.url)("../config/buildGuard.js");
  assert.equal(buildGuardScopeProblem(today), null);   // next native build: this tree's guard enforces the scope
  assert.match(buildGuardScopeProblem({ checkBuildEnv() {} }), /does not enforce "approvedFeatureApps"/);   // control: a guard without it
  assert.match(buildGuardScopeProblem(null), /does not enforce/);
  assert.equal(buildGuardScopeProblem({ checkBuildEnv() {}, approvedAppsFromRequirements() {} }), null);
});

const run = (args) => { const r = spawnSync("node", [new URL("./feature-scope.mjs", import.meta.url).pathname, ...args], { encoding: "utf8" }); return { code: r.status, out: r.stdout + r.stderr }; };
const envFile = (text) => { const d = mkdtempSync(join(tmpdir(), "fs-")); const f = join(d, "app.env"); writeFileSync(f, text); return f; };

test("CLI against this tree's real requirements (Paul, 29 Dec: push and photos for live; payments never): approved switches pass, payments refused", () => {
  assert.equal(run(["--app", "staging", "--env-file", envFile("APP_VARIANT=staging\n")]).code, 0);
  assert.equal(run(["--app", "pilot", "--env-file", envFile("EXPO_PUBLIC_PUSH=1\nEXPO_PUBLIC_PHOTO_UPLOADS=1\n")]).code, 0);
  const r = run(["--app", "live", "--env-file", envFile("EXPO_PUBLIC_FEE_PAYMENTS=1\n")]);
  assert.equal(r.code, 1); assert.match(r.out, /EXPO_PUBLIC_FEE_PAYMENTS/);
  assert.equal(run(["--app", "staging"]).code, 1);   // no env file: refused, never assumed clean
});

test("CLI --build: allowed on this tree (its config/buildGuard.js enforces the scope); a switch is still refused", () => {
  assert.equal(run(["--app", "staging", "--env-file", envFile("APP_VARIANT=staging\n"), "--build"]).code, 0);
  assert.equal(run(["--app", "pilot", "--env-file", envFile("EXPO_PUBLIC_PUSH=1\n"), "--build"]).code, 0);   // approved for live (29 Dec)
  assert.equal(run(["--app", "pilot", "--env-file", envFile("EXPO_PUBLIC_FEE_PAYMENTS=1\n"), "--build"]).code, 1);
});

test("mobile-build.yml runs the check on the pulled environment, with --build, before the build and before checks-only", () => {
  const wf = readFileSync(new URL("../../.github/workflows/mobile-build.yml", import.meta.url), "utf8");
  const i = wf.indexOf("node scripts/feature-scope.mjs --app");
  assert.ok(i > 0, "step missing");
  assert.ok(wf.slice(i, i + 200).includes("--build"));
  assert.ok(i < wf.indexOf("- name: Checks only (no build)") && i < wf.indexOf("eas build \\"));
  const step = wf.slice(wf.lastIndexOf("- name:", i), i);
  assert.match(step, /eas-build-env\.sh "\$EAS_ENV"/);
});

test("18 Dec: closedtest approves the closed-test target only", () => {
  const R = { approvedFeatures: { push: true, photos: true }, approvedFeatureApps: { push: ["staging"], photos: ["staging", "closedtest"] } };
  const PH = { EXPO_PUBLIC_PHOTO_UPLOADS: "1" };
  assert.equal(featureScopeProblem(PH, "closedtest", R), null);
  assert.equal(featureScopeProblem(PH, "staging", R), null);
  for (const t of ["pilot", "live"]) assert.match(featureScopeProblem(PH, t, R), /approves photos only for: staging, closedtest/);
  // push in the shared environment is inert for the closed test while the channel gate holds; refused without it
  assert.equal(featureScopeProblem({ EXPO_PUBLIC_PUSH: "1" }, "closedtest", R), null);
  assert.match(featureScopeProblem({ EXPO_PUBLIC_PUSH: "1" }, "closedtest", R, { switch: "export function pushOn() {}", variant: "" }), /closed-test push gate/);
  assert.equal(closedTestPushGateProblem("", ""), closedTestPushGateProblem("x", "y"));
  assert.equal(scopeShapeProblem(R), null);
});
