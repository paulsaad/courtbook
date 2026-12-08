/** Expo project separation (prepared, inactive): only an explicit staging project id moves staging; production never moves. */
import loadConfig, { stagingProject } from "../app.config";
const base = require("../app.json").expo;
const PROD = "e55084d2-3e65-4c58-aa2e-5529dcafc77f", NEW = "11111111-2222-4333-8444-555555555555";
const run = (env: Record<string, string | undefined>) => { const saved = { ...process.env }; for (const [k, v] of Object.entries(env)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } try { return loadConfig({ config: base } as never); } finally { process.env = saved; } };

it("unset (today): staging and production both stay on the existing project", () => {
  for (const v of ["staging", undefined]) {
    const c = run({ APP_VARIANT: v, MATCHSLOT_STAGING_EAS_PROJECT_ID: undefined });
    expect(c.extra?.eas?.projectId).toBe(PROD);
    expect(c.updates?.url).toBe(`https://u.expo.dev/${PROD}`);
  }
});
it("set for staging: staging gets the new project id AND its update URL, as a pair", () => {
  const c = run({ APP_VARIANT: "staging", MATCHSLOT_STAGING_EAS_PROJECT_ID: NEW });
  expect([c.extra?.eas?.projectId, c.updates?.url]).toEqual([NEW, `https://u.expo.dev/${NEW}`]);
  expect(c.ios?.bundleIdentifier).toBe("app.matchslot.mobile.staging");   // identifiers kept
  expect(c.android?.package).toBe("app.matchslot.mobile.staging");
});
it("refused: set for a production build, the production id as staging's, a malformed id", () => {
  expect(() => stagingProject({ MATCHSLOT_STAGING_EAS_PROJECT_ID: NEW })).toThrow(/non-staging/);
  expect(() => stagingProject({ APP_VARIANT: "staging", MATCHSLOT_STAGING_EAS_PROJECT_ID: PROD })).toThrow(/PRODUCTION/);
  expect(() => stagingProject({ APP_VARIANT: "staging", MATCHSLOT_STAGING_EAS_PROJECT_ID: "courtbook" })).toThrow(/not a project id/);
});
