// The app's jest configuration, with the recorder added after the usual setup (see setup.ts).
const base = require("../../package.json").jest;
module.exports = { ...base, rootDir: "../..", setupFilesAfterEnv: ["<rootDir>/scripts/arabic-audit/setup.ts"] };
