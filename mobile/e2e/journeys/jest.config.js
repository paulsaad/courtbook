// Journeys: real screens + the app's real code + the LOCAL test database API. Not part of `npm test`.
//   bash e2e/journeys/run.sh            (from mobile/)
const base = require("../../package.json").jest;
module.exports = {
  ...base,
  rootDir: "../..",
  testMatch: ["<rootDir>/e2e/journeys/**/*.journey.tsx"],
  testPathIgnorePatterns: ["/node_modules/"],
  setupFiles: ["<rootDir>/e2e/journeys/env.js"],
  setupFilesAfterEnv: ["<rootDir>/e2e/journeys/setup.ts"],
  testTimeout: 60000,
  maxWorkers: 1,
  testSequencer: "<rootDir>/e2e/journeys/sequencer.js",
};
